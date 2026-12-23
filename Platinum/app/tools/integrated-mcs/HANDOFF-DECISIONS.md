# Integrated MCS: handoff decisions

Running list of decisions to make when this prototype goes to handoff. Until then, every style stays local to `integrated-mcs.css` and nothing in `shared/` or Platinum Core is changed.

## CSS: local copies and candidates for shared

| # | What | Where it lives now | Also used by | Decision needed |
| --- | --- | --- | --- | --- |
| 1 | Aside tabs: `.detail-edit-tabs`, `.detail-edit-tab`, `.detail-edit-tabs--flush` | Copied into `integrated-mcs.css` with the same class names, tokenized. `padding-bottom: 18px` on the active tab has no token. | Job page Edit Job Detail aside (`job-detail-management.component.css`, `job-management-page.css`), `create-new-job/detail-edit-modal.css`, users-access, rollout manager | Move into shared (`tabs.css`?) or make it an Angular component? Add a token for 18px, or snap it to `--scale-400` / `--scale-500`? |
| 4 | Empty prompt: `.mcs-empty` | `integrated-mcs.css` | Job page `.detail-empty-prompt` | Share as one class? |
| 5 | Editor table: `.mcs-table` (+ `--hardware`, `--readout`) | `integrated-mcs.css` | No shared table class exists | Add a shared data-table class? |
| 6 | Info callout: `.mcs-callout--info` | `integrated-mcs.css` | `callouts.css` only has `--warning` | Add `.callout--info` to shared? |
| 7 | Button reset for `.text-link` on a `<button>`: `.mcs-link-btn` | `integrated-mcs.css` | `.text-link` (buttons.css) has no reset, so on a button it keeps the browser's chrome | Fix `.text-link` in shared? |
| 8a | Save split button: `.mcs-split` (MCS) and `.job-mcs-save` (job page) | `integrated-mcs.css`, `job-management-page.css`: the same build twice | Bindery Proofing's `.split-button` | One shared split button (class or menu component) |
| 8b | Non-dimming flyout: `.aside-overlay.mcs-flyout` | `integrated-mcs.css` (over Core's side-flyout.css) | Core `<aside-flyout>` always dims | Add a "no backdrop" input to `<aside-flyout>`? |
| 8e | Segmented toggle: `.seg-toggle` / `.seg-toggle-btn` | Copied into `integrated-mcs.css`, tokenized; `14px` side padding has no token | Core's interior boards tool (component CSS) | Move to shared `forms.css`? Token for 14px, or snap to `--scale-400`? |
| 8c | Link field / chain button: `.mcs-link-input`, `.mcs-link-btn`, `.mcs-link-row` | `integrated-mcs.css` | Cover Visualizer's chain buttons (its own CSS) | Share one linked-field pattern? |
| 8d | Binding card: `.mcs-binding-card`, `.mcs-binding-grid` | `integrated-mcs.css` | none yet | Angular component? (it has logic: linking, carriers, hardware) |
| 8f | Button group: `.btn-group` / `.btn-group-option` / `.btn-group-input` (panel count: 1, 2, 3, Gatefold, Custom) | Copied into `integrated-mcs.css` with the same class names, tokenized; `.btn-group-input` is new (the Custom number) | Bindery Calculator (`components/shared-inputs.css`, and again in `cover-visualizer.css`) | Move to shared? The MCS now has two single-select patterns (this and `.seg-toggle`): pick one? |
| 8g | Where? dropdown: `.mcs-where` (native `<details>` with panel checkboxes) | `integrated-mcs.css` | No shared multi-select dropdown exists | Shared multi-select component? |
| 8h | `.mcs-add-buttons` / `.mcs-add-button` (was `.mcs-binding-adds`) | `integrated-mcs.css`; used for bindings and interior features | — | Share with any "+ add" button row |
| 8 | Drop zone: `.mcs-dropzone` | `integrated-mcs.css` | Bindery Proofing has its own | Shared file-drop class, or the file uploader component? |
| 9 | Output pages (`.proof-page`, `.sheet-page`, `.board-sheet`, `.cover-drawing`) | `integrated-mcs.css`, in print units (in/pt) and some primitives | n/a: print documents | Stay CSS-printed, or move to the PDFRenderer (QuestPDF) like the interior board sheet? |
| 10 | Interior board sheet colors `#F1F1F1`, `#ADADAD`, `#C0C0C0` | Raw hex in `.board-sheet*` | Copied from `BinderyInteriorBoardDocument.cs` constants | Map them to titanium tokens (closest: 100 / 700 / 600) or keep matching the PDF exactly? |

## Data and behavior

| # | What | Current prototype behavior | Decision needed |
| --- | --- | --- | --- |
| 11 | Interior board sheet source | Built in the browser from the option spec, following `BinderyInteriorBoardDocument.cs` | Should the MCS hydrate `BinderyInteriorBoardModel` and let PDFRenderer render it, rather than printing its own copy? |
| 12 | Job detail # and order quantity | Typed in Edit Job Information | Come from the Platinum job detail? Does one MCS (with its options) map to one job detail? |
| 13 | Board quantities (count × order quantity) on the interior board sheet | Calculated, because Core's sheet does | Confirm this counts as a production count, not material figuring. This tool doesn't figure materials. |
| 13a | Center gap | Fixed at ¾" (production control), no input. Only spaces the drawing; no overall cover width or gap is shown or printed, since creative doesn't set the spine | Confirm |
| 14 | Board type (Black Lexide / White Board / Wrapped Board) | One per Interior Boards card, so one interior board sheet per option | Confirm the list |
| 15 | Board wrap and tab/corner wrap | Fields on the Interior Boards card (wireframe). Tab/corner wrap "Regular Black" = the stock part; anything else = the wrapped part + that material. | Confirm |
| 16 | Tab/corner size | Free text with suggestions from hardware.csv ("Standard", "Large", both invented) | Which values are real? |
| 17 | Materials no longer per panel | Panel column removed. Materials apply to the whole option. | Does bindery ever need panel-specific materials on the sheet? |
| 20 | One insert size per panel per binding | The MCS allowed several insert sizes per binding; the wireframe has one row per panel (+ carriers) | Enough? |
| 21 | Carriers | Own size, count and offsets, no link icons; on the interior board sheet they use their own size (Core reuses the board's) | Confirm carriers can differ from the board |
| 22 | Identical board sizes on the interior board sheet | Panels with the same size share one SIZE line; counts add up | Confirm, or one line per panel? |
| 23 | Hardware quantities | Dropped (counting hardware per cover reads as figuring) | Does the construction sheet need them? |
| 24 | Panels with no binding | Match the widest board (bound or typed) | Right for check presenter backs and similar? |
| 25 | One card per binding type | A binding type can be added once per option | Ever two of the same (e.g. two ring sizes)? |
| 26 | Job page header on the Construction tab | Save split button becomes the main action; Print Ticket becomes secondary | Confirm the header behavior |
| 27 | Stage-based Save | Proof → client proof; Prototype → construction sheet + production art; Production → construction sheet + interior boards + production art | Confirm the sets, and whether Proof should also offer the construction sheet by default |
| 28 | Reveal edge (Exposed / Closed / Flush) | Kept from the MCS, one set per option | Per panel? Still needed? |
| 29 | Option name + Product removed | Options are "Option 1, 2…"; no product select, so the "Apply standard check presenter" shortcut is gone (the code is still there) | How should check presenters be set up now? |
| 31 | `.btn-add-sub` redefined by `create-new-job/detail-edit-modal.css` | That page stylesheet overrides the shared class (full width) for the whole job page; the MCS pins its own buttons back | Remove the override from detail-edit-modal.css? (drift from the shared class) |
| 32 | Job page Construction tab | The MCS workspace is included straight into the page (no iframe), so its flyout covers the whole screen | Angular: the IntegratedMcs component in the tab |
| 30 | Preview | Client proof and production art only; the construction sheet and interior board sheet are save-only | Need a preview for those? |
| 18 | Hardware part numbers | Ring parts from the ring spec sheet; all others invented. | Real catalog, and whether colors have their own part numbers |
| 19 | Proposed offsets | Clips, bands, other offsets 1/4". Gatefold: flaps add up to exactly the center width (no clearance where they meet) | Confirm with bindery |
| 33 | Custom panel count | Any number from 1 to 12; 4+ panels are labelled Panel 1, Panel 2…; gatefold only with 3 | Max panel count? Names for 4+ panels? |
| 34 | Interior features | Option-level list (Angled pocket, Flat pocket, CC pocket, CC slot, Pen loop), each once, with the panels it goes on; a feature with no panel is a warning. Per-panel interior type moved to its own "Panel interiors" section | Confirm the feature list; can a feature appear twice (e.g. two pen loops)? |
| 35 | Job page Construction panel height | Sized to the visible scroll area (`container-type: size` on `.app-content-body` while the tab shows, panel `100cqh`) in `job-management-page.css` | Angular: same idea, or a fixed layout for the tab |
| 36 | Decoration | Built as in the MCS: + Deboss / Emboss / Diecut Window / Laser-Cut / Engrave / Color Print / Other, as many of each as needed, each with the MCS fields. Each picks an artwork layer (an image on the proof) and the material it applies to (needed for the proof's Exterior / Interior boxes) | Is "artwork layer" the right name? Should a decoration be allowed on several layers? |
| 37 | Panel interior type (Liner / Lexide / Wrapped) | Removed from the editor; every panel stays "Liner only" unless it has interior boards | Where does this get set now, if anywhere? |
| 38 | Stage lives on the preview | The Proof / Prototype / Production toggle sits above the preview and picks what it shows: the same pages Save makes for that stage (current option only) | Confirm |
| 39 | Proof images (as in Bindery Proofing) | Label above, "Shown at" below; labels typed on the preview; Add label puts more labels on one image (dragged sideways); drag the grip to reorder. Every label is an artwork layer for Decoration. `import/sortable.js` is a copy of Bindery Proofing's | Angular: CDK drag-drop for the reorder |
| 40 | Proof artwork settings live on the preview | No Artwork tab in the flyout. Page (17 × 11 / 11 × 17), image layout, page color and Add artwork sit above the preview; files can be dropped anywhere on the preview. They apply right away (outside the flyout's Done / Cancel) | Confirm; should these be undoable? |
| 41 | No part numbers in the UI | Creative view: part numbers removed from the binding card, warnings and construction sheet. Hardware still resolves to a row in hardware.csv; warnings use the customer-facing name | Does the bindery/Bindery Calculator need the part number passed along behind the scenes? |
| 42 | Typed panel sizes | Panel widths and overall height can be typed on the Construction tab's drawing. Insert + offsets become a minimum check (warning only, bigger is fine), and the construction sheet prints the offset the typed size leaves | Should an oversized panel warn too? Does the Bindery Calculator take a typed board size, or only insert + offsets? |
| 43 | No read-only view | The spec column is gone; the output pages are the summary. Its flags moved to a count on the option card | Confirm |
