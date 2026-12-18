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
| `r` | flip tiling orientation of the tab | yes |
| `e` | cycle tiling mode of the tab | yes |
| `a` | toggle auto-retile for the tab | yes |
| `i` | smart split (direction by cell aspect) | no |
| `Esc` `Enter` `Alt+R` | close HUD | - |

Unbound keys are ignored. Every row in the HUD cheat-sheet, layout pill, and the step indicator is clickable.

## Global bindings (`keys.json`)

| Key | Command |
|---|---|
| `alt-1`..`alt-9` | `space.select:1`..`9` |
| `alt-h/j/k/l` | `pane.go:left/down/up/right` |
| `alt-shift-h/j/k/l` | `pane.swap:left/down/up/right` |
| `alt-[` / `alt-]` | `tab.prev` / `tab.next` |
| `alt-r` | `mod.open:hypr-tiling` (HUD) |
| `alt-z` | `pane.zoom` |
| `alt-shift-q` | `pane.close` |
| `alt-v` / `alt-s` | `pane.split:right` / `pane.split:down` |
| `alt-g` | `layout.switch` (cycle layout) |
| `alt-shift-m` | `hypr-tiling.master` |
| `alt-shift-o` | `hypr-tiling.last` |
| `alt--` | `hypr-tiling.scratchpad` |
| `alt-shift-t` | `hypr-tiling.flip` |
| `alt-shift-e` | `hypr-tiling.mode` (cycle mode) |
| `alt-shift-enter` | `hypr-tiling.split` (smart split) |
| `alt-shift-1`..`alt-shift-9` | `hypr-tiling.move-1`..`move-9` (move focused terminal to space N) |

Auto-retile (`a`) and new-tab presets (`M` / `G` / `C`) are HUD-only (`Alt+R` then `a` / `M` / `G` / `C`).

`~/.config/herdr-app/keys.json` is not modified by the repo: merge the new entries from the repo `keys.json` yourself. If `alt-shift-1` does not fire on your keyboard layout (shifted digits arrive as symbols), bind the symbol instead, e.g. `"alt-!": "hypr-tiling.move-1"`, `"alt-@": "hypr-tiling.move-2"`, and so on.

Inside the mod, alt-r sends hypr-tiling.close. alt-up/alt-down are left to herdr agent.next/prev.

## Tiling modes

Per-tab mode, cycled with `Alt+Shift+E` / `e`. All tiling commands need the `hypr` layout companion block (see Install).

| Mode | Result |
|---|---|
| `dwindle` | each new split follows the cell aspect of the pane being split: `cols >= rows*2` splits right, else down (cells are about twice as tall as wide). Without known geometry it alternates right/down |
| `master` | first terminal as master on the left, the rest stacked on the right (flipped: master on top, rest in a row below) |
| `columns` | all terminals side by side (flipped: becomes `rows`) |
| `rows` | all terminals stacked (flipped: becomes `columns`) |
| `grid` | row-major grid, `ceil(sqrt(n))` per row (flipped: transposed) |

- `Alt+Shift+T` / `r` flips. With 2 terminals it behaves like Hyprland togglesplit and detects the real orientation from `hc get` sizes (equal rows and cols smaller than the full region = side by side, becomes stacked; equal cols = stacked, becomes side by side), inverts it, and stores the result as the tab's tracked state. With more than 2 terminals it flips the tracked state, which transposes the layout (`right`/`down` swapped). The HUD shows the effective label (`columns`/`rows`, `master-left`/`master-top`, `dwindle-right`/`dwindle-down`, `grid`/`grid-T`).
- Mode, flip, and auto state are per tab, kept in shared state (`hypr-tiling.tiles`). They are lost on app restart.
- A relayout parks every other terminal and re-keeps it in plan order (brief flicker; processes and scrollback survive). It resets split ratios. Mod panes (non-terminal) are never parked or focused. A zoomed pane is unzoomed first. A single global guard prevents overlapping operations (a second command during one returns `busy`).
- Equalize: after every relayout a best-effort pass runs `pane.resize` to even out the shares (bisecting alone gives 50/25/25 for 3 terminals). It converts the cell difference from `hc get` to px with defaults 7 px/col and 16 px/row, measured at font size 12, zoom 1. At another zoom or font size the result may be off. The pass runs once, is skipped when geometry is unavailable, and never fails the relayout.
- `Alt+Shift+Enter` / `i` smart split: `pane.split` right if the focused pane has `cols >= rows*2`, else down (right when the size is unknown).

## Auto-retile

Opt-in per tab, default off. HUD-only: toggle with `Alt+R` then `a`.

- Turning it on relayouts the tab to its current mode immediately. Turning it off only clears the flag.
- When on, a terminal that appears in the tab is placed by the tab mode: `dwindle` splits the last focused pane by aspect, `master` splits master or appends to the stack, `columns`/`rows`/`grid` do a full relayout (with equalize).
- Needs the `hypr` layout companion block: the companion polls `panes()` every 250 ms while any tab has auto on.
- Ignored: terminals created by our own operations (guard window), and the first sight of a tab (existing panes are seeded, never retiled). A new terminal must be seen on two consecutive polls (about 500 ms) before it is placed. If a guarded operation is running, placement retries on the next poll.

## Move to space

`Alt+Shift+1`..`9` moves the focused terminal to the first tab of space N: park, `space.select`, focus the first pane of that tab, keep to its right. The view follows the terminal. Refused with a status message when:

- the focused terminal is the last pane in its tab,
- space N is the current space,
- space N does not exist or has no tab/pane (spaces are never created).

On failure the terminal is moved back to its original tab and space.

## Notes

- `resolveKey` returns `{action, ...args, keepOpen}` (or `null`); `main.js` forwards non-`dismiss`/`step` actions to `run(action, args)`.
- Headless companion (`role: "companion"`): singleton 1px block in `work-bottom`; records pane focus history and executes `master`/`last`/`scratchpad`/`preset-*` commands so they run once, not per pane.
- Scratchpad: shell created with `hc run --bg --no-parent --name hypr-scratchpad`, shown in a floating window; overlay/terminal state persists in `shared("hypr-tiling.scratchpad")`, so toggling reuses the live shell.
- Presets (`master-stack`, `grid`, `three-columns`) open a new tab and split it. `panes()` is diffed right after each command; if empty, retried a few short times before aborting. `three-columns` is 50/25/25 (no pane width available for equal thirds).
- `findToggleNodes(layout())` reads the layout JSON tree: nodes with `toggleable: true`; `extra` excludes core ids (`root`, `sidebar`, `work`, `tabs`, `work-body`, `sheet`, `main`, `panel`, `panel-body`, `sheet-left-margin`, `sheet-right-margin`, `work-bottom`).

## omp compatibility

herdr global keys fire before terminal programs, so any `Alt+<key>` bound in `keys.json` is intercepted before reaching `omp` (or other TUI/readline programs). The bindings above avoid `omp`'s default keys (`Alt+F`/`B`/`D`/`Left`/`Right` word editing, `Alt+Enter` newline, `Alt+M` model, `Alt+O` links, `Alt+A` agent hub, `Alt+T`, `Alt+E`).

For the remaining overlaps, `omp` uses these remaps in `~/.omp/agent/keybindings.yml`:

| Action | Key |
|---|---|
| `app.message.dequeue` | `[Alt+Q, Shift+Up]` |
| `app.ask.hide` | `Alt+W` |
| `app.display.reset` | `Alt+X` |
| `app.retry` | `F5` |
| `app.local.open` | `Alt+Shift+G` |
| `app.clipboard.copyLine` | `Alt+Shift+Y` |
| `app.session.pin` | `Alt+Shift+U` |
| `app.session.unpin` | `Alt+Shift+I` |
