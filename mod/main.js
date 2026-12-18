import { View, div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import {
  checking, closeOverlay, focused, hc, layout, layouts, nextCommand, openOverlay, panes, props, run,
  setShared, shared, spaces, terminals, theme,
} from "herdr";
import {
  DEFAULT_STEP, GUARD_KEY, SCRATCHPAD_NAME, STEPS, TILES_KEY, cycleMode, describeTile,
  detectNewTerminals, findToggleNodes, getTile, parseHcRunAddress, pickLastPane, pickMasterTarget,
  pruneTiles, recordFocus, resolveKey, resolveScratchpadTerminal, runAutoPlace, runFlip,
  runMoveToSpace, runPreset, runRelayout, runSmartSplit, runToggleAuto, setTile,
} from "./logic.js";

const SCRATCH_KEY = "hypr-tiling.scratchpad";
const TILING_ACTIONS = ["hypr-tiling.flip", "hypr-tiling.mode", "hypr-tiling.split", "hypr-tiling.auto"];
const AUTO_SETTLE_POLLS = 2;

function makeApi(sleep) {
  return {
    run, panes, focused, hc, spaces, sleep, now: Date.now,
    guard: { get: () => shared(GUARD_KEY) ?? null, set: (g) => setShared(GUARD_KEY, g) },
  };
}

function patchTile(tab, patch) {
  setShared(TILES_KEY, setTile(shared(TILES_KEY) ?? {}, tab, patch));
}

// Companion tiling commands (flip / mode / split / auto / move-N). Returns a short status.
async function execTiling(cmd, sleep) {
  const api = makeApi(sleep);
  const tab = focused()?.tab;
  if (cmd === "split") return (await runSmartSplit(api)).status;
  if (!tab) return "no focused tab";
  const tile = getTile(shared(TILES_KEY) ?? {}, tab);
  if (cmd === "flip") {
    const res = await runFlip(api, { tab, tile });
    if (res.ok) patchTile(tab, { flipped: res.flipped });
    return res.status;
  }
  if (cmd === "mode") {
    const mode = cycleMode(tile.mode);
    const res = await runRelayout(api, { tab, mode, flipped: tile.flipped });
    if (res.ok) patchTile(tab, { mode });
    return res.status;
  }
  if (cmd === "auto") {
    const res = await runToggleAuto(api, { tab, tile });
    patchTile(tab, { auto: res.auto });
    return res.status;
  }
  const n = Number(cmd.slice("move-".length));
  return (await runMoveToSpace(api, n)).status;
}

// Most recently focused terminal in `tab` other than `exclude` (history is pane ids, MRU first).
function lastTerminalIn(history, allPanes, tab, exclude) {
  for (const id of history ?? []) {
    const p = allPanes.find((x) => x.pane === id);
    if (p && p.tab === tab && p.terminal != null && p.terminal !== exclude) return p.terminal;
  }
  return undefined;
}

// Auto-retile poll: place terminals created outside our own ops per their tab's tile state.
async function autoRetileLoop(view, cx) {
  const api = makeApi((ms) => cx.sleep(ms));
  let pending = [];
  for (;;) {
    await cx.sleep(250);
    const all = panes();
    const tiles = shared(TILES_KEY) ?? {};
    if (all.length) {
      const pruned = pruneTiles(tiles, all.map((p) => p.tab));
      if (Object.keys(pruned).length !== Object.keys(tiles).length) setShared(TILES_KEY, pruned);
    }
    if (!Object.values(shared(TILES_KEY) ?? {}).some((t) => t?.auto)) {
      view.known = {};
      pending = [];
      await cx.sleep(500);
      continue;
    }
    const { fresh, nextKnown } = detectNewTerminals(view.known ?? {}, all, shared(GUARD_KEY), Date.now());
    view.known = nextKnown;
    for (const f of fresh) pending.push({ ...f, seen: 0 });
    pending = pending.filter((p) => all.some((x) => x.tab === p.tab && x.terminal === p.terminal));
    for (const p of pending) p.seen += 1;
    const next = [];
    for (const p of pending) {
      if (p.seen < AUTO_SETTLE_POLLS) { next.push(p); continue; }
      const tile = getTile(shared(TILES_KEY) ?? {}, p.tab);
      if (!tile.auto) continue;
      const res = await runAutoPlace(api, {
        tab: p.tab,
        newTerminal: p.terminal,
        tile,
        lastFocused: lastTerminalIn(view.history, panes(), p.tab, p.terminal),
      });
      if (res.reason === "busy") { next.push(p); continue; }
      if (!res.skipped) view.lastAction = res.status;
    }
    pending = next;
  }
}

// layouts() returns string[]; active layout is stored in shared("layout").
function readLayouts() {
  let raw = [];
  try { raw = layouts() ?? []; } catch { raw = []; }
  const list = Array.isArray(raw) ? raw : Array.isArray(raw.list) ? raw.list : [];
  const names = list.map((e) => (typeof e === "string" ? e : e?.name)).filter(Boolean);
  let active = null;
  try {
    const s = shared("layout");
    if (typeof s === "string") active = s;
  } catch { active = null; }
  return { names, active };
}

function readNodes() {
  let tree = null;
  try { tree = layout(); } catch { tree = null; }
  return findToggleNodes(tree);
}

function execMaster(history = []) {
  const all = panes();
  const f = focused();
  const cur = f?.pane ?? all.find((p) => p.focused)?.pane;
  const pick = pickMasterTarget(all, cur, f?.tab, history);
  if (!pick) return "master: nothing to swap";
  try { run("pane.swap", { pane: pick.pane, target: pick.target }); } catch { return "swap master failed"; }
  return "swap master";
}

function execLast(history) {
  const all = panes();
  const target = pickLastPane(history, focused()?.pane, all);
  if (!target) return "last: no previous pane";
  try { run("pane.focus", { pane: target }); } catch { return "last pane failed"; }
  return "last pane";
}

async function execPreset(presetName, sleep) {
  let res;
  try { res = await runPreset(presetName, { run, panes, sleep }); } catch { return `preset ${presetName} failed`; }
  return res.ok ? `preset ${presetName}` : `preset ${presetName}: ${res.reason}`;
}

async function toggleScratchpad() {
  const st = shared(SCRATCH_KEY) ?? {};
  let liveAddr = resolveScratchpadTerminal(terminals(), st.terminal, SCRATCHPAD_NAME);
  if (st.overlayId && liveAddr) {
    try { closeOverlay(st.overlayId); } catch {}
    setShared(SCRATCH_KEY, { overlayId: null, terminal: liveAddr });
    return "scratchpad hidden";
  }
  if (!liveAddr) {
    const cwd = focused()?.cwd;
    const res = await hc(["run", "--json", "--bg", "--no-parent", "--name", SCRATCHPAD_NAME, ...(cwd ? ["--cwd", cwd] : [])]);
    liveAddr = parseHcRunAddress(res?.stdout) ?? resolveScratchpadTerminal(terminals(), null, SCRATCHPAD_NAME);
    if (!liveAddr) return "scratchpad failed";
  }
  const id = openOverlay({
    kind: "window",
    key: "hypr-scratchpad",
    width: 0.72,
    height: 0.65,
    layout: {
      type: "column",
      children: [
        { type: "block", size: { px: 28 }, content: { mod: "hypr-tiling", props: { role: "scratchpad-bar", terminal: liveAddr } } },
        { type: "block", content: { terminal: liveAddr } },
      ],
    },
  });
  setShared(SCRATCH_KEY, { overlayId: id, terminal: liveAddr });
  try { run("pane.focus", { terminal: liveAddr }); } catch {}
  return "scratchpad open";
}

const PRESET_ROWS = [
  ["M", "master-stack", "M"],
  ["G", "grid 2x2", "G"],
  ["C", "three columns", "C"],
];

const TILING_ROWS = [
  ["Alt+Shift+T  r", "flip layout", "r"],
  ["Alt+Shift+E  e", "cycle mode", "e"],
  ["Alt+Shift+Enter  i", "smart split", "i"],
  ["a", "auto-retile", "a"],
  ["Alt+Shift+1..9", "move to space N", null],
];

const PANES = [
  ["h j k l", "resize pane", "h"],
  ["H J K L", "swap pane", "H"],
  ["Alt+hjkl", "focus pane", null],
  ["v  |", "split right", "v"],
  ["s", "split down", "s"],
  ["f  z", "zoom pane", "f"],
  ["x  q", "close pane", "x"],
  ["c  t", "new tab", "c"],
  ["m", "swap master", "m"],
  ["o", "last pane", "o"],
  ["S  `", "scratchpad", "S"],
];

export default class HyprTiling extends View {
  dismiss() {
    const id = props()?.overlay;
    if (id) closeOverlay(id);
  }

  // Scratchpad window hook: a closed window must not leave a stale overlayId behind.
  async close() {
    if (props()?.role !== "scratchpad-bar") return;
    const st = shared(SCRATCH_KEY);
    if (st?.overlayId && st.overlayId === props()?.overlay) {
      setShared(SCRATCH_KEY, { overlayId: null, terminal: st.terminal ?? null });
    }
  }

  init(_props, cx) {
    const role = props()?.role;
    if (role === "scratchpad-bar") return;
    this.history = [];
    if (role === "companion") {
      if (checking()) return;
      cx.spawn(async (cx) => {
        for (;;) {
          const cmd = await nextCommand();
          let status = null;
          if (cmd === "master") status = execMaster(this.history);
          else if (cmd === "last") status = execLast(this.history);
          else if (cmd === "scratchpad") status = await toggleScratchpad();
          else if (cmd === "flip" || cmd === "mode" || cmd === "split" || cmd === "auto" || /^move-[1-9]$/.test(cmd)) {
            status = await execTiling(cmd, (ms) => cx.sleep(ms));
          }
          else if (typeof cmd === "string" && cmd.startsWith("preset-")) {
            status = await execPreset(cmd.slice("preset-".length), (ms) => cx.sleep(ms));
          }
          if (status) this.lastAction = status;
        }
      });
      cx.spawn((cx) => autoRetileLoop(this, cx));
      return;
    }
    this.handle = cx.focus_handle();
    this.handle.focus();
    this.step = DEFAULT_STEP;
    this.lastAction = null;
    if (!checking()) {
      cx.spawn(async () => {
        for (;;) {
          const cmd = await nextCommand();
          if (cmd === "close") { this.dismiss(); return; }
        }
      });
    }
  }

  // Runs an async HUD action; dismisses only after it finished so the task is not cut off.
  applyAsync(res, cx, work) {
    cx.spawn(async (cx) => {
      this.lastAction = await work(cx);
      if (!res.keepOpen) { this.dismiss(); return; }
      cx.notify();
    });
  }

  apply(res, cx) {
    if (!res) return;
    if (res.action === "dismiss") { this.dismiss(); return; }
    if (res.action === "hypr-tiling.master") {
      this.lastAction = execMaster();
    } else if (res.action === "hypr-tiling.last") {
      // Focus history lives in the companion: route through it.
      let failed = false;
      try { run("hypr-tiling.last"); } catch { failed = true; }
      this.lastAction = failed ? "last pane failed" : "last pane";
    } else if (TILING_ACTIONS.includes(res.action)) {
      // Tiling ops run in the companion (relayout outlives the HUD).
      let failed = false;
      try { run(res.action); } catch { failed = true; }
      this.lastAction = failed ? `${res.action.slice("hypr-tiling.".length)} failed` : `${res.action.slice("hypr-tiling.".length)}...`;
    } else if (res.action === "hypr-tiling.scratchpad") {
      this.applyAsync(res, cx, () => toggleScratchpad());
      return;
    } else if (res.action.startsWith("hypr-tiling.preset-")) {
      const presetName = res.action.slice("hypr-tiling.preset-".length);
      this.applyAsync(res, cx, (cx) => execPreset(presetName, (ms) => cx.sleep(ms)));
      return;
    } else if (res.action === "step") {
      this.step = res.step;
      this.lastAction = `step ${res.step}px`;
    } else {
      const { action, keepOpen: _k, ...args } = res;
      this.lastAction = null;
      let failed = false;
      try { run(action, args); } catch { failed = true; }
      this.lastAction = failed
        ? `${action} failed`
        : [action, args.direction ?? args.name ?? args.id ?? "", args.px ? `${args.px}px` : ""]
            .filter(Boolean).join(" ");
    }
    if (!res.keepOpen) { this.dismiss(); return; }
    cx.notify();
  }

  press(event, cx) {
    const { names } = readLayouts();
    const res = resolveKey(event, { step: this.step, layoutList: names, nodes: readNodes() });
    this.apply(res, cx);
  }

  renderCompanion() {
    const cur = focused()?.pane;
    if (cur) this.history = recordFocus(this.history, cur);
    return div().size_full().bg(theme()?.chrome ?? "#00000000");
  }

  renderScratchpadBar() {
    const t = theme() ?? {};
    const { terminal, overlay } = props() ?? {};
    const k = terminals().find((x) => x.address === terminal);
    const name = k?.name || terminal || "";
    const where = focused()?.cwd ?? k?.cwd ?? "";
    return h_flex()
      .size_full()
      .px(12)
      .gap(8)
      .items_center()
      .bg(t.surface ?? "#2a2a3c")
      .border_b(1)
      .border_color(t.border ?? "#45475a")
      .text_size(12)
      .child(
        div().px(8).py(2).rounded(5).flex_none()
          .bg(t.accent ?? "#89b4fa")
          .text_color(t.accentForeground ?? t.background ?? "#11111b")
          .child("SCRATCHPAD"),
      )
      .child(div().truncate().font_semibold().text_color(t.foreground ?? "#cdd6f4").child(name))
      .child(div().truncate().text_color(t.dim ?? t.muted ?? "#7f849c").child(where))
      .child(div().flex_1())
      .child(
        div().px(8).py(2).rounded(5).cursor_pointer()
          .text_color(t.muted ?? "#7f849c")
          .hover((s) => s.bg(t.hover ?? "#45475a").text_color(t.foreground ?? "#cdd6f4"))
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click(() => {
            const st = shared(SCRATCH_KEY);
            if (st?.overlayId === overlay) setShared(SCRATCH_KEY, { overlayId: null, terminal: st.terminal ?? null });
            if (overlay) closeOverlay(overlay);
          })
          .child("✕"),
      );
  }

  render() {
    const role = props()?.role;
    if (role === "companion") return this.renderCompanion();
    if (role === "scratchpad-bar") return this.renderScratchpadBar();
    const t = theme() ?? {};
    const c = {
      bg: t.background ?? t.bg ?? "#1e1e2e",
      surface: t.surface ?? t.panel ?? "#2a2a3c",
      fg: t.foreground ?? t.fg ?? "#cdd6f4",
      muted: t.muted ?? "#7f849c",
      border: t.border ?? "#45475a",
      accent: t.accent ?? "#89b4fa",
      accentFg: t.accentForeground ?? t.accent_fg ?? t.bg ?? "#11111b",
    };
    const { names, active } = readLayouts();
    const nodes = readNodes();
    const self = this;
    const fire = (key, extra = {}) => (_event, cx) => self.press({ key, ...extra }, cx);

    const chip = (label, onClick, on = false) =>
      div()
        .px(8).py(3).rounded(6)
        .bg(on ? c.accent : c.surface)
        .text_color(on ? c.accentFg : c.fg)
        .border_color(c.border)
        .cursor_pointer()
        .on_click(onClick)
        .child(label);

    const row = (keys, desc, onClick) =>
      h_flex()
        .gap(8).py(2).px(6).rounded(4).cursor_pointer()
        .on_click(onClick)
        .child(div().w(92).text_color(c.accent).child(keys))
        .child(div().text_color(c.fg).child(desc));

    const header = h_flex()
      .gap(8).items_center().justify_between()
      .child(
        h_flex().gap(8).items_center()
          .child(div().px(8).py(3).rounded(6).bg(c.accent).text_color(c.accentFg).child("HYPR SUBMAP"))
          .child(div().text_color(c.fg).child(active ?? "no layout")),
      )
      .child(
        h_flex().gap(8).items_center()
          .child(chip(`step ${this.step}px`, (_event, cx) => {
            const i = STEPS.indexOf(this.step);
            this.step = STEPS[(i + 1) % STEPS.length];
            this.lastAction = `step ${this.step}px`;
            cx.notify();
          }))
          .child(div().text_color(c.muted).child("Esc / Enter / Alt+R exit")),
      );

    const pills = h_flex().gap(6).items_center();
    names.slice(0, 9).forEach((name, i) => {
      pills.child(chip(`${i + 1} ${name}`, fire(String(i + 1)), name === active));
    });
    pills.child(chip("Tab/Space cycle", fire("tab")));

    const panes = v_flex().gap(2).flex_1()
      .child(div().text_color(c.muted).child("PANES"));
    for (const [keys, desc, key] of PANES) {
      panes.child(row(keys, desc, key ? fire(key) : () => {}));
    }

    const panels = v_flex().gap(2).flex_1()
      .child(div().text_color(c.muted).child("PANELS"))
      .child(row("[  ]", `step - / + (${this.step}px)`, fire("]")))
      .child(row("1..9", "switch layout", () => {}))
      .child(row("Tab  n", "cycle layout", fire("tab")));
    if (nodes.sidebar) panels.child(row("b", "toggle sidebar", fire("b")));
    if (nodes.panel) panels.child(row("p", "toggle panel", fire("p")));
    if (nodes.extra) panels.child(row("w", `toggle ${nodes.extra}`, fire("w")));
    panels.child(div().text_color(c.muted).mt(6).child("PRESETS"));
    for (const [keys, desc, key] of PRESET_ROWS) {
      panels.child(row(keys, desc, fire(key)));
    }
    panels.child(div().text_color(c.muted).mt(6).child("TILING"));
    for (const [keys, desc, key] of TILING_ROWS) {
      panels.child(row(keys, desc, key ? fire(key) : () => {}));
    }

    const tile = getTile(shared(TILES_KEY) ?? {}, focused()?.tab);
    const footer = div().text_color(c.muted)
      .child(`tile: ${describeTile({ ...tile, auto: false })} · auto ${tile.auto ? "on" : "off"}   last: ${this.lastAction ?? "-"}`);

    return v_flex()
      .id("hypr-tiling")
      .track_focus(this.handle)
      .on_key_down((event, cx) => {
        cx.stop_propagation();
        this.press(event, cx);
      })
      .size_full().gap(12).p(14)
      .bg(c.bg).text_color(c.fg).border_color(c.border).rounded(10)
      .child(header)
      .child(pills)
      .child(h_flex().gap(16).flex_1().child(panes).child(panels))
      .child(footer);
  }
}
