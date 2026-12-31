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

**Options rail | preview | edit panel.** The output pages (proof, construction sheet, interior boards, production art) are the summary; there's no separate read-only view.

- **Options rail (left):** one card per option with its panel count and how many things are left to check (hover the count to list them). Hover a card to duplicate it (expanded rail only). **Delete option** is at the right of the preview's toolbar, for the option that's showing. **Add option** adds one and selects it. The rail collapses together with the sidebar (one shared setting, saved in `localStorage` by side-nav.js): options show as numbers, with a dot when there's something to check.
- **Preview (middle):** in the Proof stage, a toggle picks **Client proof** (what it opens on) or **Mechanical** (the cover drawing, edited in place, with size warnings). Adding artwork switches to Client proof. Until there's artwork, the proof shows a drop prompt (`.proof-page__empty`) that never prints. The other stages show their output pages.
- **Edit panel (right):** always open, showing the selected option. Edits apply as you type; there's no Done or Cancel. Three tabs (the job page's aside tabs): **Construction**, one long form with jump links (General · Construction · Binding · Decoration · Interior panels · Hardware), **Components**, with the construction notes under the table, and **Lead time**, the tier and configuration (read-only).
- **Hardware:** for pieces that aren't part of a binding (magnets, snaps…). Any catalog in the inventory's Hardware library.
- **Decorations on the drawing:** each panel has "+ Add decoration", on the interior and the exterior. It adds the card in the form and fills in the panel and the material showing there. The construction sheet's drawing names them on their panels.
- **Non-standard** is worked out, not checked (`CoverComponents.nonStandard()`): a diecut panel, less than the minimum space around an insert, an Other binding, custom hardware, or a decoration that crosses the spine. The reasons show on the Lead time tab and on the construction sheet. The conditions are still to be settled.
- **Top bar:** the stage and Save, over the preview and the edit panel. On narrow screens (workspace under 1100px) the options rail collapses to numbers.
- **Copy to other options:** on each section's header when there's more than one option (`copySections()`). Pick the sections and the options. Nothing stays linked. By default each option keeps its own colors and materials, for options that only differ in color. Binding, decoration and interior panels need the same panels, so options with different ones are off unless Panels is copied too.
- **Toggles:** one segmented toggle (`.seg-toggle`) for every short "pick one": a gray tray with the selected choice raised, from Bindery Proofing. `.seg-toggle--lg` is the stage. The panel count's Custom number is inside the tray (`.seg-toggle__custom`).
- **Notes and Artwork View** stay hidden until they're asked for, from the buttons on each card's header. A note goes to one output: the client proof, the construction sheet or the interior board sheet. Turning Artwork View off goes back to the automatic view. Corners, tabs and slide pockets have no Artwork View button.
- **Artwork placement** (a decoration's production file, size and place) isn't needed for a proof. In the Proof stage it's behind the frame button on the card's header, and hiding it keeps its values. Drawing the decoration or dropping a file on its card opens it. From the Prototype stage on it always shows, with no button (`showsPlacement()`).
- **Linked fields:** the chain button on a row. Linked (the default), one row sets every place it names; unlinked, each gets its own row with its own values. Linking again takes the first one's. Core materials, sailcloth reveals, the exterior with its center or liner, and on Corners and Tabs: inserts, carriers, size and wrap, and boards. A gatefold's inserts are never linked, because the flaps hold half sizes.
- **Footer:** one box per Artwork View that has specs (`footerBoxes()`), with the same names and order as the labels on the proof and the Components tab. Moving a feature to another Artwork View moves it to that box. With no label for a feature, it falls back to Exterior or Interior.
- **Page color:** cool, warm or accent, each light, medium, dark or a photo backdrop gradient. The colors live in the CSS as `[data-page-style="…"]`, shared by the swatches and the proof page. On gradients the header is white, the footer is black, and image labels switch by position (`inkByPosition()`). Mockup polish (shadow and sheen) is always on for the client proof.
- **Save (split button):** the main action follows the stage.

| Stage | Main action | Outputs (one PDF, option by option) |
| --- | --- | --- |
| Proof | Save proof | Client proof |
| Prototype | Save prototype set | Construction sheet, production art |
| Production | Save production set | Construction sheet, interior board sheet, production art |

  The menu saves any one output: client proof, construction sheet, interior board sheet or production art.
- **Job page:** a **Construction** button beside Activity Log opens the tool in a full page aside: it slides up from the bottom, covers everything but the sidebar, and has the customer and job in its header. It includes the same workspace markup (`integrated-mcs-workspace.html`, via include.js) inside `[data-mcs-embedded]`. Save is the tool's own; closing the aside keeps the work for as long as the page is open.

## Job detail and lead time tier

- **Job detail** (General): picks one of the Platinum job's details and takes its quantity. A job with one detail picks it by itself. Shows on the job page too.
- **Tier:** an estimate per option, in the top bar and on the Lead time tab with its reasons. `lead-time-tier.js` holds the lead time calculator's rules (`determineTierFromState()` in Bridge Tools/leadtime-calculator); `tierFacts()` works out what this tool knows for them.

| Calculator asks for | Here |
| --- | --- |
| Order quantity | The job detail |
| Wood Shop | Any Woodshop Component panel, or a Laser-Cut / Engrave decoration |
| Metal Shop | A material that is Metal, or an Emboss (counted as full). Tip-in only when it's just a diecut window's Tip-In |
| Flatbed print | A Color Print decoration |
| Offset print | 4C Litho picked for any material. A material that's just "Printed" asks which |
| Sewing | A Sewing decoration |
| Corners / Tabs: 5+ panels | Counted from the panels |
| Corners / Tabs / Pockets: non-standard | Any wrap but Regular Black, or any size but Standard. Pockets have no size to pick, so only their material counts |
| Material availability | Not in this tool (the coordinator's part) |

## Files

- `integrated-mcs.html`: the Tools page (app shell + include)
- `integrated-mcs-workspace.html`: the tool's markup, shared with the job page
- `integrated-mcs.css`, `integrated-mcs.js`
- `cover-geometry.js`: sizes. `cover-components.js`: hardware picks and the components list. Both are pure functions (no DOM)
- `print-images.js`: smaller copies of the art for saved PDFs (adapted from Bindery Proofing)
- `import/`: copied from Bindery Proofing. Two small patches, both marked "Integrated MCS patch": `sheet-data.js` and `cmyk-convert.js` find `data/` and `vendor/` from their own location instead of the page's, so they work from the job page too.

## Construction

- **Panels:** 1, 2, 3 or Gatefold (3 panels), or a custom number (applied when the field loses focus). Center gap is fixed at ¾" (no input). It only spaces the drawing: creative doesn't set the spine, so no overall cover width or gap is shown or printed.
- **Cover size:** the folded cover's width and height (its footprint when it's folded), a fold orientation and an optional custom flat size. The same sizes as on the drawing: the width sets every panel (a gatefold's flaps follow its center). A single panel only has a width and height. Vertical folds and the custom flat size print on the construction sheet; the drawing always opens sideways.
- **Panel sizes:** the drawing (Mechanical, in the preview) has a field for each panel's width and one for the overall height. They show the calculated size until you type your own, which then stays; Reset goes back. The insert only checks a typed size: anything under the minimum space it needs gets a warning, but isn't blocked. Bigger is fine. It works the other way too: a binding added after the panels are sized fills in its insert (`fillInsert()`).
- **Offsets** are the minimum space around an insert, never a field. The construction sheet prints what the panel size leaves.
- **Gatefold:** the two flaps add up to the center's width. Flaps hold half-size inserts, so the center gets twice the flaps' H offset. Switching gatefold on sets that once; after that each field is its own. Typing one panel's width moves the others to keep the sum. If they still don't add up, there's a warning.
- **Core materials and sailcloth reveal:** each panel picks Davey Board, Plastic or Woodshop Component. A wrapped Davey panel can be **Diecut**, which makes the configuration non-standard. Sailcloth reveal is hidden until a panel is a Woodshop Component, and lists only those panels. Reveal edge (Exposed / Closed / Flush) is kept from the MCS.
- **What's on each panel:** picked above it (Corners, Tabs, Slide Pocket, Wrapped Panel, Lexide Panel, Liner). The drawing shows sizes, carriers, features and materials as text; they're edited in the edit panel.
- **Click the drawing:** every part goes to its field in the edit panel: boards and panels, corners and tabs, features, center or liner, the wrap, sailcloth, woodshop panels, decorations (`data-jump-to`, `partField()`).
- **Decoration boxes:** pick a decoration above a panel, then drag on the cover. Drag a box to move it anywhere, including onto or across a spine; drag a corner to resize it. It snaps to 1/8" and to the middle of what it's on. The panel or spine under its middle is the one it's placed on. It measures from the top and from that panel's outer edge, the one away from the spine, where a ruler reaches (`edgeAt()`): **From right** on a front cover, **From left** on its back. One centered over the spine measures from the cover's right edge. The drawing shows both distances, to two decimals. On a wrapped or Lexide panel it measures from that panel instead, unless Applies to is the material around it. Blank means centered; a negative distance goes past that edge. The spine is drawn at the fixed ¾", so a decoration that crosses it makes the configuration non-standard. The construction sheet draws the box and prints its size and place.
- **Artwork files:** drop a decoration's Illustrator, PDF, Photoshop or PNG file on its card (or Choose a file) to fill in its size and place (`import/artwork-file.js`, `artSpot()`). One decoration per file. An artboard the size of a panel measures from that panel; one the size of the whole open cover can cross the spine. Any other size fills in the width and height only. Front and back are the same size, so it stays on the panel it's placed on. Everything can still be changed; **Use the file's size and place** goes back. The art shows on the drawing in magenta, for position only, so light and white art always reads. The construction sheet lists the file name. Illustrator files need "Create PDF Compatible File" (on by default), and are drawn with pdf.js (Apache 2.0, `vendor/pdfjs-5.4.296/`, renamed from .mjs to .js). In Photoshop files the art is what isn't transparent; a solid background is left out. Files are kept only until the page is reloaded.
- **Interior features** are drawn on their wrapped or Lexide panel and measure from it (`CoverGeometry.featureBox()`). Angled Pocket: the panel's width, on its bottom edge, high side on the outer edge; drag either end. Flat Pocket: the same with one height; drag its top. CC Slit: fixed size (from `assets/SVG/CC Slit.svg`), starts 1/4" from the top and right, drag to move and use the round handle to turn it. CC Pocket: fixed size, moves. Pen Loop: 0.5 × 0.8, sticks out from the panel's outer edge, starts halfway down; drag it along the edge or across to the other one.
- **Two sides:** every panel has an interior and an exterior (a single panel's front and back, `panel.back`). Two buttons above the drawing change the view. **Flip** turns the cover over: Interior to Exterior (panels run the other way), or Folded front to Folded back. **Fold** shows the Folded front, and **Unfold** goes back to the side it was open on. Fold is for two panels, three panels (the right one folds in first) and gatefolds (for looking only). Boards added to a single panel go on both sides. The construction sheet draws the second side when something is on it. Code refers to sides by number, interiors first (`CoverGeometry.sidesOf()`).
- **The drawing** shows the finished cover in layers (`drawCover()`): exterior wrap, woodshop panels, center or liner, then boards. The wrap you see around a board is its offset; turn-ins and cut sizes are never drawn. It's line art, filled white so each layer hides the one under it.
- **Nothing on a panel:** a Davey panel is lined and a woodshop panel is bare. Picking that choice in the drawing takes off whatever was there. A single panel shows its exterior on one side and is lined on the other.
- **Wrapped and Lexide panels** fill their board less 1/4" all around, which the center or liner shares, so they're the same height. A size can be typed on its card; Reset goes back to calculated.
- **Cover bindings** (menu cord, rings, screwposts, clips, bands) size the boards but aren't drawn: the drawing only shows what's picked for each panel.
- **Center or liner** (`CoverGeometry.linerPieces()`): one piece over each gap. Covered panels (anything adhered: corners, tabs, slide pocket, wrapped, Lexide) on both sides make it a **Center**; otherwise it's a **Liner** that carries on over the empty panel. It goes 1" under a covered panel and stops at the sailcloth edge of a woodshop panel. For drawing only.
- **General materials:** the exterior, and the center or liner. One exterior material is labeled with what it covers; with more than one, each picks where it goes. The field is named by what the cover needs (Center or Liner) and is hidden when nothing needs one. A cover with both gets a second field, Center, that stays "Same as liner" unless it's filled. Woodshop panels also ask for the component's material, suggesting the ones marked Woodshop Component in the material sheet. A wood also gets a finish, from the sheet's Wood Finish tab. With woodshop panels, the exterior is named by what's left: **Sailcloth & Back**, **Sailcloth & Center**, or just **Sailcloth** when every panel is woodshop. The client proof names woodshop components by their panels, `Left & Right: CMRB Breeze`, or `Board` on a single panel. Sailcloth reveal is 1" or more. A single panel has no spine, so it has no sailcloth or reveal.
- **Suggestions:** Bindery Proofing's combobox (`import/combobox.js`, copied as is). Typing something that isn't on the list is allowed and flagged.

## Features and Components

A feature is a combination of inserts, materials and hardware, so everything it's made of is defined on its card, once. **Components** is a second view of the same values, not a second place to enter them.

- **Features:** Binding, Decoration and Interior features. Corners, Tabs and Slide Pocket have a row per panel. The other bindings hold inserts for the whole cover and have one insert size.
- **Components:** every material and hardware item, grouped by Artwork View, then by feature. Each row reads Function, value, count; **Function** is the label of the field it was defined in. Empty ones say "Not set". Editing a row edits that field. It's built by `CoverComponents.list()`; nothing is stored for it.
- **Applies to:** worked out from where the decoration is (`settleMaterial()`). It can be changed beside its Artwork View.
- **Artwork View:** a new decoration starts on the front of the exterior; drag it on the drawing to move it, and its view follows (`viewPlaces()`, `viewAt()`). Picking a view puts it on that view's first panel. Everything else gets a view automatically (the exterior goes to the proof's Exterior, else Cover, else Front; the rest to Interior) and can be moved on its card or in Components.

| Binding | Insert | Hardware |
| --- | --- | --- |
| Corners, Tabs | One per panel, plus carriers with their own size and insert count (multiples of 2: a carrier holds two, and a panel takes up to three) | None in inventory yet: size and wrap are fields |
| Slide Pocket | Folded size per panel, no carriers | — |
| Menu Cord | Always folded | Cord; eyelets for barb ends only |
| Screwposts | Flat or folded | Floating, mechanism or bracket; color and size. A mechanism or bracket also needs a material |
| Ring Binder | Flat | Ring type (the card's title), size and color; the insert height picks the short or long ring |
| Clips | Flat | Color |
| Bands | Flat or folded | Width and color, 2 per cover to start |
| Other | Flat or folded | Any catalog without its own card (snaps, magnets, coils…) |

- **Interior features** (Angled, Flat and CC Pocket, CC Slit, Pen Loop) go on a wrapped or Lexide panel, as many of each as needed (check presenters often have two CC slits), added on its card or on the drawing. Each has a material except the CC slit; a pen loop starts as Elastic. A panel holds one type at a time (no corners over a slide pocket), and corners and tabs can't be mixed on one cover: changing one panel changes the others.
- **Hardware** that isn't part of a binding: a button per catalog in inventory's Hardware library that isn't already a binding. Custom hardware has a name, a count and ordering info. The card's fields are that catalog's attributes, so new ones show up without a code change (`CoverComponents.specFields()`). An Other binding uses the same fields.
- Each hardware pick only lists what exists with the picks before it. A choice with one possibility left fills itself in.
- Checks: made for a different insert height, over capacity, not stocked in-house, material not in the library.
- Part numbers aren't shown anywhere (this is the creative view).

## Output rules

| | Client proof | Construction sheet |
| --- | --- | --- |
| Material | Customer Facing Name (sheet), e.g. `Majilite (#50)` | Internal name: `Bookcloth — Majilite Attache Copper (#50)` |
| Hardware | What it is, with no specs: `Ring binder holds Multiple 8 x 10`, `(4) Magnets` | The Components table: item, function, count |
| Inserts | `Corners hold (6) 8.5 x 11`: matching panels count together, and so do inserts in carriers of the same size. Other carrier sizes follow: `+ (4) 5.5 x 8.5 in carriers`. Panels that differ get their own line, `Front: Corners hold (1) 8.5 x 11`. Cords, rings and screwposts hold `Multiple`; folded inserts give both sizes | Per panel, with carriers and offsets |
| Decoration | `Deboss with Foil (Gold)`, `Color Print`, `Engrave`; the view in front when the box doesn't say it, `Front: Engrave` | Type, material, view, size and place (a place prints without a size too) |
| Interior | `Panels:` and `Corners:` always listed. The center or liner only when it isn't the cover's own material | Every part |
| Notes | Proof notes, under their feature | Construction sheet notes, by feature, and the construction notes. Interior board sheet notes print there |
| Art scale | One shared %: the largest that fits, rounded down to 5%, never above 100% | Production art: images share a page only if they all fit at 100%. Otherwise each gets its own page, turned whichever way shows it largest, at the largest 5% step that fits (highlighted when under 100%) |

## Hardware data: from inventory

`cover-components.js` reads the **Hardware** library in `shared/prototype/data/inventory-*.csv` (one catalog per tab of the hardware spreadsheet). Hardware needs more than Core's product line / family / color, so each catalog defines its own attributes: see `shared/prototype/data/README.md`. The old `data/hardware.csv` (made-up parts) is no longer used.

## Flagged / proposed (not confirmed)

- **CC Pocket size, 1.6 × 1.7:** from an old Photoshop library. Healey to confirm (`CC_POCKET` in cover-geometry.js).
- Pocket starting heights: Angled Pocket in the proportions of its SVG, Flat Pocket 4" (`ANGLED`, `FLAT_POCKET` in cover-geometry.js).
- Offsets for clips, bands and other (`BINDINGS` in cover-geometry.js): 1/4" placeholders.
- Corner size 1¼" and tab height 1" in the drawing (carried over from the Cover Visualizer).
- CSS that may go shared at handoff: see `HANDOFF-DECISIONS.md`. Nothing in `shared/styles` or `shared/components` was changed.

## Copied verbatim from Bindery Proofing

`import/` (psd-import, opt-import, cmyk-convert), `vendor/` (ag-psd with its patches, lcms-wasm), `data/*.csv` snapshots and `assets/` logos. Update them by re-copying.

**Don't re-copy** `sheet-config.js`, `sheet-data.js`, `materials.csv`, `Wood.csv` or `Wood Finish.csv`: this tool has its own Google Sheet now, with a Woodshop Component column and the Wood and Wood Finish tabs.

## Not built yet

- Saving and reopening: comes with the move into Platinum, so nothing is embedded in the PDFs
- Folder link / "art changed" flags, the image label grip (multiple labels per image), and the page-color gradient
- Drag to reorder options, panel parts or rows
- Platinum hydrating the MCS, and the MCS feeding the Bindery Calculator
