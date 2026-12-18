import test from "node:test";
import assert from "node:assert/strict";
import {
  STEPS, DEFAULT_STEP, nextStep, findToggleNodes, resolveKey,
  HISTORY_LIMIT, recordFocus, pickLastPane, pickMasterTarget, diffNewPanes,
  PRESETS, buildPresetPlan, runPreset, SCRATCHPAD_NAME, resolveScratchpadTerminal, parseHcRunAddress,
  TILE_MODES, normalizeTile, cycleMode, flipDir, describeTile, aspectDirection, parseHcGeometry,
  buildRelayoutPlan, planAppend, planEqualize, detectPairOrientation, getTile, setTile, pruneTiles,
  tryBeginOp, endOp, guardActive, ownsTerminal, detectNewTerminals, resolveSpaceId, firstPaneInTab,
  runRelayout, runFlip, runToggleAuto, runSmartSplit, runMoveToSpace, runAutoPlace,
} from "../mod/logic.js";

const k = (key, mods = {}) => ({ key, ...mods });
const ctx = (over = {}) => ({
  step: 40,
  layoutList: ["studio", "main", "min"],
  nodes: { sidebar: true, panel: true, extra: "notes" },
  ...over,
});

test("nextStep clamps within STEPS", () => {
  assert.deepEqual(STEPS, [16, 40, 80, 120]);
  assert.equal(DEFAULT_STEP, 40);
  assert.equal(nextStep(40, 1), 80);
  assert.equal(nextStep(40, -1), 16);
  assert.equal(nextStep(16, -1), 16);
  assert.equal(nextStep(120, 1), 120);
  assert.equal(nextStep(50, 1), 80); // snaps to nearest (40) then moves
});

const studio = {
  id: "root",
  type: "row",
  children: [
    { id: "sidebar", type: "column", children: [{ id: "spaces", type: "block", content: { mod: "sheet-side" } }] },
    {
      id: "work",
      type: "column",
      children: [
        { id: "tabs", type: "block", content: { mod: "studio-tabs" } },
        {
          id: "work-body",
          type: "row",
          children: [
            { id: "sheet-left-margin", type: "row", children: [] },
            {
              id: "sheet",
              type: "row",
              children: [
                { id: "main", type: "block", content: { tab: "active" } },
                { id: "panel", type: "column", children: [{ id: "panel-body", type: "stack", children: [] }] },
                { id: "studio", type: "column", children: [{ id: "studio-body", type: "block", content: { mod: "playable-studio" } }] },
              ],
            },
          ],
        },
      ],
    },
  ],
};
const mainLike = {
  id: "root",
  type: "row",
  children: [
    { id: "sidebar", type: "column", children: [{ id: "spaces", type: "block", content: { mod: "spaces" } }] },
    { id: "work", type: "column", children: [{ id: "tabs", type: "block", content: { mod: "tabs" } }, { id: "sheet", type: "row", children: [{ id: "main", type: "block", content: { tab: "active" } }, { id: "panel", type: "column", children: [{ id: "panel-body", type: "stack", children: [] }] }] }] },
  ],
};
const minimal = { id: "root", type: "row", children: [{ id: "work", type: "column", children: [{ id: "main", type: "block", content: { tab: "active" } }] }] };

test("findToggleNodes studio-like", () => {
  assert.deepEqual(findToggleNodes(studio), { sidebar: true, panel: true, extra: "studio" });
});
test("findToggleNodes main-like", () => {
  assert.deepEqual(findToggleNodes(mainLike), { sidebar: true, panel: true, extra: null });
});
test("findToggleNodes minimal / invalid", () => {
  assert.deepEqual(findToggleNodes(minimal), { sidebar: false, panel: false, extra: null });
  assert.deepEqual(findToggleNodes(null), { sidebar: false, panel: false, extra: null });
});
test("findToggleNodes ignores empty spacers and non-column extras", () => {
  const t = {
    id: "root",
    children: [{
      id: "sheet",
      children: [
        { id: "spacer", type: "row", children: [] },
        { id: "empty-col", type: "column", children: [] },
        { id: "b", type: "text", content: { mod: "x" } },
        { id: "c", type: "block", content: { mod: "notes" } },
      ],
    }],
  };
  assert.equal(findToggleNodes(t).extra, "c");
});

test("resolveKey dismiss", () => {
  for (const key of ["escape", "enter"]) {
    const r = resolveKey(k(key), ctx());
    assert.equal(r.action, "dismiss");
    assert.equal(r.keepOpen, false);
  }
});

test("resolveKey step keys", () => {
  for (const key of ["[", "-", "minus"]) assert.deepEqual(resolveKey(k(key), ctx()), { action: "step", step: 16, keepOpen: true });
  for (const key of ["]", "=", "+"]) assert.deepEqual(resolveKey(k(key), ctx()), { action: "step", step: 80, keepOpen: true });
  assert.equal(resolveKey(k("]"), ctx({ step: 120 })).step, 120);
});

test("resolveKey resize via hjkl and arrows uses step", () => {
  const dirs = { h: "left", j: "down", k: "up", l: "right" };
  for (const [key, direction] of Object.entries(dirs)) {
    assert.deepEqual(resolveKey(k(key), ctx({ step: 80 })), { action: "pane.resize", direction, px: 80, keepOpen: true });
    assert.deepEqual(resolveKey(k(direction), ctx({ step: 16 })), { action: "pane.resize", direction, px: 16, keepOpen: true });
  }
});

test("resolveKey swap via Shift+hjkl", () => {
  const dirs = { H: "left", J: "down", K: "up", L: "right" };
  for (const [key, direction] of Object.entries(dirs)) {
    assert.deepEqual(resolveKey(k(key), ctx()), { action: "pane.swap", direction, keepOpen: true });
    assert.deepEqual(resolveKey(k(key.toLowerCase(), { shift: true }), ctx()), { action: "pane.swap", direction, keepOpen: true });
  }
  assert.equal(resolveKey(k("V"), ctx()), null);
});

test("resolveKey focus via Alt+hjkl and Alt+arrows", () => {
  const dirs = { h: "left", j: "down", k: "up", l: "right" };
  for (const [key, direction] of Object.entries(dirs)) {
    assert.deepEqual(resolveKey(k(key, { alt: true }), ctx()), { action: "pane.go", direction, keepOpen: true });
    assert.deepEqual(resolveKey(k(direction, { alt: true }), ctx()), { action: "pane.go", direction, keepOpen: true });
  }
  assert.equal(resolveKey(k("v", { alt: true }), ctx()), null);
});

test("resolveKey splits, zoom, close, new tab", () => {
  for (const key of ["v", "|"]) assert.deepEqual(resolveKey(k(key), ctx()), { action: "pane.split", direction: "right", keepOpen: false });
  assert.deepEqual(resolveKey(k("s"), ctx()), { action: "pane.split", direction: "down", keepOpen: false });
  for (const key of ["f", "z"]) assert.deepEqual(resolveKey(k(key), ctx()), { action: "pane.zoom", keepOpen: false });
  for (const key of ["x", "q"]) assert.deepEqual(resolveKey(k(key), ctx()), { action: "pane.close", keepOpen: false });
  for (const key of ["c", "t"]) assert.deepEqual(resolveKey(k(key), ctx()), { action: "tab.new", keepOpen: false });
});

test("resolveKey layout switching", () => {
  assert.deepEqual(resolveKey(k("1"), ctx()), { action: "layout.switch", name: "studio", keepOpen: true });
  assert.deepEqual(resolveKey(k("3"), ctx()), { action: "layout.switch", name: "min", keepOpen: true });
  assert.equal(resolveKey(k("4"), ctx()), null);
  assert.equal(resolveKey(k("9"), ctx()), null);
  for (const key of ["tab", "space", "n"]) assert.deepEqual(resolveKey(k(key), ctx()), { action: "layout.switch", keepOpen: true });
});

test("resolveKey toggles depend on nodes", () => {
  assert.deepEqual(resolveKey(k("b"), ctx()), { action: "layout.toggle", id: "sidebar", keepOpen: true });
  assert.deepEqual(resolveKey(k("p"), ctx()), { action: "layout.toggle", id: "panel", keepOpen: true });
  assert.deepEqual(resolveKey(k("w"), ctx()), { action: "layout.toggle", id: "notes", keepOpen: true });
  const none = ctx({ nodes: { sidebar: false, panel: false, extra: null } });
  for (const key of ["b", "p", "w"]) assert.equal(resolveKey(k(key), none), null);
});

test("resolveKey GPUI key_char shifted symbols", () => {
  assert.deepEqual(
    resolveKey({ key: "\\", key_char: "|", modifiers: { shift: true } }, ctx()),
    { action: "pane.split", direction: "right", keepOpen: false },
  );
  assert.deepEqual(
    resolveKey({ key: "=", key_char: "+", modifiers: { shift: true } }, ctx()),
    { action: "step", step: 80, keepOpen: true },
  );
});

test("recordFocus keeps an immutable MRU ring", () => {
  const h = ["a", "b"];
  assert.equal(recordFocus(h, "a"), h);
  assert.equal(recordFocus(h, null), h);
  assert.equal(recordFocus(h, 5), h);
  assert.deepEqual(recordFocus(h, "b"), ["b", "a"]);
  assert.deepEqual(recordFocus(h, "c"), ["c", "a", "b"]);
  assert.deepEqual(h, ["a", "b"]);
  let ring = [];
  for (let i = 0; i < HISTORY_LIMIT + 10; i++) ring = recordFocus(ring, `p${i}`);
  assert.equal(ring.length, HISTORY_LIMIT);
  assert.equal(ring[0], `p${HISTORY_LIMIT + 9}`);
  assert.deepEqual(recordFocus(["a", "b", "c"], "c", 2), ["c", "a"]);
});

test("pickLastPane skips current and dead panes", () => {
  const live = [{ pane: "a" }, { pane: "b" }, { pane: "d" }];
  assert.equal(pickLastPane(["a", "b", "d"], "a", live), "b");
  assert.equal(pickLastPane(["a", "x", "d"], "a", live), "d");
  assert.equal(pickLastPane(["a", "x", "d"], "a", ["a", "x"]), "x");
  assert.equal(pickLastPane(["a", "b"], "a", new Set(["a"])), null);
  assert.equal(pickLastPane([], "a", live), null);
});

test("pickMasterTarget swaps with master, or MRU/second when already master", () => {
  const list = [
    { pane: "a", tab: "t1" }, { pane: "b", tab: "t1" }, { pane: "c", tab: "t1" },
    { pane: "z", tab: "t2" },
  ];
  assert.deepEqual(pickMasterTarget(list, "c", "t1"), { pane: "c", target: "a" });
  assert.deepEqual(pickMasterTarget(list, "c", undefined), { pane: "c", target: "a" });
  assert.deepEqual(pickMasterTarget(list, "a", "t1", ["a", "z", "c", "b"]), { pane: "a", target: "c" });
  assert.deepEqual(pickMasterTarget(list, "a", "t1", []), { pane: "a", target: "b" });
  assert.equal(pickMasterTarget(list, "z", "t2"), null);
  assert.equal(pickMasterTarget(list, null, "t1"), null);
});

test("diffNewPanes preserves after order", () => {
  assert.deepEqual(diffNewPanes([{ pane: "a" }], [{ pane: "b" }, { pane: "a" }, { pane: "c" }]), ["b", "c"]);
  assert.deepEqual(diffNewPanes(["a"], ["a"]), []);
});

test("buildPresetPlan builds all presets, argvs, unknown", () => {
  assert.deepEqual(Object.keys(PRESETS), ["master-stack", "grid", "three-columns"]);
  const p = buildPresetPlan("grid");
  assert.equal(p.name, "grid");
  assert.deepEqual(p.tabArgs, { name: "grid" });
  assert.equal(p.splits.length, 3);
  assert.equal(p.focusSlot, 0);
  const q = buildPresetPlan("master-stack", { name: "dev", argvs: [["zsh"], ["htop"], ["vim"]] });
  assert.deepEqual(q.tabArgs, { name: "dev", argv: ["zsh"] });
  assert.deepEqual(q.splits.map((s) => s.argv), [["htop"], ["vim"]]);
  assert.equal(PRESETS["master-stack"].splits[0].argv, undefined);
  assert.equal(buildPresetPlan("nope"), null);
  assert.equal(buildPresetPlan("toString"), null);
});

function mockApi({ delayed = 0, noTab = false, failSplitAt = -1 } = {}) {
  const state = { panes: [{ pane: "p0" }], calls: [], pending: [], sleeps: 0, n: 0 };
  const flush = () => { while (state.pending.length) state.panes.push({ pane: state.pending.shift() }); };
  let wait = 0;
  state.api = {
    run(cmd, args) {
      state.calls.push([cmd, args]);
      if (cmd === "tab.new" && noTab) return;
      if (cmd === "pane.split" && state.calls.filter((c) => c[0] === "pane.split").length - 1 === failSplitAt) return;
      if (cmd === "tab.new" || cmd === "pane.split") {
        state.pending.push(`n${++state.n}`);
        wait = delayed;
        if (!delayed) flush();
      }
    },
    panes() {
      if (state.pending.length && wait-- <= 0) flush();
      return state.panes.slice();
    },
    sleep: async () => { state.sleeps++; },
  };
  return state;
}

test("runPreset master-stack / grid / three-columns drive exact calls", async () => {
  const ms = mockApi();
  const r1 = await runPreset("master-stack", ms.api);
  assert.deepEqual(r1, { ok: true, slots: ["n1", "n2", "n3"] });
  assert.deepEqual(ms.calls, [
    ["tab.new", { name: "master-stack" }],
    ["pane.split", { direction: "right", pane: "n1" }],
    ["pane.split", { direction: "down", pane: "n2" }],
    ["pane.focus", { pane: "n1" }],
  ]);
  assert.equal(ms.sleeps, 0);

  const g = mockApi();
  const r2 = await runPreset("grid", g.api, { argvs: [null, ["b"], null, ["d"]] });
  assert.deepEqual(r2.slots, ["n1", "n2", "n3", "n4"]);
  assert.deepEqual(g.calls.slice(1), [
    ["pane.split", { direction: "right", pane: "n1", argv: ["b"] }],
    ["pane.split", { direction: "down", pane: "n1" }],
    ["pane.split", { direction: "down", pane: "n2", argv: ["d"] }],
    ["pane.focus", { pane: "n1" }],
  ]);

  const tc = mockApi();
  const r3 = await runPreset("three-columns", tc.api);
  assert.equal(r3.ok, true);
  assert.deepEqual(tc.calls.slice(1), [
    ["pane.split", { direction: "right", pane: "n1" }],
    ["pane.split", { direction: "right", pane: "n2" }],
    ["pane.focus", { pane: "n1" }],
  ]);
});

test("runPreset retries asynchronously then succeeds or aborts", async () => {
  const late = mockApi({ delayed: 2 });
  const r = await runPreset("three-columns", late.api);
  assert.equal(r.ok, true);
  assert.ok(late.sleeps > 0);

  const none = mockApi({ noTab: true });
  const rn = await runPreset("grid", none.api, { retries: 3 });
  assert.deepEqual(rn, { ok: false, slots: [], reason: "tab.new produced no pane" });
  assert.equal(none.sleeps, 3);
  assert.deepEqual(none.calls.map((c) => c[0]), ["tab.new"]);

  const bad = mockApi({ failSplitAt: 1 });
  const rb = await runPreset("master-stack", bad.api, { retries: 1 });
  assert.equal(rb.ok, false);
  assert.deepEqual(rb.slots, ["n1", "n2"]);
  assert.ok(!bad.calls.some((c) => c[0] === "pane.focus"));

  assert.equal((await runPreset("nope", mockApi().api)).ok, false);
});

test("resolveScratchpadTerminal and parseHcRunAddress", () => {
  const terms = [
    { address: "t1", name: "other" },
    { address: "t2", name: SCRATCHPAD_NAME, state: "exited" },
    { address: "t3", name: SCRATCHPAD_NAME, state: "live" },
    { address: "t4", name: SCRATCHPAD_NAME },
  ];
  assert.equal(resolveScratchpadTerminal(terms, "t1"), "t1");
  assert.equal(resolveScratchpadTerminal(terms, "t2"), "t3");
  assert.equal(resolveScratchpadTerminal(terms, null), "t3");
  assert.equal(resolveScratchpadTerminal([terms[0]], null), null);
  assert.equal(resolveScratchpadTerminal([], "t1"), null);
  assert.equal(parseHcRunAddress('{"address":"a1"}'), "a1");
  assert.equal(parseHcRunAddress('{"id":"i1"}'), "i1");
  assert.equal(parseHcRunAddress('{"terminal":"x"}'), "x");
  assert.equal(parseHcRunAddress("not json"), null);
  assert.equal(parseHcRunAddress("{}"), null);
});

test("resolveKey P2 bindings", () => {
  assert.deepEqual(resolveKey(k("m"), ctx()), { action: "hypr-tiling.master", keepOpen: true });
  assert.deepEqual(resolveKey(k("o"), ctx()), { action: "hypr-tiling.last", keepOpen: false });
  const pad = { action: "hypr-tiling.scratchpad", keepOpen: false };
  assert.deepEqual(resolveKey(k("`"), ctx()), pad);
  assert.deepEqual(resolveKey({ key: "x", key_char: "`" }, ctx()), pad);
  assert.deepEqual(resolveKey(k("S"), ctx()), pad);
  assert.deepEqual(resolveKey(k("s", { shift: true }), ctx()), pad);
  assert.deepEqual(resolveKey(k("M"), ctx()), { action: "hypr-tiling.preset-master-stack", keepOpen: false });
  assert.deepEqual(resolveKey(k("G"), ctx()), { action: "hypr-tiling.preset-grid", keepOpen: false });
  assert.deepEqual(resolveKey(k("C"), ctx()), { action: "hypr-tiling.preset-three-columns", keepOpen: false });
  assert.equal(resolveKey(k("V"), ctx()), null);
  assert.equal(resolveKey(k("m", { alt: true }), ctx()), null);
});

test("resolveKey unbound keys return null", () => {
  for (const key of ["g", "y", "0", "f1"]) assert.equal(resolveKey(k(key), ctx()), null);
  assert.equal(resolveKey(k("h", { ctrl: true }), ctx()), null);
});

test("resolveKey tiling bindings r/e/a/i", () => {
  assert.deepEqual(resolveKey(k("r"), ctx()), { action: "hypr-tiling.flip", keepOpen: true });
  assert.deepEqual(resolveKey(k("e"), ctx()), { action: "hypr-tiling.mode", keepOpen: true });
  assert.deepEqual(resolveKey(k("a"), ctx()), { action: "hypr-tiling.auto", keepOpen: true });
  assert.deepEqual(resolveKey(k("i"), ctx()), { action: "hypr-tiling.split", keepOpen: false });
  for (const key of ["r", "e", "a", "i"]) assert.equal(resolveKey(k(key, { alt: true }), ctx()), null);
  assert.equal(resolveKey(k("R"), ctx()), null);
});

// ---------------------------------------------------------------------------
// Auto-tiling engine (pure)
// ---------------------------------------------------------------------------

test("flipDir, cycleMode wrap, normalizeTile garbage", () => {
  assert.equal(flipDir("right"), "down");
  assert.equal(flipDir("down"), "right");
  assert.equal(cycleMode("dwindle"), "master");
  assert.equal(cycleMode("grid"), "dwindle");
  assert.equal(cycleMode("dwindle", -1), "grid");
  assert.equal(cycleMode("master", -7), "grid");
  assert.equal(cycleMode("bogus"), "master");
  let m = "dwindle";
  const seen = [];
  for (let i = 0; i < TILE_MODES.length; i++) { seen.push(m); m = cycleMode(m); }
  assert.deepEqual(seen, TILE_MODES);
  assert.equal(m, "dwindle");
  const def = { mode: "dwindle", flipped: false, auto: false };
  assert.deepEqual(normalizeTile(null), def);
  assert.deepEqual(normalizeTile("x"), def);
  assert.deepEqual(normalizeTile({ mode: "bogus", flipped: "yes", auto: 0 }), { mode: "dwindle", flipped: true, auto: false });
  assert.deepEqual(normalizeTile({ mode: "grid", auto: 1 }), { mode: "grid", flipped: false, auto: true });
});

test("describeTile shows the effective flip mapping", () => {
  const d = (mode, flipped, auto = false) => describeTile({ mode, flipped, auto });
  assert.equal(d("columns", false), "columns");
  assert.equal(d("columns", true), "rows");
  assert.equal(d("rows", false), "rows");
  assert.equal(d("rows", true), "columns");
  assert.equal(d("master", false), "master-left");
  assert.equal(d("master", true), "master-top");
  assert.equal(d("dwindle", false), "dwindle-right");
  assert.equal(d("dwindle", true), "dwindle-down");
  assert.equal(d("grid", false), "grid");
  assert.equal(d("grid", true), "grid-T");
  assert.equal(d("master", true, true), "master-top+auto");
  assert.equal(describeTile(undefined), "dwindle-right");
});

test("aspectDirection boundaries", () => {
  assert.equal(aspectDirection(200, 100), "right");
  assert.equal(aspectDirection(199, 100), "down");
  assert.equal(aspectDirection(10, 100), "down");
  assert.equal(aspectDirection(NaN, 10), "right");
  assert.equal(aspectDirection(10, NaN), "right");
  assert.equal(aspectDirection(0, 10), "right");
  assert.equal(aspectDirection(10, -1), "right");
  assert.equal(aspectDirection(undefined, undefined), "right");
  assert.equal(aspectDirection(100, 100, 1), "right");
  assert.equal(aspectDirection(99, 100, 1), "down");
});

test("parseHcGeometry reads real, nested and text formats", () => {
  const real = '{"address":"t276","argv":["powershell.exe","-NoExit"],"cols":204,"created_ms":1797564251833,"cwd":"C:\\\\Users","keep":true,"labels":{"herdr.seen":"0"},"pid":84108,"rows":56,"state":"live"}\n';
  assert.deepEqual(parseHcGeometry(real), { cols: 204, rows: 56 });
  assert.deepEqual(parseHcGeometry('{"size":{"cols":80,"rows":24}}'), { cols: 80, rows: 24 });
  assert.deepEqual(parseHcGeometry("cols: 80\nrows: 24"), { cols: 80, rows: 24 });
  assert.deepEqual(parseHcGeometry("rows=24 cols=100"), { cols: 100, rows: 24 });
  for (const bad of ["nope", "", "   ", null, undefined, 42, "{}", '{"cols":5}', '{"cols":0,"rows":5}', '{"cols":1.5,"rows":5}', "cols: 80"]) {
    assert.equal(parseHcGeometry(bad), null, String(bad));
  }
});

const A = (terms) => terms.map((t) => t);
const step = (terminal, focusTarget, place) => ({ terminal, focusTarget, place });

test("buildRelayoutPlan invariants for every mode, n=1..5, flipped on/off", () => {
  const names = ["a", "b", "c", "d", "e"];
  for (const mode of TILE_MODES) {
    for (const flipped of [false, true]) {
      for (let n = 1; n <= 5; n++) {
        const list = names.slice(0, n);
        const plan = buildRelayoutPlan(mode, list, "a", { flipped });
        const label = `${mode} n=${n} flipped=${flipped}`;
        assert.equal(plan.length, n - 1, label);
        const placed = new Set(["a"]);
        for (const s of plan) {
          assert.notEqual(s.terminal, "a", label);
          assert.ok(placed.has(s.focusTarget), `${label}: ${s.focusTarget} not placed before use`);
          assert.ok(!placed.has(s.terminal), `${label}: ${s.terminal} placed twice`);
          assert.ok(s.place === "right" || s.place === "down", label);
          placed.add(s.terminal);
        }
        assert.deepEqual([...placed].sort(), A(list).sort(), label);
      }
    }
  }
});

test("buildRelayoutPlan n=2 follows flipped for every mode; n<2 and bad input empty", () => {
  for (const mode of TILE_MODES) {
    assert.deepEqual(buildRelayoutPlan(mode, ["a", "b"], "a"), [step("b", "a", "right")], mode);
    assert.deepEqual(buildRelayoutPlan(mode, ["a", "b"], "a", { flipped: true }), [step("b", "a", "down")], mode);
  }
  assert.deepEqual(buildRelayoutPlan("columns", ["a"], "a"), []);
  assert.deepEqual(buildRelayoutPlan("columns", [], "a"), []);
  assert.deepEqual(buildRelayoutPlan("columns", null, "a"), []);
});

test("buildRelayoutPlan columns / rows / master / grid explicit steps", () => {
  const abc = ["a", "b", "c"];
  const abcd = ["a", "b", "c", "d"];
  assert.deepEqual(buildRelayoutPlan("columns", abc, "a"), [step("c", "a", "right"), step("b", "a", "right")]);
  assert.deepEqual(buildRelayoutPlan("columns", abc, "a", { flipped: true }), [step("c", "a", "down"), step("b", "a", "down")]);
  assert.deepEqual(buildRelayoutPlan("rows", abc, "a"), [step("c", "a", "down"), step("b", "a", "down")]);
  assert.deepEqual(buildRelayoutPlan("rows", abc, "a", { flipped: true }), [step("c", "a", "right"), step("b", "a", "right")]);
  assert.deepEqual(buildRelayoutPlan("columns", abcd, "a"), [step("c", "a", "right"), step("b", "a", "right"), step("d", "c", "right")]);
  assert.deepEqual(buildRelayoutPlan("rows", abcd, "a"), [step("c", "a", "down"), step("b", "a", "down"), step("d", "c", "down")]);

  assert.deepEqual(buildRelayoutPlan("master", abc, "a"), [step("b", "a", "right"), step("c", "b", "down")]);
  assert.deepEqual(buildRelayoutPlan("master", abc, "a", { flipped: true }), [step("b", "a", "down"), step("c", "b", "right")]);
  assert.deepEqual(buildRelayoutPlan("master", abcd, "a"), [step("b", "a", "right"), step("d", "b", "down"), step("c", "b", "down")]);

  assert.deepEqual(buildRelayoutPlan("grid", abcd, "a"), [
    step("c", "a", "down"), step("b", "a", "right"), step("d", "c", "right"),
  ]);
  assert.deepEqual(buildRelayoutPlan("grid", abcd, "a", { flipped: true }), [
    step("c", "a", "right"), step("b", "a", "down"), step("d", "c", "down"),
  ]);
  assert.deepEqual(buildRelayoutPlan("grid", ["a", "b", "c", "d", "e"], "a"), [
    step("d", "a", "down"), step("c", "a", "right"), step("b", "a", "right"), step("e", "d", "right"),
  ]);
  assert.deepEqual(buildRelayoutPlan("grid", abc, "a"), [
    step("c", "a", "down"), step("b", "a", "right"),
  ]);
});

test("buildRelayoutPlan anchor ordering", () => {
  assert.deepEqual(buildRelayoutPlan("columns", ["a", "b", "c"], "c"), [step("b", "c", "right"), step("a", "c", "right")]);
  assert.deepEqual(buildRelayoutPlan("columns", ["a", "b", "c"], "zzz"), buildRelayoutPlan("columns", ["a", "b", "c"], "a"));
  assert.deepEqual(buildRelayoutPlan("columns", ["a", "b", "c"], undefined), buildRelayoutPlan("columns", ["a", "b", "c"], "a"));
});

test("buildRelayoutPlan dwindle with geometry follows halving; without it alternates", () => {
  const abcd = ["a", "b", "c", "d"];
  const places = (p) => p.map((s) => s.place);
  assert.deepEqual(places(buildRelayoutPlan("dwindle", abcd, "a", { cols: 200, rows: 56 })), ["right", "down", "right"]);
  assert.deepEqual(places(buildRelayoutPlan("dwindle", abcd, "a", { cols: 80, rows: 56 })), ["down", "right", "down"]);
  assert.deepEqual(buildRelayoutPlan("dwindle", abcd, "a", { cols: 200, rows: 56 }).map((s) => s.focusTarget), ["a", "b", "c"]);
  assert.deepEqual(buildRelayoutPlan("dwindle", abcd, "a"), [step("b", "a", "right"), step("c", "b", "down"), step("d", "c", "right")]);
  assert.deepEqual(places(buildRelayoutPlan("dwindle", ["a", "b", "c"], "a")), ["right", "down"]);
});

test("buildRelayoutPlan flipped dwindle inverts only step 1", () => {
  const abcd = ["a", "b", "c", "d"];
  const flippedGeom = buildRelayoutPlan("dwindle", abcd, "a", { flipped: true, cols: 200, rows: 56 });
  // geometry simulation follows the inverted first split: 200x56 -> down -> 200x28 -> right -> 100x28 -> right
  assert.deepEqual(flippedGeom.map((s) => s.place), ["down", "right", "right"]);
  const flippedNoGeom = buildRelayoutPlan("dwindle", abcd, "a", { flipped: true });
  assert.deepEqual(flippedNoGeom.map((s) => s.place), ["down", "down", "right"]);
  // n == 2 with geometry: wide -> right, flipped -> down; tall -> down, flipped -> right
  assert.equal(buildRelayoutPlan("dwindle", ["a", "b"], "a", { cols: 200, rows: 56 })[0].place, "right");
  assert.equal(buildRelayoutPlan("dwindle", ["a", "b"], "a", { cols: 200, rows: 56, flipped: true })[0].place, "down");
  assert.equal(buildRelayoutPlan("dwindle", ["a", "b"], "a", { cols: 80, rows: 56 })[0].place, "down");
  assert.equal(buildRelayoutPlan("dwindle", ["a", "b"], "a", { cols: 80, rows: 56, flipped: true })[0].place, "right");
});

test("planAppend dwindle, master, relayout modes, empty", () => {
  const ex = ["a", "b", "c"];
  assert.deepEqual(planAppend({ mode: "dwindle" }, ex, "n", { lastFocused: "b", cols: 200, rows: 56 }), { kind: "step", step: step("n", "b", "right") });
  assert.deepEqual(planAppend({ mode: "dwindle" }, ex, "n", { lastFocused: "b", cols: 80, rows: 56 }), { kind: "step", step: step("n", "b", "down") });
  assert.deepEqual(planAppend({ mode: "dwindle" }, ex, "n", { lastFocused: "zzz", cols: 200, rows: 56 }), { kind: "step", step: step("n", "c", "right") });
  assert.deepEqual(planAppend(null, ex, "n", {}), { kind: "step", step: step("n", "c", "right") });

  assert.deepEqual(planAppend({ mode: "master" }, ["a"], "n"), { kind: "step", step: step("n", "a", "right") });
  assert.deepEqual(planAppend({ mode: "master", flipped: true }, ["a"], "n"), { kind: "step", step: step("n", "a", "down") });
  assert.deepEqual(planAppend({ mode: "master" }, ["a", "b"], "n"), { kind: "step", step: step("n", "b", "down") });
  assert.deepEqual(planAppend({ mode: "master", flipped: true }, ex, "n"), { kind: "step", step: step("n", "c", "right") });

  for (const mode of ["columns", "rows", "grid"]) assert.deepEqual(planAppend({ mode }, ex, "n"), { kind: "relayout" });
  assert.equal(planAppend({ mode: "dwindle" }, [], "n"), null);
  assert.equal(planAppend({ mode: "columns" }, undefined, "n"), null);
});

test("planEqualize moves one shared edge per step", () => {
  const g = (...cells) => cells.map((c, i) => ({ pane: `g${i}`, cells: c }));
  assert.deepEqual(planEqualize(g(49, 49, 101), 7), [
    { direction: "right", pane: "g0", px: 119 },
    { direction: "right", pane: "g1", px: 245 },
  ]);
  assert.deepEqual(planEqualize(g(30, 70), 16, "down"), [{ direction: "down", pane: "g0", px: 320 }]);
  assert.deepEqual(planEqualize(g(70, 30), 16, "down"), [{ direction: "down", pane: "g0", px: -320 }]);
  assert.deepEqual(planEqualize(g(50, 50), 7), []);
  assert.deepEqual(planEqualize(g(33, 34, 33), 7), []);
  assert.deepEqual(planEqualize(g(10, 11), 0.1), []);
  assert.deepEqual(planEqualize(g(10), 7), []);
  assert.deepEqual(planEqualize([], 7), []);
  assert.deepEqual(planEqualize(null, 7), []);
  assert.deepEqual(planEqualize(g(10, 20), 0), []);
  assert.deepEqual(planEqualize(g(10, 20), NaN), []);
  assert.deepEqual(planEqualize([{ pane: "x", cells: 10 }, { pane: "y", cells: 0 }], 7), []);
  assert.deepEqual(planEqualize([{ pane: "x", cells: 10 }, null], 7), []);
});

test("detectPairOrientation", () => {
  const G = (cols, rows) => ({ cols, rows });
  assert.equal(detectPairOrientation(G(60, 56), G(40, 56)), "right");
  assert.equal(detectPairOrientation(G(204, 28), G(204, 27)), "down");
  assert.equal(detectPairOrientation({ size: G(60, 56) }, { size: G(40, 56) }), "right");
  // even splits: the shared region decides, else aspect heuristic
  assert.equal(detectPairOrientation(G(100, 28), G(100, 28), G(200, 28)), "right");
  assert.equal(detectPairOrientation(G(100, 28), G(100, 28), G(100, 56)), "down");
  assert.equal(detectPairOrientation(G(100, 28), G(100, 28)), "down");
  assert.equal(detectPairOrientation(G(50, 56), G(50, 56)), "right");
  // unrelated sizes / bad input
  assert.equal(detectPairOrientation(G(60, 20), G(100, 40)), null);
  assert.equal(detectPairOrientation(null, G(10, 10)), null);
  assert.equal(detectPairOrientation(G(10, 10), { cols: 0, rows: 5 }), null);
});

test("tile store is immutable and defaults safely", () => {
  assert.deepEqual(getTile(undefined, "x"), { mode: "dwindle", flipped: false, auto: false });
  assert.deepEqual(getTile({ x: { mode: "bogus", auto: true } }, "x"), { mode: "dwindle", flipped: false, auto: true });
  const tiles = Object.freeze({ a: Object.freeze({ mode: "grid", flipped: false, auto: false }) });
  const next = setTile(tiles, "a", { flipped: true });
  assert.notEqual(next, tiles);
  assert.deepEqual(tiles.a, { mode: "grid", flipped: false, auto: false });
  assert.deepEqual(next.a, { mode: "grid", flipped: true, auto: false });
  assert.deepEqual(setTile(undefined, "b", { auto: true }), { b: { mode: "dwindle", flipped: false, auto: true } });
  assert.deepEqual(setTile(tiles, "b", { mode: "nope" }).b, { mode: "dwindle", flipped: false, auto: false });
  const many = { a: { mode: "grid" }, b: { mode: "rows" }, c: { mode: "master" } };
  assert.deepEqual(Object.keys(pruneTiles(many, ["a", "c", "zzz"])), ["a", "c"]);
  assert.deepEqual(pruneTiles(many, []), {});
  assert.deepEqual(pruneTiles(undefined, ["a"]), {});
});

test("guard: tryBeginOp busy / expiry / endOp / ownsTerminal", () => {
  assert.equal(guardActive(null, 0), false);
  const g = tryBeginOp(null, "a", ["t1"], 1000);
  assert.deepEqual(g, { opId: "a", terminals: ["t1"], until: 21000, active: true });
  assert.equal(guardActive(g, 20999), true);
  assert.equal(guardActive(g, 21000), false);
  assert.equal(tryBeginOp(g, "b", [], 2000), null);
  assert.notEqual(tryBeginOp(g, "a", [], 2000), null);
  assert.notEqual(tryBeginOp(g, "b", [], 21001), null);
  assert.equal(endOp(g, "b", 5000), g);
  assert.equal(endOp(null, "a", 5000), null);
  const ended = endOp(g, "a", 5000);
  assert.deepEqual(ended, { opId: "a", terminals: ["t1"], until: 6500, active: false });
  assert.notEqual(tryBeginOp(ended, "b", [], 5001), null);
  assert.equal(ownsTerminal(ended, "t1", 6000), true);
  assert.equal(ownsTerminal(ended, "t2", 6000), false);
  assert.equal(ownsTerminal(ended, "t1", 7000), false);
  assert.equal(ownsTerminal(null, "t1", 0), false);
});

test("detectNewTerminals seeds, reports, honors guard, drops removed", () => {
  const P = (pane, tab, terminal) => ({ pane, tab, terminal });
  const panes = [P("p1", "x", "t1"), P("p2", "x", "t2"), P("p3", "y", "t9"), P("pm", "x", null)];
  const seeded = detectNewTerminals({}, panes, null, 1000);
  assert.deepEqual(seeded.fresh, []);
  assert.deepEqual(seeded.nextKnown, { x: ["t1", "t2"], y: ["t9"] });

  const r = detectNewTerminals({ x: ["t1"], y: ["t9"] }, panes, null, 1000);
  assert.deepEqual(r.fresh, [{ tab: "x", terminal: "t2" }]);
  assert.deepEqual(r.nextKnown, { x: ["t1", "t2"], y: ["t9"] });

  // a tab not yet in known is seeded, not fresh
  assert.deepEqual(detectNewTerminals({ x: ["t1", "t2"] }, panes, null, 1000).fresh, []);

  // active guard: nothing fresh, union keeps the re-kept terminal known afterwards
  const guard = { opId: "o", terminals: ["t2"], until: 2000, active: true };
  const during = detectNewTerminals({ x: ["t1"], y: ["t9"] }, panes, guard, 1000);
  assert.deepEqual(during.fresh, []);
  assert.deepEqual(during.nextKnown.x, ["t1", "t2"]);
  assert.deepEqual(detectNewTerminals(during.nextKnown, panes, guard, 3000).fresh, []);

  // grace period after endOp still suppresses; after it, unknown terminals are fresh
  const ended = endOp(tryBeginOp(null, "o", ["t2"], 1000), "o", 1000);
  assert.deepEqual(detectNewTerminals({ x: ["t1"] }, panes, ended, 2000).fresh, []);
  assert.deepEqual(detectNewTerminals({ x: ["t1"] }, panes, ended, 3000).fresh, [{ tab: "x", terminal: "t2" }]);

  // removed terminals drop out of nextKnown
  const gone = detectNewTerminals({ x: ["t1", "t2", "t3"] }, panes.slice(0, 2), null, 1000);
  assert.deepEqual(gone.fresh, []);
  assert.deepEqual(gone.nextKnown, { x: ["t1", "t2"] });
});

test("resolveSpaceId and firstPaneInTab", () => {
  const spaces = [{ id: "s1" }, { id: "s2" }];
  assert.equal(resolveSpaceId(spaces, 1), "s1");
  assert.equal(resolveSpaceId(spaces, 2), "s2");
  assert.equal(resolveSpaceId(spaces, 3), null);
  assert.equal(resolveSpaceId(spaces, 0), null);
  assert.equal(resolveSpaceId(spaces, 1.5), null);
  assert.equal(resolveSpaceId(undefined, 1), null);
  const panes = [
    { pane: "p0", tab: "a", terminal: null },
    { pane: "p1", tab: "a", terminal: "t1" },
    { pane: "p2", tab: "b", terminal: null },
  ];
  assert.equal(firstPaneInTab(panes, "a"), "p1");
  assert.equal(firstPaneInTab(panes, "b"), "p2");
  assert.equal(firstPaneInTab(panes, "zzz"), null);
  assert.equal(firstPaneInTab(undefined, "a"), null);
});

// ---------------------------------------------------------------------------
// Executors (fake api)
// ---------------------------------------------------------------------------

/**
 * Fake herdr: commands apply immediately; `terminal.keep` inserts after the focused pane;
 * `stallKeep[t] = n` swallows the first n keeps of terminal t (simulates a slow/lost command).
 */
function fakeTiling({ panes, focus, geom = {}, spaces = [], stallKeep = {}, hcFail = false, resizeFail = false, guard = null, now = 1000 }) {
  const state = {
    panes: panes.map((p) => ({ ...p })),
    focus,
    guard,
    counter: 0,
    calls: [],
    hcCalls: [],
    stall: { ...stallKeep },
    paneOf: (t) => state.panes.find((p) => p.terminal === t)?.pane ?? null,
  };
  const find = (id) => state.panes.find((p) => p.pane === id);
  const api = {
    panes: () => state.panes.map((p) => ({ ...p })),
    focused: () => {
      const p = find(state.focus);
      return p ? { pane: p.pane, terminal: p.terminal, tab: p.tab, space: p.space } : null;
    },
    spaces: () => spaces,
    async run(name, args) {
      state.calls.push([name, args]);
      switch (name) {
        case "terminal.park": {
          const i = state.panes.findIndex((p) => p.terminal === args.terminal);
          if (i < 0) throw new Error("not kept");
          const [gone] = state.panes.splice(i, 1);
          if (state.focus === gone.pane) state.focus = state.panes[0]?.pane ?? null;
          break;
        }
        case "pane.focus":
          if (!find(args.pane)) throw new Error("no such pane");
          state.focus = args.pane;
          break;
        case "terminal.keep": {
          if (state.stall[args.terminal] > 0) { state.stall[args.terminal]--; break; }
          const at = state.panes.findIndex((p) => p.pane === state.focus);
          if (at < 0) throw new Error("no focused pane");
          const base = state.panes[at];
          state.panes.splice(at + 1, 0, { pane: `n${++state.counter}`, terminal: args.terminal, tab: base.tab, space: base.space });
          break;
        }
        case "pane.zoom": {
          const p = find(args.pane);
          p.zoomed = !p.zoomed;
          break;
        }
        case "pane.resize":
          if (resizeFail) throw new Error("resize failed");
          break;
        case "space.select": {
          const first = state.panes.find((p) => p.space === args.id);
          if (!first) throw new Error("no such space");
          state.focus = first.pane;
          break;
        }
        default:
          break;
      }
    },
    async hc(args) {
      state.hcCalls.push(args);
      if (hcFail) throw new Error("hc failed");
      const g = geom[args[1]];
      return { stdout: g ? JSON.stringify({ address: args[1], ...g }) : "" };
    },
    async sleep() {},
    now: () => now,
    guard: { get: () => state.guard, set: (g) => { state.guard = g; } },
  };
  return { api, state };
}

const tp = (pane, terminal, over = {}) => ({ pane, terminal, tab: "T1", space: "S1", ...over });
const FAST = { retries: 3, retryMs: 1 };
const names = (state) => state.calls.map(([n]) => n);
const ADDRS = (state) => state.panes.map((p) => p.terminal);

test("runRelayout columns n=3: exact ordered calls, equalize, focus restored", async () => {
  const { api, state } = fakeTiling({
    panes: [tp("p0", "t0"), tp("p1", "t1"), tp("p2", "t2")],
    focus: "p1",
    geom: { t0: { cols: 49, rows: 56 }, t1: { cols: 49, rows: 56 }, t2: { cols: 101, rows: 56 } },
  });
  const res = await runRelayout(api, { tab: "T1", mode: "columns", ...FAST });
  assert.equal(res.ok, true);
  assert.deepEqual(state.calls, [
    ["terminal.park", { terminal: "t1" }],
    ["terminal.park", { terminal: "t2" }],
    ["pane.focus", { pane: "p0" }],
    ["terminal.keep", { terminal: "t2", place: "right" }],
    ["pane.focus", { pane: "p0" }],
    ["terminal.keep", { terminal: "t1", place: "right" }],
    ["pane.resize", { direction: "right", pane: "p0", px: 119 }],
    ["pane.resize", { direction: "right", pane: state.paneOf("t1"), px: 245 }],
    ["pane.focus", { pane: state.paneOf("t1") }],
  ]);
  assert.deepEqual(ADDRS(state), ["t0", "t1", "t2"]);
  assert.equal(state.focus, state.paneOf("t1"));
  assert.equal(state.guard.active, false);
});

test("runRelayout equalize failure never fails the relayout", async () => {
  const noGeom = fakeTiling({ panes: [tp("p0", "t0"), tp("p1", "t1"), tp("p2", "t2")], focus: "p0" });
  const r1 = await runRelayout(noGeom.api, { tab: "T1", mode: "columns", ...FAST });
  assert.equal(r1.ok, true);
  assert.match(r1.status, /equalize skipped/);
  assert.ok(!names(noGeom.state).includes("pane.resize"));
  assert.deepEqual(ADDRS(noGeom.state), ["t0", "t1", "t2"]);

  const geom = { t0: { cols: 49, rows: 56 }, t1: { cols: 49, rows: 56 }, t2: { cols: 101, rows: 56 } };
  const badResize = fakeTiling({ panes: [tp("p0", "t0"), tp("p1", "t1"), tp("p2", "t2")], focus: "p0", geom, resizeFail: true });
  const r2 = await runRelayout(badResize.api, { tab: "T1", mode: "columns", ...FAST });
  assert.equal(r2.ok, true);
  assert.match(r2.status, /equalize skipped/);
  assert.deepEqual(ADDRS(badResize.state), ["t0", "t1", "t2"]);
  assert.equal(badResize.state.guard.active, false);

  const hcDown = fakeTiling({ panes: [tp("p0", "t0"), tp("p1", "t1")], focus: "p0", hcFail: true });
  assert.equal((await runRelayout(hcDown.api, { tab: "T1", mode: "dwindle", ...FAST })).ok, true);
});

test("runRelayout unzooms first and never touches mod panes or other tabs", async () => {
  const { api, state } = fakeTiling({
    panes: [tp("p0", "t0", { zoomed: true }), tp("pm", null), tp("p1", "t1"), tp("px", "tx", { tab: "T2" })],
    focus: "p1",
  });
  const res = await runRelayout(api, { tab: "T1", mode: "columns", ...FAST });
  assert.equal(res.ok, true);
  assert.deepEqual(state.calls[0], ["pane.zoom", { pane: "p0" }]);
  assert.equal(state.panes.find((p) => p.pane === "p0").zoomed, false);
  assert.ok(!JSON.stringify(state.calls).includes('"pm"'));
  assert.ok(!JSON.stringify(state.calls).includes('"tx"'));
  assert.ok(!JSON.stringify(state.calls).includes('"px"'));
  assert.ok(state.panes.some((p) => p.pane === "pm" && p.terminal === null));
  assert.equal(state.paneOf("tx"), "px");
});

test("runRelayout nothing to tile with < 2 terminals", async () => {
  const { api, state } = fakeTiling({ panes: [tp("p0", "t0"), tp("pm", null)], focus: "p0" });
  const res = await runRelayout(api, { tab: "T1", mode: "columns", ...FAST });
  assert.equal(res.ok, true);
  assert.equal(res.status, "nothing to tile");
  assert.equal(state.calls.length, 0);
  assert.equal(state.guard, null);
});

test("runRelayout keep timeout recovers every terminal and reports failure", async () => {
  const { api, state } = fakeTiling({
    panes: [tp("p0", "t0"), tp("p1", "t1"), tp("p2", "t2")],
    focus: "p0",
    stallKeep: { t2: 1 },
  });
  const res = await runRelayout(api, { tab: "T1", mode: "columns", ...FAST });
  assert.equal(res.ok, false);
  assert.match(res.reason, /keep timed out for t2/);
  assert.deepEqual([...ADDRS(state)].sort(), ["t0", "t1", "t2"]);
  assert.equal(state.guard.active, false);
});

test("runRelayout busy guard returns busy without touching herdr", async () => {
  const busy = { opId: "other", terminals: [], until: 11000, active: true };
  const { api, state } = fakeTiling({ panes: [tp("p0", "t0"), tp("p1", "t1")], focus: "p0", guard: busy });
  const res = await runRelayout(api, { tab: "T1", mode: "columns", ...FAST });
  assert.equal(res.ok, false);
  assert.equal(res.reason, "busy");
  assert.equal(state.calls.length, 0);
  assert.equal(state.guard, busy);
});

test("runFlip with exactly 2 terminals detects the real orientation, not the tracked flag", async () => {
  const keepPlace = (state) => state.calls.find(([n]) => n === "terminal.keep")[1].place;
  // side by side (equal rows): flip -> stacked, even though tracked flipped is already true
  const sbs = fakeTiling({
    panes: [tp("p0", "t0"), tp("p1", "t1")], focus: "p0",
    geom: { t0: { cols: 60, rows: 56 }, t1: { cols: 40, rows: 56 } },
  });
  const r1 = await runFlip(sbs.api, { tab: "T1", tile: { mode: "columns", flipped: true }, ...FAST });
  assert.equal(r1.ok, true);
  assert.equal(r1.flipped, true);
  assert.equal(keepPlace(sbs.state), "down");

  // stacked (equal cols): flip -> side by side, even though tracked flipped is false
  const stacked = fakeTiling({
    panes: [tp("p0", "t0"), tp("p1", "t1")], focus: "p0",
    geom: { t0: { cols: 204, rows: 28 }, t1: { cols: 204, rows: 27 } },
  });
  const r2 = await runFlip(stacked.api, { tab: "T1", tile: { mode: "columns", flipped: false } });
  assert.equal(r2.ok, true);
  assert.equal(r2.flipped, false);
  assert.equal(keepPlace(stacked.state), "right");

  // dwindle: wide shared region is naturally "right"; side by side -> want down -> flipped
  const dw = fakeTiling({
    panes: [tp("p0", "t0"), tp("p1", "t1")], focus: "p0",
    geom: { t0: { cols: 130, rows: 56 }, t1: { cols: 70, rows: 56 } },
  });
  const r3 = await runFlip(dw.api, { tab: "T1", tile: { mode: "dwindle", flipped: false } });
  assert.equal(r3.flipped, true);
  assert.equal(keepPlace(dw.state), "down");
});

test("runFlip with > 2 terminals toggles the tracked flag", async () => {
  const panes = () => [tp("p0", "t0"), tp("p1", "t1"), tp("p2", "t2")];
  const on = fakeTiling({ panes: panes(), focus: "p0" });
  const r1 = await runFlip(on.api, { tab: "T1", tile: { mode: "columns", flipped: false } });
  assert.equal(r1.ok, true);
  assert.equal(r1.flipped, true);
  assert.deepEqual(on.state.calls.filter(([n]) => n === "terminal.keep").map(([, a]) => a.place), ["down", "down"]);
  assert.ok(on.state.hcCalls.every((c) => c[0] === "get"));

  const off = fakeTiling({ panes: panes(), focus: "p0" });
  const r2 = await runFlip(off.api, { tab: "T1", tile: { mode: "columns", flipped: true } });
  assert.equal(r2.flipped, false);
  assert.deepEqual(off.state.calls.filter(([n]) => n === "terminal.keep").map(([, a]) => a.place), ["right", "right"]);
});

test("runFlip keeps the old flag when the relayout fails", async () => {
  const busy = { opId: "other", terminals: [], until: 11000, active: true };
  const { api } = fakeTiling({ panes: [tp("p0", "t0"), tp("p1", "t1"), tp("p2", "t2")], focus: "p0", guard: busy });
  const res = await runFlip(api, { tab: "T1", tile: { mode: "columns", flipped: false } });
  assert.equal(res.ok, false);
  assert.equal(res.flipped, false);
});

test("runToggleAuto: on relayouts to the current mode, off only clears the flag", async () => {
  const on = fakeTiling({ panes: [tp("p0", "t0"), tp("p1", "t1"), tp("p2", "t2")], focus: "p0" });
  const r1 = await runToggleAuto(on.api, { tab: "T1", tile: { mode: "columns", flipped: true, auto: false }, ...FAST });
  assert.equal(r1.ok, true);
  assert.equal(r1.auto, true);
  assert.match(r1.status, /^auto on/);
  assert.deepEqual(on.state.calls.filter(([n]) => n === "terminal.park").map(([, a]) => a.terminal), ["t1", "t2"]);
  assert.deepEqual(on.state.calls.filter(([n]) => n === "terminal.keep").map(([, a]) => a.place), ["down", "down"]);

  const off = fakeTiling({ panes: [tp("p0", "t0"), tp("p1", "t1")], focus: "p0" });
  const r2 = await runToggleAuto(off.api, { tab: "T1", tile: { mode: "columns", auto: true } });
  assert.equal(r2.ok, true);
  assert.equal(r2.auto, false);
  assert.equal(r2.status, "auto off");
  assert.equal(off.state.calls.length, 0);
  assert.equal(off.state.guard, null);

  const single = fakeTiling({ panes: [tp("p0", "t0")], focus: "p0" });
  const r3 = await runToggleAuto(single.api, { tab: "T1", tile: {} });
  assert.equal(r3.auto, true);
  assert.equal(r3.status, "auto on (nothing to tile)");
});

test("runSmartSplit follows the focused pane's aspect, falls back to right", async () => {
  const wide = fakeTiling({ panes: [tp("p0", "t0")], focus: "p0", geom: { t0: { cols: 200, rows: 56 } } });
  assert.equal((await runSmartSplit(wide.api)).ok, true);
  assert.deepEqual(wide.state.calls, [["pane.split", { direction: "right", pane: "p0" }]]);

  const tall = fakeTiling({ panes: [tp("p0", "t0")], focus: "p0", geom: { t0: { cols: 80, rows: 56 } } });
  await runSmartSplit(tall.api);
  assert.deepEqual(tall.state.calls, [["pane.split", { direction: "down", pane: "p0" }]]);

  const down = fakeTiling({ panes: [tp("p0", "t0")], focus: "p0", hcFail: true });
  assert.equal((await runSmartSplit(down.api)).ok, true);
  assert.deepEqual(down.state.calls, [["pane.split", { direction: "right", pane: "p0" }]]);

  const none = fakeTiling({ panes: [tp("pm", null)], focus: "pm" });
  const res = await runSmartSplit(none.api);
  assert.equal(res.ok, false);
  assert.equal(res.reason, "no focused terminal pane");
  assert.equal(none.state.calls.length, 0);
});

const moveWorld = (over = {}) => fakeTiling({
  panes: [tp("p0", "t0"), tp("p1", "t1"), tp("p2", "t2", { tab: "T2", space: "S2" })],
  focus: "p1",
  spaces: [{ id: "S1" }, { id: "S2" }],
  ...over,
});

test("runMoveToSpace happy path call order", async () => {
  const { api, state } = moveWorld();
  const res = await runMoveToSpace(api, 2, FAST);
  assert.equal(res.ok, true);
  assert.deepEqual(state.calls, [
    ["terminal.park", { terminal: "t1" }],
    ["space.select", { id: "S2" }],
    ["pane.focus", { pane: "p2" }],
    ["terminal.keep", { terminal: "t1", place: "right" }],
  ]);
  assert.equal(state.panes.find((p) => p.terminal === "t1").tab, "T2");
  assert.equal(state.guard.active, false);
});

test("runMoveToSpace refusals make no herdr calls", async () => {
  const last = moveWorld({ focus: "p2" });
  const r1 = await runMoveToSpace(last.api, 1, FAST);
  assert.deepEqual([r1.ok, r1.reason], [false, "last pane in tab"]);
  assert.equal(last.state.calls.length, 0);

  const same = moveWorld();
  assert.deepEqual([(await runMoveToSpace(same.api, 1, FAST)).reason], ["already there"]);
  assert.equal(same.state.calls.length, 0);

  const unknown = moveWorld();
  const r3 = await runMoveToSpace(unknown.api, 3, FAST);
  assert.equal(r3.ok, false);
  assert.match(r3.reason, /no space 3/);
  assert.equal(unknown.state.calls.length, 0);

  const busy = moveWorld({ guard: { opId: "other", terminals: [], until: 11000, active: true } });
  assert.equal((await runMoveToSpace(busy.api, 2, FAST)).reason, "busy");
  assert.equal(busy.state.calls.length, 0);
});

test("runMoveToSpace recovery restores the terminal in the source tab", async () => {
  const { api, state } = moveWorld({ stallKeep: { t1: 1 } });
  const res = await runMoveToSpace(api, 2, FAST);
  assert.equal(res.ok, false);
  assert.match(res.reason, /keep timed out/);
  assert.match(res.status, /restored/);
  const back = state.panes.find((p) => p.terminal === "t1");
  assert.ok(back);
  assert.equal(back.tab, "T1");
  assert.deepEqual(state.calls.filter(([n]) => n === "space.select").map(([, a]) => a.id), ["S2", "S1"]);
  assert.equal(state.guard.active, false);
});

test("runAutoPlace dwindle places one step from the split target's geometry", async () => {
  for (const [geom, place] of [[{ cols: 200, rows: 56 }, "right"], [{ cols: 80, rows: 56 }, "down"]]) {
    const { api, state } = fakeTiling({
      panes: [tp("p0", "t0"), tp("p1", "t1"), tp("p2", "t2")], focus: "p2", geom: { t1: geom },
    });
    const res = await runAutoPlace(api, { tab: "T1", newTerminal: "t2", tile: { mode: "dwindle", auto: true }, lastFocused: "t1", ...FAST });
    assert.equal(res.ok, true);
    assert.deepEqual(state.calls, [
      ["terminal.park", { terminal: "t2" }],
      ["pane.focus", { pane: "p1" }],
      ["terminal.keep", { terminal: "t2", place }],
      ["pane.focus", { pane: state.paneOf("t2") }],
    ]);
    assert.equal(state.guard.active, false);
  }
});

test("runAutoPlace columns goes through relayout with the new terminal last", async () => {
  const { api, state } = fakeTiling({
    panes: [tp("p0", "t0"), tp("p2", "t2"), tp("p1", "t1")], focus: "p2",
  });
  const res = await runAutoPlace(api, { tab: "T1", newTerminal: "t2", tile: { mode: "columns", auto: true }, ...FAST });
  assert.equal(res.ok, true);
  assert.deepEqual(state.calls.filter(([n]) => n === "terminal.park").map(([, a]) => a.terminal), ["t1", "t2"]);
  assert.deepEqual(state.calls.filter(([n]) => n === "terminal.keep").map(([, a]) => a.terminal), ["t2", "t1"]);
  assert.deepEqual(ADDRS(state), ["t0", "t1", "t2"]);
});

test("runAutoPlace skips when auto is off, terminal is gone, or guard is busy", async () => {
  const off = fakeTiling({ panes: [tp("p0", "t0"), tp("p1", "t1")], focus: "p1" });
  const r1 = await runAutoPlace(off.api, { tab: "T1", newTerminal: "t1", tile: { mode: "dwindle", auto: false }, ...FAST });
  assert.equal(r1.ok, true);
  assert.equal(r1.skipped, true);
  assert.equal(off.state.calls.length, 0);

  const gone = fakeTiling({ panes: [tp("p0", "t0"), tp("p1", "t1")], focus: "p1" });
  const r2 = await runAutoPlace(gone.api, { tab: "T1", newTerminal: "tZ", tile: { mode: "dwindle", auto: true }, ...FAST });
  assert.equal(r2.skipped, true);
  assert.equal(gone.state.calls.length, 0);

  const busy = fakeTiling({
    panes: [tp("p0", "t0"), tp("p1", "t1")], focus: "p1",
    guard: { opId: "other", terminals: [], until: 11000, active: true },
  });
  const r3 = await runAutoPlace(busy.api, { tab: "T1", newTerminal: "t1", tile: { mode: "dwindle", auto: true }, ...FAST });
  assert.equal(r3.ok, false);
  assert.equal(r3.reason, "busy");
  assert.equal(busy.state.calls.length, 0);
});
