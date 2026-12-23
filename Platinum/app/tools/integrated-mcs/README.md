# Integrated MCS (proof of concept)

Route: `tools/integrated-mcs`. Sidebar: Tools › Integrated MCS. One spec per job puts out both the **client proof** and the **construction sheet**. It brings together:

| Was | Now |
| --- | --- |
| MCS (Bridge Tools/menu-construction-sheet) | Job tab, materials (ext/int + function), decoration, notes, stage banner, non-standard flag, printed sheet |
| Cover Visualizer (tools/bindery-calculator) | Construction tab: panels, board core, sailcloth reveal, smart interior board / Lexide / wrapped panel, CAD drawing (no material wrap) |
| Bindery Proofing (Bridge Tools/bindery-proofing) | Options rail (one option = one proof page), material library sheet, artwork import, proof layout and scaling |
| Platinum Interior Boards tool | Per-panel inserts, carriers, held-by and board type on the Construction tab, and the **interior board sheet** output (layout of Core's `PDFRenderer/Documents/BinderyInteriorBoard`) |
| — | Hardware tab: pick spec and color, and the tool looks up the hardware row |

## Layout

**Options rail | preview.** The output pages (proof, construction sheet, interior boards, production art) are the summary; there's no separate read-only view.

- **Options rail (left):** one card per option with its panel count and how many things are left to check (hover the count to list them). Hover a card to duplicate or delete it. **Add option** opens the new option in the flyout; Cancel removes it again.
- **Preview (middle):** Client proof · Production art.
- **Edit option** (next to Add artwork, above the preview) opens the flyout at Construction.
- **Edit flyout:** Core's `<aside-flyout>` shell, but the page isn't dimmed and stays usable, so the preview and rail update as you type. **Done** keeps the edits; **Cancel**, ✕ or Escape puts back what was there when it opened. Tabs (the job page's aside tabs): General (job-level) · Construction · Binding · Materials · Decoration. Proof artwork settings live on the preview (see below).
- **Toggles:** Core's segmented toggle (`.seg-toggle`) for stage, held by, proof page size and image layout. Panel count uses the Bindery Calculator's button group (`.btn-group`).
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
- `integrated-mcs.css`, `integrated-mcs.js`, `cover-geometry.js`
- `import/`: copied from Bindery Proofing. Two small patches, both marked "Integrated MCS patch": `sheet-data.js` and `cmyk-convert.js` find `data/` and `vendor/` from their own location instead of the page's, so they work from the job page too.

## Construction

- **Panels:** 1, 2, 3 or Gatefold (3 panels), or a custom number (applied when the field loses focus). Center gap is fixed at ¾" (no input). It only spaces the drawing: creative doesn't set the spine, so no overall cover width or gap is shown or printed.
- **Panel sizes:** the drawing on the Construction tab has a field for each panel's width and one for the overall height. They show the calculated size (insert + offsets) until you type your own; Reset goes back. The insert and offsets check a typed size: anything under what they call for gets a warning, but isn't blocked. Bigger is fine. The construction sheet prints the offset the typed size leaves.
- **Gatefold:** the two flaps add up to the center's width. Flaps hold half-size inserts, so the center gets twice the flaps' H offset; linked binding fields keep both ratios. Typing one panel's width moves the others to keep the sum. If they still don't add up, there's a warning.
- **Core materials and sailcloth reveal:** work as in the Cover Visualizer. Each panel picks Davey Board, Plastic or Woodshop Component. Panels are chain-linked, so changing a linked panel changes the others; click the chain to unlink. Sailcloth reveal only shows woodshop panels and has its own chain. Reveal edge (Exposed / Closed / Flush) is kept from the MCS.
- **Interior panels:** Liner only, Lexide panel or Wrapped panel, plus interior features (pockets, CC slot, pen loop). A panel with an interior board says so and points to the Binding tab.

## Binding (wireframe)

Add a binding type (`+ Interior Boards`, `+ Menu Cord`, `+ Screwposts`, `+ Ring Binder`, `+ Slide Pocket`, `+ Clips`, `+ Bands`, `+ Other`). Each type can be added once; its button greys out. Each card has one row per panel: insert width, insert height, count, H offset, V offset.

- Width, height and the offsets have a **link** in the field. Linked fields are the same on every linked panel. Leave a panel blank if that binding isn't on it.
- Offsets start at the binding type's defaults (the Bindery Calculator's settings) and can be changed per panel.
- **Interior Boards** card: carriers per panel (+ Add carrier(s)), Corners / Tabs, corner/tab size, corner/tab wrap (Regular Black or a library material), board type, board wrap (for Wrapped Board), and special instructions for the interior board sheet.
- **Hardware** lives in the card. Ring Binder, Screwposts and Bands pick a spec and color; Menu Cord picks cord and eyelet colors; Clips pick a color. Part numbers aren't shown anywhere (this is the creative view); checks and the proof use the customer-facing name, and the construction sheet lists item, spec and color. Checks: not stocked, over capacity, made for a different insert height.

## Output rules

| | Client proof | Construction sheet |
| --- | --- | --- |
| Material | Customer Facing Name (sheet), e.g. `Majilite (#50)` | Internal name: `Bookcloth — Majilite Attache Copper (#50)` |
| Hardware | Customer Facing Name, folded into the Inserts line: `Black corners hold (2) 8.5 x 11` | Part number, spec, color, panels |
| Inserts | `Front: Corners hold (2) 8.5 x 11` | Per panel, with carriers and offsets |
| Notes | Never | Yes |
| Art scale | One shared %: the largest that fits, rounded down to 5%, never above 100% | Production art: the first image at 100% (or as large as fits, highlighted if reduced), the rest share the space left |

## Hardware data: proposed shape (`data/hardware.csv`)

Creative picks **Category → Spec → Color**, and that combination identifies one row and its part number.

| Column | Use |
| --- | --- |
| Part Number | Printed on the construction sheet |
| Category | Corners, Tabs, Ring Binder, Screwposts, Menu Cord, Eyelets, Clips, Bands |
| Spec | What creative picks (`3-ring ¾" · long`) |
| Color | What creative picks |
| Customer Facing Name | What the proof prints |
| Capacity | Max inserts. A warning shows when a panel has more |
| Fits Insert | Insert height the part is made for. A warning shows on mismatch |
| Stocked | `x` = in-house. A warning shows when blank, with the Note |
| Mock | `invented` / `part per color unconfirmed`. **Every non-ring part number is made up.** |

A binding on a panel adds its hardware rows automatically (smart board → Corners/Tabs, cord → Menu Cord + Eyelets, and so on), like the MCS's insert → binding cards. If the binding goes away, empty rows go with it. Filled rows stay in the editor, flagged, but don't print.

## Flagged / proposed (not confirmed)

- Offsets for clips, bands and liner-only panels (`OFFSETS` in cover-geometry.js): 1/4" placeholders.
- Corner size 1¼" and tab height 1" in the drawing (carried over from the Cover Visualizer).
- Ring part numbers come from the ring spec sheet; it doesn't say whether each color has its own number.
- The standard check presenter interior (from the MCS's preset) is: back panel = Lexide panel + angled pocket + CC slot, and Black Lexide for the panels and pockets.
- CSS that may go shared at handoff: see `HANDOFF-DECISIONS.md`. Nothing in `shared/` was changed.

## Copied verbatim from Bindery Proofing

`import/` (sheet-config, sheet-data, psd-import, opt-import, cmyk-convert), `vendor/` (ag-psd with its patches, lcms-wasm), `data/*.csv` snapshots and `assets/` logos. Update them by re-copying.

## Not built yet

- Saving the spec into the PDF and reloading it by drag-and-drop (MCS and Bindery Proofing both do this)
- Folder link / "art changed" flags, the image label grip (multiple labels per image), and the page-color gradient
- Drag to reorder options, panel parts or rows
- Platinum hydrating the MCS, and the MCS feeding the Bindery Calculator

- **Interior features:** add a feature (+ Angled Pocket, + Flat Pocket, + CC Pocket, + CC Slot, + Pen Loop), then tick the panels it goes on in its "Where?" dropdown. Panel interior type (liner / Lexide / wrapped) is under "Panel interiors".
