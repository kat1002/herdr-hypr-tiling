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
    case "r":
      return { action: "hypr-tiling.flip", keepOpen: true };
    case "e":
      return { action: "hypr-tiling.mode", keepOpen: true };
    case "a":
      return { action: "hypr-tiling.auto", keepOpen: true };
    case "i":
      return { action: "hypr-tiling.split", keepOpen: false };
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

// ---------------------------------------------------------------------------
// Auto-tiling engine (pure)
// ---------------------------------------------------------------------------

export const TILE_MODES = ["dwindle", "master", "columns", "rows", "grid"];
/** Cell height / width: "cols >= rows * CELL_RATIO" means a wide region. */
export const CELL_RATIO = 2.0;
export const GUARD_TTL_MS = 20000;
export const GUARD_GRACE_MS = 1500;
export const TILES_KEY = "hypr-tiling.tiles";
export const GUARD_KEY = "hypr-tiling.guard";
/** `pane.resize` px per cell at font_size 12, zoom 1 (probe-measured). */
export const PX_PER_COL = 7;
export const PX_PER_ROW = 16;

const DEFAULT_TILE = Object.freeze({ mode: "dwindle", flipped: false, auto: false });

/** Coerce arbitrary input to `{ mode, flipped, auto }`. */
export function normalizeTile(raw) {
  return {
    mode: TILE_MODES.includes(raw?.mode) ? raw.mode : DEFAULT_TILE.mode,
    flipped: Boolean(raw?.flipped),
    auto: Boolean(raw?.auto),
  };
}

/** Next/previous mode, wrapping through TILE_MODES. Unknown mode counts as index 0. */
export function cycleMode(mode, delta = 1) {
  const n = TILE_MODES.length;
  const idx = Math.max(0, TILE_MODES.indexOf(mode));
  return TILE_MODES[(((idx + delta) % n) + n) % n];
}

export function flipDir(dir) {
  return dir === "right" ? "down" : "right";
}

/** HUD label showing the effective result of mode + flip (+ auto). */
export function describeTile(tile) {
  const t = normalizeTile(tile);
  let label;
  switch (t.mode) {
    case "columns": label = t.flipped ? "rows" : "columns"; break;
    case "rows": label = t.flipped ? "columns" : "rows"; break;
    case "master": label = t.flipped ? "master-top" : "master-left"; break;
    case "dwindle": label = t.flipped ? "dwindle-down" : "dwindle-right"; break;
    default: label = t.flipped ? "grid-T" : "grid"; break;
  }
  return t.auto ? `${label}+auto` : label;
}

/** "right" when cols >= rows * ratio, else "down". Invalid input -> "right". */
export function aspectDirection(cols, rows, ratio = CELL_RATIO) {
  if (!Number.isFinite(cols) || !Number.isFinite(rows) || cols <= 0 || rows <= 0) return "right";
  return cols >= rows * ratio ? "right" : "down";
}

const posInt = (v) => (Number.isInteger(v) && v > 0 ? v : null);

function geomFrom(obj) {
  if (!obj || typeof obj !== "object") return null;
  const src = obj.size && typeof obj.size === "object" ? obj.size : obj;
  const cols = posInt(src.cols);
  const rows = posInt(src.rows);
  return cols && rows ? { cols, rows } : null;
}

/** `{cols, rows}` from `hc get` stdout (JSON, `size:{}` JSON, or `cols: N` text), else null. */
export function parseHcGeometry(stdout) {
  if (typeof stdout !== "string") return null;
  const text = stdout.trim();
  if (!text) return null;
  try {
    return geomFrom(JSON.parse(text));
  } catch {
    // fall through to text form
  }
  const c = /\bcols\b["']?\s*[:=]\s*(\d+)/i.exec(text);
  const r = /\brows\b["']?\s*[:=]\s*(\d+)/i.exec(text);
  if (!c || !r) return null;
  const cols = posInt(Number(c[1]));
  const rows = posInt(Number(r[1]));
  return cols && rows ? { cols, rows } : null;
}

/** `[{pane, terminal}]` for terminal panes of `tabId`, in panes() order. */
export function tabTerminals(panesList, tabId) {
  const out = [];
  for (const p of panesList ?? []) {
    if (p.tab === tabId && p.terminal != null) out.push({ pane: p.pane, terminal: p.terminal });
  }
  return out;
}

export function paneOfTerminal(panesList, terminal) {
  for (const p of panesList ?? []) {
    if (p.terminal != null && p.terminal === terminal) return p.pane;
  }
  return null;
}

/** Split `items` in half repeatedly along `dir`; each step's focusTarget is already placed. */
function bisect(items, dir) {
  if (items.length < 2) return [];
  const mid = Math.ceil(items.length / 2);
  return [
    { terminal: items[mid], focusTarget: items[0], place: dir },
    ...bisect(items.slice(0, mid), dir),
    ...bisect(items.slice(mid), dir),
  ];
}

/**
 * Ordered plan `[{terminal, focusTarget, place}]` placing every terminal except `anchor`.
 * opts: { flipped, cols, rows, ratio } (cols/rows = anchor region size after parking the rest).
 */
export function buildRelayoutPlan(mode, terminals, anchor, opts = {}) {
  const { flipped = false, cols, rows, ratio = CELL_RATIO } = opts;
  const list = Array.isArray(terminals) ? terminals : [];
  if (list.length < 2) return [];
  const head = list.includes(anchor) ? anchor : list[0];
  const order = [head, ...list.filter((t) => t !== head)];
  const n = order.length;
  const known = posInt(cols) && posInt(rows);

  if (n === 2) {
    let place;
    if (mode === "dwindle" && known) {
      place = aspectDirection(cols, rows, ratio);
      if (flipped) place = flipDir(place);
    } else {
      place = flipped ? "down" : "right";
    }
    return [{ terminal: order[1], focusTarget: order[0], place }];
  }

  switch (mode) {
    case "columns":
      return bisect(order, flipped ? "down" : "right");
    case "rows":
      return bisect(order, flipped ? "right" : "down");
    case "master": {
      const main = flipped ? "down" : "right";
      return [{ terminal: order[1], focusTarget: order[0], place: main }, ...bisect(order.slice(1), flipDir(main))];
    }
    case "grid": {
      const c = Math.ceil(Math.sqrt(n));
      const chunks = [];
      for (let i = 0; i < n; i += c) chunks.push(order.slice(i, i + c));
      return [
        ...bisect(chunks.map((g) => g[0]), flipped ? "right" : "down"),
        ...chunks.flatMap((g) => bisect(g, flipped ? "down" : "right")),
      ];
    }
    default: {
      // dwindle
      const steps = [];
      let region = known ? { cols, rows } : null;
      for (let i = 1; i < n; i++) {
        let place = region ? aspectDirection(region.cols, region.rows, ratio) : i % 2 === 1 ? "right" : "down";
        if (flipped && i === 1) place = flipDir(place);
        steps.push({ terminal: order[i], focusTarget: order[i - 1], place });
        if (region) {
          region = place === "right"
            ? { cols: Math.floor(region.cols / 2), rows: region.rows }
            : { cols: region.cols, rows: Math.floor(region.rows / 2) };
        }
      }
      return steps;
    }
  }
}

/**
 * Plan for adding `newTerminal` to a tab already holding `existingTerminals`.
 * opts: { cols, rows, lastFocused } (cols/rows = size of the pane being split).
 * Returns `{kind:"step", step}`, `{kind:"relayout"}`, or null when nothing exists to split.
 */
export function planAppend(tile, existingTerminals, newTerminal, opts = {}) {
  const t = normalizeTile(tile);
  const existing = existingTerminals ?? [];
  if (existing.length === 0) return null;
  const last = existing[existing.length - 1];
  if (t.mode === "dwindle") {
    const focusTarget = existing.includes(opts.lastFocused) ? opts.lastFocused : last;
    return { kind: "step", step: { terminal: newTerminal, focusTarget, place: aspectDirection(opts.cols, opts.rows) } };
  }
  if (t.mode === "master") {
    const main = t.flipped ? "down" : "right";
    return existing.length === 1
      ? { kind: "step", step: { terminal: newTerminal, focusTarget: existing[0], place: main } }
      : { kind: "step", step: { terminal: newTerminal, focusTarget: last, place: flipDir(main) } };
  }
  return { kind: "relayout" };
}

/**
 * `pane.resize` steps equalizing sibling groups along one axis.
 * `groups` = `[{pane, cells}]` in visual order; `pane`'s right (`direction` "right") or bottom
 * ("down") edge is the boundary with the next group. Earlier edges are fixed first, so each step
 * moves exactly one shared edge. Signed `px` (negative shrinks). Invalid input -> [].
 */
export function planEqualize(groups, pxPerCell, direction = "right") {
  if (!Array.isArray(groups) || groups.length < 2) return [];
  if (!Number.isFinite(pxPerCell) || pxPerCell <= 0) return [];
  if (!groups.every((g) => g && Number.isFinite(g.cells) && g.cells > 0)) return [];
  const cells = groups.map((g) => g.cells);
  const total = cells.reduce((a, b) => a + b, 0);
  const n = cells.length;
  const steps = [];
  let edge = 0;
  for (let i = 0; i < n - 1; i++) {
    edge += cells[i];
    const delta = Math.round((total * (i + 1)) / n) - edge;
    if (delta === 0) continue;
    const px = Math.round(delta * pxPerCell);
    if (px === 0) continue;
    steps.push({ direction, pane: groups[i].pane, px });
    cells[i] += delta;
    cells[i + 1] -= delta;
    edge += delta;
  }
  return steps;
}

/**
 * Orientation of two terminals from their `hc get` sizes: "right" (side by side),
 * "down" (stacked) or null. Equal rows -> side by side, equal cols -> stacked (+-1 cell).
 * Both equal (even split): optional `full` {cols, rows} (the region they share) decides,
 * else a wide pane (cols >= rows*CELL_RATIO) means it was stacked.
 */
export function detectPairOrientation(geomA, geomB, full) {
  const a = geomFrom(geomA);
  const b = geomFrom(geomB);
  if (!a || !b) return null;
  const sameRows = Math.abs(a.rows - b.rows) <= 1;
  const sameCols = Math.abs(a.cols - b.cols) <= 1;
  if (sameRows && !sameCols) return "right";
  if (sameCols && !sameRows) return "down";
  if (!sameRows) return null;
  const f = geomFrom(full);
  if (f) {
    if (Math.abs(a.rows - f.rows) <= 1) return "right";
    if (Math.abs(a.cols - f.cols) <= 1) return "down";
  }
  return aspectDirection(a.cols, a.rows) === "right" ? "down" : "right";
}

// Tile store (immutable; `tiles` = { [tabId]: tile })

export function getTile(tiles, tabId) {
  return normalizeTile(tiles?.[tabId]);
}

export function setTile(tiles, tabId, patch) {
  return { ...(tiles ?? {}), [tabId]: normalizeTile({ ...getTile(tiles, tabId), ...patch }) };
}

export function pruneTiles(tiles, liveTabIds) {
  const live = new Set(liveTabIds ?? []);
  const out = {};
  for (const [tab, tile] of Object.entries(tiles ?? {})) {
    if (live.has(tab)) out[tab] = tile;
  }
  return out;
}

// Guard: single global op slot with expiry; `now` is always passed in.

export function guardActive(guard, now) {
  return !!guard && guard.until > now;
}

/** New guard for `opId`, or null while a different op is still active. */
export function tryBeginOp(guard, opId, terminals, now, ttl = GUARD_TTL_MS) {
  if (guard && guard.active && guard.until > now && guard.opId !== opId) return null;
  return { opId, terminals: [...(terminals ?? [])], until: now + ttl, active: true };
}

/** Release `opId` but keep `terminals` owned for `grace` ms. Other ops' guards are untouched. */
export function endOp(guard, opId, now, grace = GUARD_GRACE_MS) {
  if (!guard || guard.opId !== opId) return guard;
  return { ...guard, active: false, until: now + grace };
}

export function ownsTerminal(guard, terminal, now) {
  return guardActive(guard, now) && (guard.terminals ?? []).includes(terminal);
}

/**
 * Terminals that appeared since the last poll. `known` = { [tabId]: string[] }.
 * First sight of a tab seeds it (never fresh). While the guard is active nothing is fresh and
 * `nextKnown` is the union of known and current, so re-kept terminals are never reported later.
 */
export function detectNewTerminals(known, panesList, guard, now) {
  const prev = known ?? {};
  const current = {};
  for (const p of panesList ?? []) {
    if (p.terminal == null) continue;
    (current[p.tab] ??= []).push(p.terminal);
  }
  if (guardActive(guard, now)) {
    const nextKnown = { ...prev };
    for (const [tab, terms] of Object.entries(current)) {
      nextKnown[tab] = prev[tab] ? [...new Set([...prev[tab], ...terms])] : terms;
    }
    return { fresh: [], nextKnown };
  }
  const fresh = [];
  for (const [tab, terms] of Object.entries(current)) {
    if (!prev[tab]) continue;
    const seen = new Set(prev[tab]);
    for (const terminal of terms) {
      if (!seen.has(terminal)) fresh.push({ tab, terminal });
    }
  }
  return { fresh, nextKnown: current };
}

/** Id of the N-th (1-based) space, or null. */
export function resolveSpaceId(spacesList, n) {
  if (!Number.isInteger(n) || n < 1) return null;
  return spacesList?.[n - 1]?.id ?? null;
}

/** First terminal pane of `tabId` (any pane if none is a terminal), or null. */
export function firstPaneInTab(panesList, tabId) {
  const inTab = (panesList ?? []).filter((p) => p.tab === tabId);
  return (inTab.find((p) => p.terminal != null) ?? inTab[0])?.pane ?? null;
}

// ---------------------------------------------------------------------------
// Async executors (injected api; never throw)
// ---------------------------------------------------------------------------

/** Poll `pred` (checked synchronously first) until true or `retries` sleeps elapse. */
export async function waitFor(pred, api, { retries = 60, retryMs = 50 } = {}) {
  if (pred()) return true;
  const sleep = api.sleep ?? defaultSleep;
  for (let i = 0; i < retries; i++) {
    await sleep(retryMs);
    if (pred()) return true;
  }
  return false;
}

/** `{cols, rows}` of a terminal from `hc get` (plain JSON), or null on any failure. */
export async function getGeometry(api, terminal) {
  try {
    const res = await api.hc(["get", terminal]);
    return parseHcGeometry(res?.stdout);
  } catch {
    return null;
  }
}

const callRun = async (api, name, args) => {
  try {
    await api.run(name, args);
    return true;
  } catch {
    return false;
  }
};

const hasPane = (api, terminal) => paneOfTerminal(api.panes(), terminal) != null;

/** Take the global op slot; returns the opId or null while another op is active. */
function beginOp(api, terminals) {
  const opId = `op-${api.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const guard = tryBeginOp(api.guard.get(), opId, terminals, api.now());
  if (!guard) return null;
  api.guard.set(guard);
  return opId;
}

function finishOp(api, opId) {
  try {
    api.guard.set(endOp(api.guard.get(), opId, api.now()));
  } catch {
    // guard expires by TTL
  }
}

/** Focus `focusTarget`'s pane then keep `terminal` beside it. Returns an error string or null. */
async function placeStep(api, step, w) {
  const fp = paneOfTerminal(api.panes(), step.focusTarget);
  if (!fp) return `no pane for ${step.focusTarget}`;
  if (!(await callRun(api, "pane.focus", { pane: fp }))) return "pane.focus failed";
  if (!(await waitFor(() => api.focused()?.pane === fp, api, w))) return "focus not confirmed";
  if (!(await callRun(api, "terminal.keep", { terminal: step.terminal, place: step.place }))) return "terminal.keep failed";
  if (!(await waitFor(() => hasPane(api, step.terminal), api, w))) return `keep timed out for ${step.terminal}`;
  return null;
}

/** Re-keep every terminal in `terminals` that has no pane. Returns the terminals still missing. */
async function recoverTerminals(api, terminals, w) {
  const missing = terminals.filter((t) => !hasPane(api, t));
  for (const t of missing) {
    const base = terminals.find((x) => hasPane(api, x));
    const bp = base ? paneOfTerminal(api.panes(), base) : null;
    if (!bp) break;
    if (!(await callRun(api, "pane.focus", { pane: bp }))) continue;
    await waitFor(() => api.focused()?.pane === bp, api, w);
    if (!(await callRun(api, "terminal.keep", { terminal: t, place: "right" }))) continue;
    await waitFor(() => hasPane(api, t), api, w);
  }
  return terminals.filter((t) => !hasPane(api, t));
}

async function restoreFocus(api, orig) {
  if (!orig) return;
  const panesNow = api.panes();
  const target = orig.terminal != null
    ? paneOfTerminal(panesNow, orig.terminal)
    : panesNow.some((p) => p.pane === orig.pane) ? orig.pane : null;
  if (!target || api.focused()?.pane === target) return;
  await callRun(api, "pane.focus", { pane: target });
}

/** Split tree from a relayout plan; same-direction nested splits are flattened into n-ary nodes. */
function layoutTree(anchor, steps) {
  const leaves = new Map();
  let top = { terminal: anchor, parent: null };
  leaves.set(anchor, top);
  for (const s of steps) {
    const target = leaves.get(s.focusTarget);
    if (!target) return null;
    const fresh = { terminal: s.terminal };
    const container = { dir: s.place, children: [target, fresh], parent: target.parent };
    if (target.parent) {
      const sibs = target.parent.children;
      sibs[sibs.indexOf(target)] = container;
    } else {
      top = container;
    }
    target.parent = container;
    fresh.parent = container;
    leaves.set(s.terminal, fresh);
  }
  const flatten = (node) => {
    if (node.terminal != null) return;
    node.children.forEach(flatten);
    node.children = node.children.flatMap((c) => (c.terminal == null && c.dir === node.dir ? c.children : [c]));
  };
  flatten(top);
  return top;
}

function extent(node, axis, geom) {
  if (node.terminal != null) return geom.get(node.terminal)?.[axis] ?? null;
  const along = (node.dir === "right") === (axis === "cols");
  if (!along) return extent(node.children[0], axis, geom);
  let sum = 0;
  for (const c of node.children) {
    const e = extent(c, axis, geom);
    if (e == null) return null;
    sum += e;
  }
  return sum;
}

/** Leaf whose `dir` edge is the node's outer `dir` edge. */
function edgeLeaf(node, dir) {
  if (node.terminal != null) return node;
  return edgeLeaf(node.dir === dir ? node.children[node.children.length - 1] : node.children[0], dir);
}

/** `pane.resize` steps (pane field holds a terminal) equalizing every n-ary split node. */
function equalizeSteps(node, geom) {
  if (node.terminal != null) return [];
  const axis = node.dir === "right" ? "cols" : "rows";
  const groups = node.children.map((c) => ({ pane: edgeLeaf(c, node.dir).terminal, cells: extent(c, axis, geom) }));
  const own = planEqualize(groups, node.dir === "right" ? PX_PER_COL : PX_PER_ROW, node.dir);
  return [...own, ...node.children.flatMap((c) => equalizeSteps(c, geom))];
}

/** One best-effort equalize pass. Returns an error string or null; never throws. */
async function equalizePass(api, anchor, steps, terminals, w) {
  try {
    const tree = layoutTree(anchor, steps);
    if (!tree) return "no layout tree";
    await (api.sleep ?? defaultSleep)(w.retryMs * 2);
    const geom = new Map();
    for (const t of terminals) {
      const g = await getGeometry(api, t);
      if (!g) return `no geometry for ${t}`;
      geom.set(t, g);
    }
    for (const s of equalizeSteps(tree, geom)) {
      const pane = paneOfTerminal(api.panes(), s.pane);
      if (!pane) return `no pane for ${s.pane}`;
      if (!(await callRun(api, "pane.resize", { direction: s.direction, pane, px: s.px }))) return "pane.resize failed";
      await (api.sleep ?? defaultSleep)(w.retryMs);
    }
    return null;
  } catch (err) {
    return String(err?.message ?? err);
  }
}

/**
 * Rebuild a tab's terminal layout: park all but the anchor, re-keep by plan, equalize, restore focus.
 * opts: { tab, mode, flipped, anchor, last, retries, retryMs }; `last` is ordered after the others.
 */
export async function runRelayout(api, opts = {}) {
  const { tab, mode = "dwindle", flipped = false, anchor, last, retries = 60, retryMs = 50 } = opts;
  const w = { retries, retryMs };
  try {
    const initial = tabTerminals(api.panes(), tab).map((t) => t.terminal);
    if (initial.length < 2) return { ok: true, status: "nothing to tile" };
    const opId = beginOp(api, initial);
    if (!opId) return { ok: false, reason: "busy", status: "busy" };
    try {
      const head = initial.includes(anchor) ? anchor : initial[0];
      let rest = initial.filter((t) => t !== head);
      if (last && rest.includes(last)) rest = [...rest.filter((t) => t !== last), last];
      const all = [head, ...rest];
      const orig = api.focused();
      const fail = async (reason) => {
        await recoverTerminals(api, all, w);
        await restoreFocus(api, orig);
        return { ok: false, reason, status: `relayout failed: ${reason}` };
      };

      for (const p of api.panes().filter((x) => x.tab === tab && x.zoomed)) {
        if (!(await callRun(api, "pane.zoom", { pane: p.pane }))) return fail("pane.zoom failed");
        const zoomedOff = await waitFor(() => !api.panes().find((x) => x.pane === p.pane)?.zoomed, api, w);
        if (!zoomedOff) return fail("unzoom timed out");
      }

      for (const t of rest) {
        if (!(await callRun(api, "terminal.park", { terminal: t }))) return fail("terminal.park failed");
      }
      for (const t of rest) {
        if (!(await waitFor(() => !hasPane(api, t), api, w))) return fail(`park timed out for ${t}`);
      }

      const geom = mode === "dwindle" ? await getGeometry(api, head) : null;
      const plan = buildRelayoutPlan(mode, all, head, { flipped, cols: geom?.cols, rows: geom?.rows });
      for (const step of plan) {
        const err = await placeStep(api, step, w);
        if (err) return fail(err);
      }

      const eqErr = await equalizePass(api, head, plan, all, w);
      await restoreFocus(api, orig);
      const label = describeTile({ mode, flipped });
      return { ok: true, status: `${label}: ${all.length} terminals${eqErr ? ` (equalize skipped: ${eqErr})` : ""}` };
    } finally {
      finishOp(api, opId);
    }
  } catch (err) {
    const reason = String(err?.message ?? err);
    return { ok: false, reason, status: `relayout failed: ${reason}` };
  }
}

/**
 * Flip the tab layout. Exactly 2 terminals: detect the real orientation from `hc get` and invert
 * it; otherwise toggle the tracked flag. Returns `{ok, status, flipped}` (new tracked state).
 */
export async function runFlip(api, { tab, tile } = {}) {
  const t = normalizeTile(tile);
  let flipped = !t.flipped;
  try {
    const terms = tabTerminals(api.panes(), tab);
    if (terms.length === 2) {
      const ga = await getGeometry(api, terms[0].terminal);
      const gb = await getGeometry(api, terms[1].terminal);
      const cur = detectPairOrientation(ga, gb);
      if (cur) {
        const want = flipDir(cur);
        const region = cur === "right" ? { cols: ga.cols + gb.cols, rows: ga.rows } : { cols: ga.cols, rows: ga.rows + gb.rows };
        const natural = t.mode === "dwindle" ? aspectDirection(region.cols, region.rows) : "right";
        flipped = natural !== want;
      }
    }
  } catch {
    // fall back to the tracked toggle
  }
  const res = await runRelayout(api, { tab, mode: t.mode, flipped });
  return { ...res, flipped: res.ok ? flipped : t.flipped };
}

/** Toggle auto-retile. Turning ON relayouts to the current mode; OFF only clears the flag. */
export async function runToggleAuto(api, { tab, tile } = {}) {
  const t = normalizeTile(tile);
  if (t.auto) return { ok: true, status: "auto off", auto: false };
  const res = await runRelayout(api, { tab, mode: t.mode, flipped: t.flipped });
  return { ...res, auto: true, status: `auto on (${res.status})` };
}

/** Split the focused pane along its longer visual axis. */
export async function runSmartSplit(api) {
  try {
    const f = api.focused();
    if (!f?.pane || f.terminal == null) return { ok: false, reason: "no focused terminal pane", status: "no focused terminal pane" };
    const g = await getGeometry(api, f.terminal);
    const direction = g ? aspectDirection(g.cols, g.rows) : "right";
    if (!(await callRun(api, "pane.split", { direction, pane: f.pane }))) {
      return { ok: false, reason: "pane.split failed", status: "split failed" };
    }
    return { ok: true, status: `split ${direction}` };
  } catch (err) {
    const reason = String(err?.message ?? err);
    return { ok: false, reason, status: `split failed: ${reason}` };
  }
}

/** Move the focused terminal to the N-th space (1-based). Refuses missing space / last pane / same space. */
export async function runMoveToSpace(api, n, opts = {}) {
  const w = { retries: opts.retries ?? 60, retryMs: opts.retryMs ?? 50 };
  const refuse = (reason) => ({ ok: false, reason, status: reason });
  try {
    const f = api.focused();
    if (!f?.pane || f.terminal == null) return refuse("no focused terminal pane");
    if (api.panes().filter((p) => p.tab === f.tab).length < 2) return refuse("last pane in tab");
    const id = resolveSpaceId(api.spaces(), n);
    if (!id) return refuse(`no space ${n}`);
    if (id === f.space) return refuse("already there");
    const opId = beginOp(api, [f.terminal]);
    if (!opId) return refuse("busy");
    try {
      const recover = async (reason) => {
        if (!hasPane(api, f.terminal)) {
          if (api.focused()?.space !== f.space) {
            await callRun(api, "space.select", { id: f.space });
            await waitFor(() => api.focused()?.space === f.space, api, w);
          }
          const back = firstPaneInTab(api.panes(), f.tab);
          if (back && (await callRun(api, "pane.focus", { pane: back }))) {
            await waitFor(() => api.focused()?.pane === back, api, w);
            if (await callRun(api, "terminal.keep", { terminal: f.terminal, place: "right" })) {
              await waitFor(() => hasPane(api, f.terminal), api, w);
            }
          }
        }
        const restored = hasPane(api, f.terminal);
        const msg = `move failed: ${reason}${restored ? " (restored)" : " (restore failed)"}`;
        return { ok: false, reason, status: msg };
      };

      if (!(await callRun(api, "terminal.park", { terminal: f.terminal }))) return recover("terminal.park failed");
      if (!(await waitFor(() => !hasPane(api, f.terminal), api, w))) return recover("park timed out");
      if (!(await callRun(api, "space.select", { id }))) return recover("space.select failed");
      if (!(await waitFor(() => api.focused()?.space === id, api, w))) return recover("space.select timed out");
      const targetTab = api.focused()?.tab;
      const target = targetTab != null ? firstPaneInTab(api.panes(), targetTab) : null;
      if (!target) return recover("target space has no pane");
      if (!(await callRun(api, "pane.focus", { pane: target }))) return recover("pane.focus failed");
      if (!(await waitFor(() => api.focused()?.pane === target, api, w))) return recover("focus not confirmed");
      if (!(await callRun(api, "terminal.keep", { terminal: f.terminal, place: "right" }))) return recover("terminal.keep failed");
      if (!(await waitFor(() => hasPane(api, f.terminal), api, w))) return recover("keep timed out");
      return { ok: true, status: `moved to space ${n}` };
    } finally {
      finishOp(api, opId);
    }
  } catch (err) {
    const reason = String(err?.message ?? err);
    return { ok: false, reason, status: `move failed: ${reason}` };
  }
}

/**
 * Place a freshly created terminal per the tab's tile state (auto-retile).
 * opts: { tab, newTerminal, tile, lastFocused (terminal), retries, retryMs }.
 */
export async function runAutoPlace(api, opts = {}) {
  const { tab, newTerminal, lastFocused, retries = 60, retryMs = 50 } = opts;
  const w = { retries, retryMs };
  const tile = normalizeTile(opts.tile);
  if (!tile.auto) return { ok: true, skipped: true, status: "auto off" };
  try {
    const terms = tabTerminals(api.panes(), tab).map((t) => t.terminal);
    if (!terms.includes(newTerminal)) return { ok: true, skipped: true, status: "new terminal gone" };
    const existing = terms.filter((t) => t !== newTerminal);
    const first = planAppend(tile, existing, newTerminal, { lastFocused });
    if (!first) return { ok: true, skipped: true, status: "nothing to tile" };
    if (first.kind === "relayout") {
      return await runRelayout(api, { tab, mode: tile.mode, flipped: tile.flipped, last: newTerminal, retries, retryMs });
    }
    const opId = beginOp(api, terms);
    if (!opId) return { ok: false, reason: "busy", status: "busy" };
    try {
      const fail = async (reason) => {
        await recoverTerminals(api, [...existing, newTerminal], w);
        return { ok: false, reason, status: `auto-place failed: ${reason}` };
      };
      if (!(await callRun(api, "terminal.park", { terminal: newTerminal }))) return fail("terminal.park failed");
      if (!(await waitFor(() => !hasPane(api, newTerminal), api, w))) return fail(`park timed out for ${newTerminal}`);
      let step = first.step;
      if (tile.mode === "dwindle") {
        const g = await getGeometry(api, step.focusTarget);
        step = planAppend(tile, existing, newTerminal, { lastFocused, cols: g?.cols, rows: g?.rows }).step;
      }
      const err = await placeStep(api, step, w);
      if (err) return fail(err);
      const np = paneOfTerminal(api.panes(), newTerminal);
      if (np && api.focused()?.pane !== np) await callRun(api, "pane.focus", { pane: np });
      return { ok: true, status: `placed ${newTerminal}` };
    } finally {
      finishOp(api, opId);
    }
  } catch (err) {
    const reason = String(err?.message ?? err);
    return { ok: false, reason, status: `auto-place failed: ${reason}` };
  }
}
