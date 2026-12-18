# Hypr Tiling (herdr-app mod)

Hyprland-style resize/swap/split submap for herdr-app. Standalone: no external deps, no `exec` or network. `hc run` is used only to create the scratchpad shell.

## Files

| File | Purpose |
|---|---|
| `mod/mod.json` | Manifest: `place:"none"`, popup overlay (top, offset 56, 560x500), palette entry `mod.open` |
| `mod/logic.js` | Pure JS: `STEPS`, `DEFAULT_STEP`, `nextStep`, `findToggleNodes`, `resolveKey`, focus history, master/last pickers, presets, scratchpad helpers |
| `mod/main.js` | `HyprTiling` view (gpui-kit / gpui-base / herdr): HUD, headless companion, scratchpad bar |
| `layouts/hypr.json` | Hypr-style layout: 8px pane gaps, accent focus border, 10px corners, headless companion block |
| `keys.json` | Snippet to merge into the herdr keybindings |
| `test/logic.test.mjs` | `node --test test/logic.test.mjs` |

## Install

1. Copy `mod/` into the herdr-app mods directory as `hypr-tiling`.
2. Copy `layouts/hypr.json` to `~/.config/herdr-app/layouts/hypr.json` and switch to `hypr` (`Alt+G` or `layout.switch:hypr`). It gives 8px pane gaps, active accent border, `focus_lone: false`, 0.15 veil, 10px corners, and mounts the headless companion. Needed for `master`, `last`, `scratchpad`, and presets (the companion receives their commands and tracks focus history). In a custom layout, add this block inside `work-bottom`:
   ```json
   {
     "id": "hypr-companion",
     "type": "block",
     "size": { "px": 1 },
     "content": { "mod": "hypr-tiling", "props": { "role": "companion" } }
   }
   ```
3. Merge `keys.json` into your keys config.
4. Open with `Alt+R` or palette: "Hypr Tiling: open submap HUD".

## Keys inside the submap

| Key | Action | Stays open |
|---|---|---|
| `h j k l` / arrows | `pane.resize` by current step px | yes |
| `H J K L` | `pane.swap` | yes |
| `Alt+h j k l` / `Alt+arrows` | `pane.go` | yes |
| `[` `-` / `]` `=` `+` | step down / up through 16, 40, 80, 120 (default 40) | yes |
| `1`..`9` | `layout.switch {name}` (nth layout) | yes |
| `Tab` `Space` `n` | `layout.switch {}` (cycle) | yes |
| `b` / `p` | toggle `sidebar` / `panel` (only if present in layout) | yes |
| `w` | toggle first non-core toggleable column/block in `sheet`/root | yes |
| `v` `\|` / `s` | split right / down | no |
| `f` `z` | `pane.zoom` | no |
| `x` `q` | `pane.close` | no |
| `c` `t` | `tab.new` | no |
| `m` | swap focused pane with master (first pane of tab); on master, swaps with previous MRU pane, else second pane | yes |
| `o` | focus last pane (MRU, crosses tabs) | no |
| `S` / ``` `` ` `` ``` | toggle floating scratchpad terminal | no |
| `M` / `G` / `C` | new tab preset: master-stack / grid 2x2 / three columns | no |
| `Esc` `Enter` `Alt+R` | close HUD | - |

Unbound keys are ignored. Every row in the HUD cheat-sheet, layout pill, and the step indicator is clickable.

## Global bindings (`keys.json`)

| Key | Command |
|---|---|
| `alt-1`..`alt-9` | `space.select:1`..`9` |
| `alt-h/j/k/l`, `alt-left/right` | `pane.go:left/down/up/right` |
| `alt-shift-h/j/k/l` | `pane.swap:left/down/up/right` |
| `alt-[` / `alt-]` | `tab.prev` / `tab.next` |
| `alt-r` | `mod.open:hypr-tiling` (HUD) |
| `alt-f` | `pane.zoom` |
| `alt-q` | `pane.close` |
| `alt-v` / `alt-s` | `pane.split:right` / `pane.split:down` |
| `alt-g` | `layout.switch` (cycle layout) |
| `alt-m` | `hypr-tiling.master` |
| `alt-o` | `hypr-tiling.last` |
| `alt--` | `hypr-tiling.scratchpad` |
| `alt-shift-m` / `alt-shift-g` / `alt-shift-c` | `hypr-tiling.preset-master-stack` / `preset-grid` / `preset-three-columns` |

Inside the mod, alt-r sends hypr-tiling.close. alt-up/alt-down are left to herdr agent.next/prev.

## Notes

- `resolveKey` returns `{action, ...args, keepOpen}` (or `null`); `main.js` forwards non-`dismiss`/`step` actions to `run(action, args)`.
- Headless companion (`role: "companion"`): singleton 1px block in `work-bottom`; records pane focus history and executes `master`/`last`/`scratchpad`/`preset-*` commands so they run once, not per pane.
- Scratchpad: shell created with `hc run --bg --no-parent --name hypr-scratchpad`, shown in a floating window; overlay/terminal state persists in `shared("hypr-tiling.scratchpad")`, so toggling reuses the live shell.
- Presets (`master-stack`, `grid`, `three-columns`) open a new tab and split it. `panes()` is diffed right after each command; if empty, retried a few short times before aborting. `three-columns` is 50/25/25 (no pane width available for equal thirds).
- `findToggleNodes(layout())` reads the layout JSON tree: nodes with `toggleable: true`; `extra` excludes core ids (`root`, `sidebar`, `work`, `tabs`, `work-body`, `sheet`, `main`, `panel`, `panel-body`, `sheet-left-margin`, `sheet-right-margin`, `work-bottom`).
