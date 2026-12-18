import test from "node:test";
import assert from "node:assert/strict";
import {
  STEPS, DEFAULT_STEP, nextStep, findToggleNodes, resolveKey,
  HISTORY_LIMIT, recordFocus, pickLastPane, pickMasterTarget, diffNewPanes,
  PRESETS, buildPresetPlan, runPreset, SCRATCHPAD_NAME, resolveScratchpadTerminal, parseHcRunAddress,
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
  for (const key of ["a", "g", "y", "0", "f1"]) assert.equal(resolveKey(k(key), ctx()), null);
  assert.equal(resolveKey(k("h", { ctrl: true }), ctx()), null);
});
