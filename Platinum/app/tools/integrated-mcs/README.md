# Integrated MCS (proof of concept)

Route: `tools/integrated-mcs`. Sidebar: Tools › Integrated MCS. One spec per job puts out both the **client proof** and the **construction sheet**. It brings together:

| Was | Now |
| --- | --- |
| MCS (Bridge Tools/menu-construction-sheet) | General tab, general materials, decoration, notes, stage banner, non-standard flag, printed sheet |
| Cover Visualizer (tools/bindery-calculator) | Construction tab: panels, board core, sailcloth reveal, smart interior board / Lexide / wrapped panel, CAD drawing (no material wrap) |
| Bindery Proofing (Bridge Tools/bindery-proofing) | Options rail (one option = one proof page), material library sheet, artwork import, proof layout and scaling |
| Platinum Interior Boards tool | Per-panel inserts, carriers, held-by and board type on the Corners and Tabs cards, and the **interior board sheet** output (layout of Core's `PDFRenderer/Documents/BinderyInteriorBoard`) |
| Hardware spreadsheet | The **Hardware** library in the inventory prototype; binding cards pick from it |

## Layout

**Options rail | preview.** The output pages (proof, construction sheet, interior boards, production art) are the summary; there's no separate read-only view.

- **Options rail (left):** one card per option with its panel count and how many things are left to check (hover the count to list them). Hover a card to duplicate or delete it. **Add option** opens the new option in the flyout; Cancel removes it again. The rail collapses together with the sidebar (one shared setting, saved in `localStorage` by side-nav.js): options show as numbers, with a dot when there's something to check.
- **Preview (middle):** Client proof · Production art.
- **Edit option** (next to Save, above the preview) opens the flyout at Construction.
- **Edit flyout:** Core's `<aside-flyout>` shell, but the page isn't dimmed and stays usable, so the preview and rail update as you type. **Done** keeps the edits; **Cancel**, ✕ or Escape puts back what was there when it opened. Tabs (the job page's aside tabs): General (job-level) · Construction · Features · Components. Proof artwork settings live on the preview (see below).
- **Toggles:** one segmented toggle (`.seg-toggle`) for every short "pick one": a gray tray with the selected choice raised, from Bindery Proofing. `.seg-toggle--lg` is the stage. Panel count and eyelet count have a Custom number beside it (`.mcs-seg-custom`).
- **Page color:** cool, warm or accent, each light, medium, dark or a photo backdrop gradient. The colors live in the CSS as `[data-page-style="…"]`, shared by the swatches and the proof page. On gradients the header is white, the footer is black, and image labels switch by position (`inkByPosition()`). Mockup polish (shadow and sheen) is always on for the client proof.
- **Save (split button):** the main action follows the stage.

| Stage | Main action | Outputs (one PDF, option by option) |
| --- | --- | --- |
| Proof | Save proof | Client proof |
| Prototype | Save prototype set | Construction sheet, production art |
| Production | Save production set | Construction sheet, interior board sheet, production art |

  The menu saves any one output: client proof, construction sheet, interior board sheet or production art.
- **Job page:** the job page has a **Construction** tab between Production and Shipping. It includes the same workspace markup (`integrated-mcs-workspace.html`, via include.js) inside `[data-mcs-embedded]`, so the flyout covers the whole screen like any other aside. The header's main action there becomes the Save split button, and Print Ticket steps down to secondary.

## Files

- `integrated-mcs.html`: the Tools page (app shell + include)
- `integrated-mcs-workspace.html`: the tool's markup, shared with the job page
- `integrated-mcs.css`, `integrated-mcs.js`
- `cover-geometry.js`: sizes. `cover-components.js`: hardware picks and the components list. Both are pure functions (no DOM)
- `print-images.js`: smaller copies of the art for saved PDFs (adapted from Bindery Proofing)
- `import/`: copied from Bindery Proofing. Two small patches, both marked "Integrated MCS patch": `sheet-data.js` and `cmyk-convert.js` find `data/` and `vendor/` from their own location instead of the page's, so they work from the job page too.

## Construction

- **Panels:** 1, 2, 3 or Gatefold (3 panels), or a custom number (applied when the field loses focus). Center gap is fixed at ¾" (no input). It only spaces the drawing: creative doesn't set the spine, so no overall cover width or gap is shown or printed.
- **Panel sizes:** the drawing on the Construction tab has a field for each panel's width and one for the overall height. They show the calculated size (insert + offsets) until you type your own; Reset goes back. The insert and offsets check a typed size: anything under what they call for gets a warning, but isn't blocked. Bigger is fine. The construction sheet prints the offset the typed size leaves.
- **Gatefold:** the two flaps add up to the center's width. Flaps hold half-size inserts, so the center gets twice the flaps' H offset; linked binding fields keep both ratios. Typing one panel's width moves the others to keep the sum. If they still don't add up, there's a warning.
- **Core materials and sailcloth reveal:** work as in the Cover Visualizer. Each panel picks Davey Board, Plastic or Woodshop Component. Panels are chain-linked, so changing a linked panel changes the others; click the chain to unlink. Picking Woodshop Component only changes that panel. Sailcloth reveal only shows woodshop panels and has its own chain. Reveal edge (Exposed / Closed / Flush) is kept from the MCS.
- **What's on each panel:** picked on the drawing (Corners, Tabs, Slide Pocket, Wrapped Panel, Lexide Panel, Liner), with the insert size, carriers and interior features. The same fields are on Features. Materials show as text there; they're picked below the drawing, on Features or in Components. Panels too narrow for the fields show the type and the size as text.
- **General materials:** the exterior, and the liner or center. It reads **Liner** when a panel in the drawing is set to Liner, otherwise **Center** (production treats them as different things). Woodshop panels also ask for the component's material. A woodshop front switches the exterior from Full Wrap to **Sailcloth & Back**; woodshop on every panel makes it **Sailcloth**. Sailcloth reveal is 1" or more.
- **Suggestions:** Bindery Proofing's combobox (`import/combobox.js`, copied as is). Typing something that isn't on the list is allowed and flagged.

## Features and Components

A feature is a combination of inserts, materials and hardware, so everything it's made of is defined on its card, once. **Components** is a second view of the same values, not a second place to enter them.

- **Features:** Binding, Decoration and Interior features. Corners, Tabs and Slide Pocket have a row per panel. The other bindings hold inserts for the whole cover and have one insert size.
- **Components:** every material and hardware item, grouped by Artwork View, then by feature. **Function** is the label of the field it was defined in. Editing a row edits that field. It's built by `CoverComponents.list()`; nothing is stored for it.
- **Artwork View:** decoration has to pick one. Everything else gets one automatically (the exterior goes to the proof's Exterior, else Cover, else Front; the rest to Interior) and can be moved on its card or in Components.

| Binding | Insert | Hardware |
| --- | --- | --- |
| Corners, Tabs | One per panel, plus carriers with their own size and count | None in inventory yet: size and wrap are fields |
| Slide Pocket | Folded size per panel, no carriers | — |
| Menu Cord | Always folded | Cord; eyelets for barb ends only |
| Screwposts | Flat or folded, estimated count | Color and size; a screwpost mechanism also needs a material |
| Ring Binder | Flat, estimated count | Size and color; the insert height picks the short or long ring |
| Clips | Flat | Color |
| Bands | Flat or folded | Width and color, 2 per cover to start |
| Other | Flat or folded | Any catalog without its own card (snaps, magnets, coils…) |

- **Interior features** (Angled, Flat and CC Pocket, CC Slot, Pen Loop) go on a wrapped or Lexide panel, as many of each as needed (check presenters often have two CC slots), added on its card or on the drawing. Each has a material except the CC slot; a pen loop starts as Elastic. A panel holds one type at a time (no corners over a slide pocket), and corners and tabs can't be mixed on one cover: changing one panel changes the others.
- Each hardware pick only lists what exists with the picks before it. A choice with one possibility left fills itself in.
- Checks: made for a different insert height, over capacity, not stocked in-house, material not in the library.
- Width, height and offsets have a **link**: linked fields are the same on every linked panel.
- **Offsets** are hidden while they're standard. They show when one isn't, when a typed panel size leaves a different offset, or with **Show offsets**.
- Part numbers aren't shown anywhere (this is the creative view).

## Output rules

| | Client proof | Construction sheet |
| --- | --- | --- |
| Material | Customer Facing Name (sheet), e.g. `Majilite (#50)` | Internal name: `Bookcloth — Majilite Attache Copper (#50)` |
| Hardware | Customer Facing Name, folded into the Inserts line: `Black corners hold (1) 8.5 x 11` | The Components table: item, function, count |
| Inserts | `Front: Corners hold (1) 8.5 x 11` | Per panel, with carriers and offsets |
| Notes | Never | Yes |
| Art scale | One shared %: the largest that fits, rounded down to 5%, never above 100% | Production art: the first image at 100% (or as large as fits, highlighted if reduced), the rest share the space left |

## Hardware data: from inventory

`cover-components.js` reads the **Hardware** library in `shared/prototype/data/inventory-*.csv` (one catalog per tab of the hardware spreadsheet). Hardware needs more than Core's product line / family / color, so each catalog defines its own attributes: see `shared/prototype/data/README.md`. The old `data/hardware.csv` (made-up parts) is no longer used.

## Flagged / proposed (not confirmed)

- Offsets for clips, bands and other (`BINDINGS` in cover-geometry.js): 1/4" placeholders.
- Corner size 1¼" and tab height 1" in the drawing (carried over from the Cover Visualizer).
- CSS that may go shared at handoff: see `HANDOFF-DECISIONS.md`. Nothing in `shared/styles` or `shared/components` was changed.

## Copied verbatim from Bindery Proofing

`import/` (sheet-config, sheet-data, psd-import, opt-import, cmyk-convert), `vendor/` (ag-psd with its patches, lcms-wasm), `data/*.csv` snapshots and `assets/` logos. Update them by re-copying.

## Not built yet

- Saving the spec into the PDF and reloading it by drag-and-drop (MCS and Bindery Proofing both do this)
- Folder link / "art changed" flags, the image label grip (multiple labels per image), and the page-color gradient
- Drag to reorder options, panel parts or rows
- Platinum hydrating the MCS, and the MCS feeding the Bindery Calculator
