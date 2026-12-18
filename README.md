# herdr-hypr-tiling

Hyprland-style tiling, window management, and keybindings for [herdr-app](https://github.com/kat1002/herdr-app) (a gpui terminal workspace app). Combines a mod (`mod/`), a Hypr-styled layout (`layouts/hypr.json`), and global keybindings (`keys.json`) with no external dependencies.

## Features

- **Submap HUD (`Alt+R`)**: Popup overlay with resize steps (`16`, `40`, `80`, `120` px; default `40`), clickable cheat-sheet rows, layout switcher, and step indicator.
- **Vim focus and swap**: Navigate (`Alt+h/j/k/l`) and swap (`Alt+Shift+h/j/k/l`) panes in any direction.
- **Smart split**: `Alt+Shift+Enter` (or `i` in HUD) splits right when `cols >= rows * 2`, otherwise down.
- **Per-tab tiling modes**: `dwindle` (by cell aspect), `master` (left or top), `columns`, `rows`, and `grid`, with flip (`togglesplit` behavior for 2 panes) and best-effort equalize.
- **Opt-in auto-retile**: Per-tab toggle (`a` in HUD) that automatically places newly appearing terminals according to the tab's active mode.
- **Move terminal to workspace**: `Alt+Shift+1`..`9` moves the focused terminal to the first tab of space N.
- **Master and MRU focus**: Swap focused pane with master (`Alt+Shift+M`) and jump to the last focused pane across tabs (`Alt+Shift+O`).
- **Floating scratchpad terminal**: Toggle a persistent floating shell (`Alt+-`) backed by `hc run --bg --no-parent --name hypr-scratchpad`.
- **New-tab presets**: Open a new tab pre-split into `master-stack` (`M`), `grid` 2x2 (`G`), or `three-columns` (`C`) from the HUD.
- **Hypr layout look**: `layouts/hypr.json` provides 8px pane gaps, active accent focus border, 0.15 inactive veil, `focus_lone: false`, and 10px rounded corners.

## How it works

A headless companion block (1px in `work-bottom`) receives `hypr-tiling.<command>` via `nextCommand` and tracks pane focus history. Because `herdr-app` only delivers mod commands to a shown copy, the active layout must include the companion block.

Relayouts work by parking non-target terminals (`terminal.park`) and re-keeping them in plan order (`pane.focus` + `terminal.keep` placed `right` or `down`), so running processes and scrollback survive. Pane geometry (cols/rows) is queried via `hc get`.

## Install

1. Copy `mod/` to `~/.config/herdr-app/mods/hypr-tiling`.
2. Copy `layouts/hypr.json` to `~/.config/herdr-app/layouts/hypr.json`.
3. Merge `keys.json` into `~/.config/herdr-app/keys.json`.
4. Switch to the `hypr` layout (`Alt+G` or `layout.switch:hypr`).
5. Verify the mod installation:
   ```sh
   herdr-app check ~/.config/herdr-app/mods/hypr-tiling
   ```

To use your own personal layout instead of `hypr.json`, add the companion block inside `work-bottom`:

```json
{
  "id": "hypr-companion",
  "type": "block",
  "size": { "px": 1 },
  "content": { "mod": "hypr-tiling", "props": { "role": "companion" } }
}
```

Shipped layouts (`main`, `terminals`, `win98`) are read-only; clone one first with `herdr-app do layout.clone` before editing.

## Keybindings

### Global bindings (`keys.json`)

Commands marked with `*` require the headless companion block in the active layout.

#### Focus & move

| Key | Command | Companion |
|---|---|---|
| `alt-h` / `alt-j` / `alt-k` / `alt-l` | `pane.go:left` / `down` / `up` / `right` | |
| `alt-shift-h` / `alt-shift-j` / `alt-shift-k` / `alt-shift-l` | `pane.swap:left` / `down` / `up` / `right` | |
| `alt-shift-m` | `hypr-tiling.master` (swap with master) | `*` |
| `alt-shift-o` | `hypr-tiling.last` (focus last MRU pane) | `*` |

#### Split / zoom / close

| Key | Command | Companion |
|---|---|---|
| `alt-v` / `alt-s` | `pane.split:right` / `pane.split:down` | |
| `alt-shift-enter` | `hypr-tiling.split` (smart split) | `*` |
| `alt-z` | `pane.zoom` | |
| `alt-shift-q` | `pane.close` | |
| `alt--` | `hypr-tiling.scratchpad` (toggle scratchpad) | `*` |

#### Tiling

| Key | Command | Companion |
|---|---|---|
| `alt-r` | `mod.open:hypr-tiling` (open submap HUD) | |
| `alt-shift-t` | `hypr-tiling.flip` (flip orientation) | `*` |
| `alt-shift-e` | `hypr-tiling.mode` (cycle tiling mode) | `*` |

#### Workspaces & tabs

| Key | Command | Companion |
|---|---|---|
| `alt-1`..`alt-9` | `space.select:1`..`9` | |
| `alt-shift-1`..`alt-shift-9` | `hypr-tiling.move-1`..`move-9` (move terminal to space N) | `*` |
| `alt-[` / `alt-]` | `tab.prev` / `tab.next` | |
| `alt-g` | `layout.switch` (cycle layout) | |

Notes:
- Auto-retile (`a`) and new-tab presets (`M` / `G` / `C`) are HUD-only (`Alt+R` then `a` / `M` / `G` / `C`).
- If `alt-shift-1`..`9` does not fire on your keyboard layout (shifted digits arrive as symbols), bind the symbol instead, e.g. `"alt-!": "hypr-tiling.move-1"`, `"alt-@": "hypr-tiling.move-2"`, etc.
- Inside the mod, `alt-r` sends `hypr-tiling.close`. `alt-up` and `alt-down` are left to herdr `agent.next` / `agent.prev`.

### Submap HUD (`Alt+R`)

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
| `S` / `` ` `` | toggle floating scratchpad terminal | no |
| `M` / `G` / `C` | new tab preset: master-stack / grid 2x2 / three columns | no |
| `r` | flip tiling orientation of the tab | yes |
| `e` | cycle tiling mode of the tab | yes |
| `a` | toggle auto-retile for the tab | yes |
| `i` | smart split (direction by cell aspect) | no |
| `Esc` `Enter` `Alt+R` | close HUD | - |

Unbound keys are ignored. Every row in the HUD cheat-sheet, layout pill, and step indicator is clickable.

## Tiling modes

Per-tab mode, cycled with `Alt+Shift+E` or `e` in the HUD:

| Mode | Result |
|---|---|
| `dwindle` | Each new split follows the cell aspect of the pane being split: `cols >= rows * 2` splits right, else down. Alternates right/down when geometry is unknown. |
| `master` | First terminal as master on the left, the rest stacked on the right (flipped: master on top, rest in a row below). |
| `columns` | All terminals side by side (flipped: becomes `rows`). |
| `rows` | All terminals stacked (flipped: becomes `columns`). |
| `grid` | Row-major grid, `ceil(sqrt(n))` per row (flipped: transposed). |

- **Flip (`Alt+Shift+T` / `r`)**: With 2 terminals, behaves like Hyprland `togglesplit` by detecting the real orientation from `hc get` sizes, inverting it, and storing the result. With more than 2 terminals, flips the tracked state (`right`/`down` transposed).
- **Equalize**: After every relayout, a best-effort pass runs `pane.resize` to even out shares using defaults of 7 px/col and 16 px/row (measured at font size 12, zoom 1). Skipped when geometry is unavailable; never fails the relayout.
- **Auto-retile (`Alt+R` then `a`)**: Opt-in per tab (default off). Turning it on relayouts the tab immediately; while on, the companion polls `panes()` every 250 ms and places newly appeared terminals (seen on two consecutive polls, ~500 ms) according to the tab mode. Existing panes on first sight and terminals created by our own guarded operations are ignored.
- **Move to space (`Alt+Shift+1`..`9`)**: Parks the focused terminal, switches to space N, focuses its first pane, and keeps the terminal to its right (the view follows the terminal). Refused with a status message if:
  - the focused terminal is the last pane in its tab,
  - space N is the current space,
  - space N does not exist or has no tab/pane (spaces are never created).
  On failure, the terminal is moved back to its original tab and space.

## omp compatibility

`herdr` global keys fire before terminal programs, so any `Alt+<key>` bound in `keys.json` is intercepted before reaching `omp` (or other TUI/readline programs). The bindings above avoid `omp`'s default keys (`Alt+F`/`B`/`D`/`Left`/`Right` word editing, `Alt+Enter` newline, `Alt+M` model, `Alt+O` links, `Alt+A` agent hub, `Alt+T`, `Alt+E`).

For the remaining overlaps, add these remaps to `~/.omp/agent/keybindings.yml`:

```yaml
app.message.dequeue: [Alt+Q, Shift+Up]
app.ask.hide: Alt+W
app.display.reset: Alt+X
app.retry: F5
app.local.open: Alt+Shift+G
app.clipboard.copyLine: Alt+Shift+Y
app.session.pin: Alt+Shift+U
app.session.unpin: Alt+Shift+I
```

## Limitations

- **No pane geometry or events in the herdr API**: Geometry is queried via `hc get` and auto-retile relies on 250 ms polling.
- **Relayout flicker and size reset**: Relayouts park and re-keep terminals, causing a brief flicker and resetting manual split ratios.
- **Equalize defaults**: Equalize converts cell differences using 7 px/col and 16 px/row (measured at font size 12, zoom 1), which may be off at other font sizes or zoom levels.
- **Mod panes**: Non-terminal mod panes are never parked or moved.
- **Ephemeral tile state**: Per-tab mode, flip, and auto-retile state are stored in shared memory and lost on app restart.
- **Missing companion**: Companion commands fail with `'unknown command'` when the active layout does not include the companion block.

## Development

Run the unit test suite (59 tests):

```sh
node --test test/logic.test.mjs
```

`mod/logic.js` is pure JavaScript with no `herdr` imports; `mod/main.js` implements the `HyprTiling` view (HUD, headless companion, scratchpad bar).

| File | Purpose |
|---|---|
| `mod/mod.json` | Manifest: `place:"none"`, popup overlay, palette entry `mod.open` |
| `mod/logic.js` | Pure JS: steps, key resolution, focus history, master/last pickers, presets, scratchpad and tiling helpers |
| `mod/main.js` | `HyprTiling` view: HUD, headless companion, scratchpad bar |
| `layouts/hypr.json` | Hypr-style layout: 8px pane gaps, accent focus border, 10px corners, headless companion block |
| `keys.json` | Keybindings snippet to merge into `~/.config/herdr-app/keys.json` |
| `test/logic.test.mjs` | Unit tests for `mod/logic.js` |

See [RECIPE.md](RECIPE.md) for implementation details.
