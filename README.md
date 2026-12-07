# Harada Grid

A minimal planner for the **Harada Method** (Open Window 64): one main goal, eight supporting areas and 64 actionable steps on a single 9×9 grid that you can track, print and stick on a wall.

**Use it:** https://pushparajwastaken.github.io/harada-grid/

No account, no install, no tracking. Your grids stay in your browser.

## What is the Harada Method?

The Harada Method is a goal-setting method created by Japanese teacher and coach Takashi Harada. Its best-known tool, the **Open Window 64** chart, breaks one big goal into 64 small, doable actions. Baseball player Shohei Ohtani famously filled one in as a high-school student.

How to fill it in:

1. **Centre: your main goal.** Make it specific, and give it a deadline if you can.
2. **The 8 cells around it: supporting areas.** These are the things that would make the goal happen, such as skills, habits, health, mindset or relationships.
3. **Each outer block: 8 actions for that area.** Write concrete things you can actually do or repeat, like "Run 5 km every Sunday", not "Get fitter".
4. **Work the sheet.** Tick actions as you do them, rewrite any that aren't helping, and keep the printed page where you'll see it every day.

The app explains this on its first screen and in the **?** button, and it gives a one-line hint for the next step while a new grid is still empty.

## What it does

- **The full 9×9 grid.** The main goal is in the centre, surrounded by eight supporting goals. Each supporting goal also sits at the centre of its own outer 3×3 block, with eight actions around it.
- **Inline editing.** Click or tap any cell to edit it.
  - <kbd>Enter</kbd> saves, <kbd>Shift</kbd>+<kbd>Enter</kbd> adds a new line and <kbd>Esc</kbd> cancels.
  - <kbd>Tab</kbd> moves to the next cell.
  - Emptying a cell clears it.
- **Progress.** Tick an action to mark it done. Each area shows its own count (`3/8`) and the header shows the total (`21/64`).
- **Multiple grids.** You can create, rename, switch between and delete grids.
- **Print-ready worksheet.** The preview offers **A4, US Letter or A3**, each in **landscape or portrait**. Every layout fits on one page, and text shrinks to fit instead of being cut off.
- **Download PNG.** Saves the worksheet as a high-resolution image (about 3400px on the long side).
- **Works on phones.** The grid keeps its structure and scrolls sideways.

## Privacy

Everything is stored in your browser's `localStorage`. The app makes **no network requests**:

- no backend, database or analytics
- no fonts or scripts loaded from elsewhere

Two things to know as a result:
- Clearing your browser data deletes your grids.
- Grids don't sync between browsers or devices.

## Run it locally

Download or clone the repo and open `index.html` in a browser. There's no build step and no dependencies.

```
git clone https://github.com/pushparajwastaken/harada-grid.git
```

Grids made in a local copy and grids made on the hosted site are stored separately, because browsers keep data per site.

## Development

Plain HTML, CSS and JavaScript (classic scripts, no framework).

| File | What it holds |
|---|---|
| `index.html` | Page structure, including the print preview |
| `styles.css` | Screen styles, print preview and `@media print` rules |
| `grid.js` | Data model: grid structure, cell mapping, editing, storage and repair of bad saved data (no browser APIs) |
| `app.js` | Interface: drawing the grid, inline editing, switching grids, print preview |
| `export.js` | Draws the laid-out print sheet onto a canvas for the PNG download |
| `tests/grid.test.js` | Unit tests for `grid.js` |

Run the tests (Node 22 or later; nothing to install):

```
npm test
```

You can optionally type-check the JavaScript (it uses `// @ts-check` and JSDoc):

```
npx -p typescript tsc --noEmit --allowJs --checkJs --target es2020 --lib es2020,dom grid.js export.js app.js
```

### How the grid maps to data

Blocks and cells are both numbered 0–8 in reading order, and block 4 is the centre. `Harada.cellAt(block, cell)` returns one of:

- `{ kind: 'main' }` for the centre cell of the centre block
- `{ kind: 'goal', area }` for the other cells of the centre block, and for the centre cell of each outer block
- `{ kind: 'action', area, index }` for everything else

Each supporting goal appears in two places but is stored once, so editing either copy updates both.

## Contributing

Issues and pull requests are welcome. The aim is a small, calm tool, so please keep to these principles:

- **Simple first.** The grid is the product. Avoid dashboards, sidebars and extra buttons.
- **Local only.** No network calls, accounts, analytics or remotely loaded assets.
- **No dependencies or build step** unless there is a very strong reason.
- **Printing matters.** Changes that affect layout should still fit every paper size and orientation on one page.
- **Tests.** Logic changes in `grid.js` need tests, and `npm test` must pass.

For a bigger change, please open an issue first to discuss it.
