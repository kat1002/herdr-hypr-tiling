// Pure logic for the Hypr Tiling mod. No herdr / gpui-kit imports.

export const STEPS = [16, 40, 80, 120];
export const DEFAULT_STEP = 40;

const CORE_IDS = new Set([
  "root", "sidebar", "work", "tabs", "work-body", "sheet", "main", "panel",
  "panel-body", "sheet-left-margin", "sheet-right-margin", "work-bottom",
]);

/** Move `delta` positions (sign only) through STEPS, clamped. Unknown step snaps to nearest. */
export function nextStep(step, delta) {
  let idx = STEPS.indexOf(step);
  if (idx < 0) {
    idx = 0;
    for (let i = 1; i < STEPS.length; i++) {
      if (Math.abs(STEPS[i] - step) < Math.abs(STEPS[idx] - step)) idx = i;
    }
  }
  const next = Math.min(STEPS.length - 1, Math.max(0, idx + Math.sign(delta || 0)));
  return STEPS[next];
}

function childrenOf(node) {
  return Array.isArray(node?.children) ? node.children : Array.isArray(node?.nodes) ? node.nodes : [];
}

function find(node, pred) {
  if (!node || typeof node !== "object") return null;
  if (pred(node)) return node;
  for (const c of childrenOf(node)) {
    const hit = find(c, pred);
    if (hit) return hit;
  }
  return null;
}

function isColumnOrBlock(node) {
  const kind = node.kind ?? node.type;
  return kind === undefined || kind === "column" || kind === "block";
}

function hasContentOrChildren(node) {
  return Boolean(node.content) || childrenOf(node).length > 0;
}

/** Inspect a layout() JSON tree for toggleable panels. */
export function findToggleNodes(layoutTree) {
  const out = { sidebar: false, panel: false, extra: null };
  if (!layoutTree || typeof layoutTree !== "object") return out;
  const root = layoutTree.root && typeof layoutTree.root === "object" ? layoutTree.root : layoutTree;

  out.sidebar = !!find(root, (n) => n.id === "sidebar");
  out.panel = !!find(root, (n) => n.id === "panel");

  const scope = find(root, (n) => n.id === "sheet") ?? root;
  const extra = find(scope, (n) =>
    typeof n.id === "string" && !CORE_IDS.has(n.id) && isColumnOrBlock(n) && hasContentOrChildren(n));
  out.extra = extra ? extra.id : null;
  return out;
}

const DIRS = { h: "left", j: "down", k: "up", l: "right", left: "left", down: "down", up: "up", right: "right" };
const ARROWS = new Set(["left", "right", "up", "down"]);

function normalize(event) {
  const ks = event?.keystroke ?? event ?? {};
  const mods = ks.modifiers ?? event?.modifiers ?? ks;
  const key = String(ks.key ?? event?.key ?? "");
  const rawChar = ks.key_char ?? event?.key_char;
  const keyChar = typeof rawChar === "string" ? rawChar : "";
  const isSingle = key.length === 1;
  const upper = isSingle && key !== key.toLowerCase();
  return {
    key: key.toLowerCase(),
    keyChar,
    raw: key,
    shift: !!(mods.shift ?? event?.shift) || upper,
    alt: !!(mods.alt ?? event?.alt),
    ctrl: !!(mods.control ?? mods.ctrl ?? event?.ctrl),
    meta: !!(mods.platform ?? mods.meta ?? mods.cmd ?? event?.meta),
  };
}

const dismiss = () => ({ action: "dismiss", keepOpen: false });

export const HISTORY_LIMIT = 32;
export const SCRATCHPAD_NAME = "hypr-scratchpad";

const paneIdOf = (p) => (typeof p === "string" ? p : p?.pane);

function idSet(list) {
  const out = new Set();
  for (const p of list ?? []) {
    const id = paneIdOf(p);
    if (id) out.add(id);
  }
  return out;
}

/** Immutable MRU ring (most recent first). */
export function recordFocus(history, paneId, limit = HISTORY_LIMIT) {
  if (!paneId || typeof paneId !== "string" || history[0] === paneId) return history;
  return [paneId, ...history.filter((id) => id !== paneId)].slice(0, limit);
}

/** Most recent live pane in `history` other than the current one, or null. */
export function pickLastPane(history, currentPaneId, livePanes) {
  const live = livePanes instanceof Set ? livePanes : idSet(livePanes);
  for (const id of history ?? []) {
    if (id !== currentPaneId && live.has(id)) return id;
  }
  return null;
}

/** Swap target for "swap with master": `{ pane, target }` or null. */
export function pickMasterTarget(panesList, focusedPaneId, tabId, history = []) {
  if (!focusedPaneId) return null;
  const tab = tabId ?? panesList.find((p) => p.pane === focusedPaneId)?.tab;
  const tabPanes = panesList.filter((p) => p.tab === tab);
  if (tabPanes.length < 2) return null;
  const master = tabPanes[0].pane;
  if (focusedPaneId !== master) return { pane: focusedPaneId, target: master };
  const inTab = new Set(tabPanes.map((p) => p.pane));
  const target = history.find((id) => id !== master && inTab.has(id)) ?? tabPanes[1].pane;
  return { pane: focusedPaneId, target };
}

/** Pane ids present in `afterPanes` but not in `beforePanes`, in `afterPanes` order. */
export function diffNewPanes(beforePanes, afterPanes) {
  const before = idSet(beforePanes);
  const out = [];
  for (const p of afterPanes ?? []) {
    const id = paneIdOf(p);
    if (id && !before.has(id)) out.push(id);
  }
  return out;
}

export const PRESETS = {
  "master-stack": {
    tabName: "master-stack",
    splits: [{ from: 0, direction: "right", as: 1 }, { from: 1, direction: "down", as: 2 }],
    focusSlot: 0,
  },
  grid: {
    tabName: "grid",
    splits: [
      { from: 0, direction: "right", as: 1 },
      { from: 0, direction: "down", as: 2 },
      { from: 1, direction: "down", as: 3 },
    ],
    focusSlot: 0,
  },
  "three-columns": {
    tabName: "three-columns",
    splits: [{ from: 0, direction: "right", as: 1 }, { from: 1, direction: "right", as: 2 }],
    focusSlot: 0,
  },
};

/** Build `{ name, tabArgs, splits, focusSlot }` for a preset, or null if unknown. */
export function buildPresetPlan(name, opts = {}) {
  const preset = Object.prototype.hasOwnProperty.call(PRESETS, name) ? PRESETS[name] : null;
  if (!preset) return null;
  const argvs = opts.argvs ?? [];
  const tabArgs = { name: opts.name ?? preset.tabName };
  if (argvs[0]) tabArgs.argv = argvs[0];
  const splits = preset.splits.map((s) => (argvs[s.as] ? { ...s, argv: argvs[s.as] } : { ...s }));
  return { name, tabArgs, splits, focusSlot: preset.focusSlot };
}

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Build a preset via injected `api = { run, panes, sleep? }`. Each step diffs `panes()`
 * synchronously first; if empty, retries after short sleeps before aborting.
 * opts: { name, argvs, retries = 5, retryMs = 50 }
 */
export async function runPreset(name, api, opts = {}) {
  const plan = buildPresetPlan(name, opts);
  if (!plan) return { ok: false, slots: [], reason: `unknown preset: ${name}` };
  const { retries = 5, retryMs = 50 } = opts;
  const sleep = api.sleep ?? defaultSleep;

  const waitForNew = async (before) => {
    let added = diffNewPanes(before, api.panes());
    for (let i = 0; added.length === 0 && i < retries; i++) {
      await sleep(retryMs);
      added = diffNewPanes(before, api.panes());
    }
    return added;
  };

  let before = api.panes();
  api.run("tab.new", plan.tabArgs);
  const created = await waitForNew(before);
  if (created.length === 0) return { ok: false, slots: [], reason: "tab.new produced no pane" };

  const slots = [created[0]];
  for (const step of plan.splits) {
    const from = slots[step.from];
    if (!from) return { ok: false, slots, reason: `missing slot ${step.from}` };
    before = api.panes();
    api.run("pane.split", { direction: step.direction, pane: from, ...(step.argv ? { argv: step.argv } : {}) });
    const added = await waitForNew(before);
    if (added.length === 0) return { ok: false, slots, reason: "pane.split produced no pane" };
    slots[step.as] = added[0];
  }

  if (slots[plan.focusSlot]) api.run("pane.focus", { pane: slots[plan.focusSlot] });
  return { ok: true, slots };
}

/** Address of the live scratchpad terminal (stored address first, then by name), or null. */
export function resolveScratchpadTerminal(liveTerminals, storedAddress, name = SCRATCHPAD_NAME) {
  const live = (liveTerminals ?? []).filter((t) => !(t.state && t.state !== "live"));
  if (storedAddress) {
    const hit = live.find((t) => t.address === storedAddress);
    if (hit) return hit.address;
  }
  return live.find((t) => t.name === name)?.address ?? null;
}

/** Address from `hc run --json` stdout, or null. */
export function parseHcRunAddress(stdout) {
  try {
    const parsed = JSON.parse(stdout);
    return parsed?.address ?? parsed?.id ?? parsed?.terminal ?? null;
  } catch {
    return null;
  }
}

/**
 * Map a key event to an action descriptor `{action, ...args, keepOpen}` or null.
 * ctx: { step, layoutList: string[], nodes: {sidebar, panel, extra} }
 */
export function resolveKey(event, ctx = {}) {
  const { step = DEFAULT_STEP, layoutList = [], nodes = {} } = ctx;
  const k = normalize(event);
  const { key, keyChar, shift, alt } = k;

  if (k.ctrl || k.meta) return null;

  if (key === "escape" || key === "esc" || key === "enter" || key === "return") return dismiss();

  if (alt) {
    if (DIRS[key]) return { action: "pane.go", direction: DIRS[key], keepOpen: true };
    return null;
  }

  // Symbol keys: check both key and key_char (e.g. shifted "|" has key="\\", key_char="|").
  if (key === "[" || key === "-" || key === "minus" || keyChar === "[" || keyChar === "-") {
    return { action: "step", step: nextStep(step, -1), keepOpen: true };
  }
  if (key === "]" || key === "=" || key === "+" || key === "plus" || key === "equal" || keyChar === "]" || keyChar === "=" || keyChar === "+") {
    return { action: "step", step: nextStep(step, 1), keepOpen: true };
  }
  if (key === "|" || key === "bar" || key === "pipe" || keyChar === "|") {
    return { action: "pane.split", direction: "right", keepOpen: false };
  }

  if (ARROWS.has(key)) {
    if (shift) return null;
    return { action: "pane.resize", direction: DIRS[key], px: step, keepOpen: true };
  }

  if (key === "tab" || key === "space" || key === " ") {
    return { action: "layout.switch", keepOpen: true };
  }

  if (key === "`" || keyChar === "`") return { action: "hypr-tiling.scratchpad", keepOpen: false };

  if (key.length !== 1) return null;

  if (shift) {
    if (key === "h" || key === "j" || key === "k" || key === "l") {
      return { action: "pane.swap", direction: DIRS[key], keepOpen: true };
    }
    switch (key) {
      case "s": return { action: "hypr-tiling.scratchpad", keepOpen: false };
      case "m": return { action: "hypr-tiling.preset-master-stack", keepOpen: false };
      case "g": return { action: "hypr-tiling.preset-grid", keepOpen: false };
      case "c": return { action: "hypr-tiling.preset-three-columns", keepOpen: false };
      default: return null;
    }
  }

  switch (key) {
    case "m":
      return { action: "hypr-tiling.master", keepOpen: true };
    case "o":
      return { action: "hypr-tiling.last", keepOpen: false };
    case "h": case "j": case "k": case "l":
      return { action: "pane.resize", direction: DIRS[key], px: step, keepOpen: true };
    case "v":
      return { action: "pane.split", direction: "right", keepOpen: false };
    case "s":
      return { action: "pane.split", direction: "down", keepOpen: false };
    case "f": case "z":
      return { action: "pane.zoom", keepOpen: false };
    case "x": case "q":
      return { action: "pane.close", keepOpen: false };
    case "c": case "t":
      return { action: "tab.new", keepOpen: false };
    case "n":
      return { action: "layout.switch", keepOpen: true };
    case "b":
      return nodes.sidebar ? { action: "layout.toggle", id: "sidebar", keepOpen: true } : null;
    case "p":
      return nodes.panel ? { action: "layout.toggle", id: "panel", keepOpen: true } : null;
    case "w":
      return nodes.extra ? { action: "layout.toggle", id: nodes.extra, keepOpen: true } : null;
    default:
      break;
  }

  if (key >= "1" && key <= "9") {
    const name = layoutList[Number(key) - 1];
    return name ? { action: "layout.switch", name, keepOpen: true } : null;
  }
  return null;
}
