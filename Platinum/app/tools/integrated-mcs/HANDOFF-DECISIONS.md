# Integrated MCS: handoff decisions

Running list of decisions to make when this prototype goes to handoff. Until then, every style stays local to `integrated-mcs.css` and nothing in `shared/` or Platinum Core is changed.

## CSS: local copies and candidates for shared

| # | What | Where it lives now | Also used by | Decision needed |
| --- | --- | --- | --- | --- |
| 1 | Aside tabs: `.detail-edit-tabs`, `.detail-edit-tab`, `.detail-edit-tabs--flush` | Copied into `integrated-mcs.css` with the same class names, tokenized. `padding-bottom: 18px` on the active tab has no token. | Job page Edit Job Detail aside (`job-detail-management.component.css`, `job-management-page.css`), `create-new-job/detail-edit-modal.css`, users-access, rollout manager | Move into shared (`tabs.css`?) or make it an Angular component? Add a token for 18px, or snap it to `--scale-400` / `--scale-500`? |
| 4 | Empty prompt: `.mcs-empty` | `integrated-mcs.css` | Job page `.detail-empty-prompt` | Share as one class? |
| 5 | Parts list: `.mcs-parts` | `integrated-mcs.css` | Label, value and count rows whose fields look like text until hovered or focused. Nothing shared does this | Add as a shared pattern? |
| 6 | Info callout: `.mcs-callout--info` | `integrated-mcs.css` | `callouts.css` only has `--warning` | Add `.callout--info` to shared? |
| 7 | Button reset for `.text-link` on a `<button>`: `.mcs-link-btn` | `integrated-mcs.css` | `.text-link` (buttons.css) has no reset, so on a button it keeps the browser's chrome | Fix `.text-link` in shared? |
| 8a | Save split button: `.mcs-split` | `integrated-mcs.css` | Bindery Proofing's `.split-button` | One shared split button (class or menu component) |
| 8b | Edit panel: `.mcs-editor` | Always open beside the preview (it was a non-dimming flyout); edits apply live, with no Done / Cancel | — | Is there a need for undo, or a saved / unsaved state? |
| 8e | Segmented toggle: `.seg-toggle` / `.seg-toggle-btn` / `.seg-toggle--lg` | Core's class names with a new look from Bindery Proofing: gray tray, selected choice raised in white. Scoped to the tool, because the job page still loads the old look under the same names (`detail-edit-modal.css`). `6px` radius and `14px` text have no token | Core's interior boards tool (component CSS) | Replace Core's look everywhere? Add a small shadow token for the raised choice? |
| 8d | Binding card: `.mcs-binding-card`, `.mcs-binding-grid` | `integrated-mcs.css` | none yet | Angular component? (it has logic: carriers, hardware) |
| 8f | Toggle with a Custom number: `.mcs-seg-custom` (panel count, eyelet count) | `.seg-toggle` with a `.form-input` beside it; replaces the copied `.btn-group` | Bindery Calculator still uses `.btn-group` | Move the Bindery Calculator to this too? |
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
| 14 | Board type (Black Lexide / White Board / Wrapped Board) | One per option, on its Corners or Tabs card, so one interior board sheet | Confirm the list |
| 15 | Board wrap and tab/corner wrap | Fields on the Corners and Tabs cards. "Regular Black" is the stock wrap; anything else is a library material | Confirm |
| 16 | Tab/corner size | Free text with suggestions ("Standard", "Large", both invented). Corners and tabs aren't in the hardware spreadsheet | Which values are real? Should corners and tabs be in inventory? |
| 20 | Insert sizes | Corners, tabs and slide pockets: one per panel. Every other binding: one for the whole cover | Enough? |
| 21 | Carriers | Own size and count, no offsets; on the interior board sheet they use their own size (Core reuses the board's) | Confirm carriers can differ from the board |
| 22 | Identical board sizes on the interior board sheet | Panels with the same size share one SIZE line; counts add up | Confirm, or one line per panel? |
| 23 | Hardware quantities | Per cover (eyelets, screwposts, binders, bands), as entered; not multiplied by the order | Confirm this isn't figuring |
| 24 | Panels with no binding | Match the widest board (bound or typed) | Right for check presenter backs and similar? |
| 25 | One card per binding type | A binding type can be added once per option | Ever two of the same (e.g. two ring sizes)? |
| 26 | Job page header | Unchanged: Print Ticket stays the main action; Save is inside the Construction aside | Confirm |
| 27 | Stage-based Save | Proof → client proof; Prototype → construction sheet + production art; Production → construction sheet + interior boards + production art | Confirm the sets, and whether Proof should also offer the construction sheet by default |
| 28 | Reveal edge (Exposed / Closed / Flush) | Kept from the MCS, one set per option | Per panel? Still needed? |
| 29 | Option name + Product removed | Options are "Option 1, 2…"; no product select and no check presenter shortcut (code removed) | How should check presenters be set up now? |
| 31 | `.btn-add-sub` redefined by `create-new-job/detail-edit-modal.css` | That page stylesheet overrides the shared class (full width) for the whole job page; the MCS pins its own buttons back | Remove the override from detail-edit-modal.css? (drift from the shared class) |
| 32 | Job page Construction aside | The MCS workspace is included straight into a full page aside (#57), no iframe | Angular: the IntegratedMcs component in the aside |
| 30 | Preview | Client proof and production art only; the construction sheet and interior board sheet are save-only | Need a preview for those? |
| 18 | Hardware part numbers | From the hardware spreadsheet, in inventory only. Each ring finish shares one part number | Do colors have their own part numbers? |
| 19 | Proposed offsets | Clips, bands, other offsets 1/4". Gatefold: flaps add up to exactly the center width (no clearance where they meet) | Confirm with bindery |
| 33 | Custom panel count | Any number from 1 to 12; 4+ panels are labelled Panel 1, Panel 2…; gatefold only with 3 | Max panel count? Names for 4+ panels? |
| 34 | Interior features | Only on wrapped and Lexide panels: Angled Pocket, Flat Pocket, CC Pocket, CC Slit, Pen Loop, as many of each as needed (confirmed). Pen loop is elastic unless a material is picked | Can a pen loop go on other panels? |
| 35 | Job page Construction panel height | Sized to the visible scroll area (`container-type: size` on `.app-content-body` while the tab shows, panel `100cqh`) in `job-management-page.css` | Angular: same idea, or a fixed layout for the tab |
| 36 | Decoration | Built as in the MCS: + Deboss / Emboss / Diecut Window / Laser-Cut / Engrave / Color Print / Other, as many of each as needed, each with the MCS fields. Each picks an Artwork View (an image on the proof) and the material it applies to (needed for the proof's Exterior / Interior boxes) | Is "Artwork View" the right name? Should a decoration be allowed on several layers? |
| 37 | What's on a panel | One type per panel (confirmed), picked on the drawing or on Features. The liner is one material for the whole cover | — |
| 38 | Stage lives on the preview | The Proof / Prototype / Production toggle sits above the preview and picks what it shows: the same pages Save makes for that stage (current option only) | Confirm |
| 39 | Proof images (as in Bindery Proofing) | Label above, "Shown at" below; labels typed on the preview; Add label puts more labels on one image (dragged sideways); drag the grip to reorder. Every label is an Artwork View for Decoration. `import/sortable.js` is a copy of Bindery Proofing's | Angular: CDK drag-drop for the reorder |
| 40 | Proof artwork settings live on the preview | No Artwork tab in the edit panel. Page (17 × 11 / 11 × 17), image layout, page color and Add artwork sit above the preview; files can be dropped anywhere on the preview. They apply right away | Confirm; should these be undoable? |
| 41 | No part numbers in the UI | Creative view. Hardware still resolves to an inventory item behind the scenes | Does the bindery/Bindery Calculator need the part number passed along? |
| 42 | Typed panel sizes | Panel widths and overall height can be typed on the Construction tab's drawing. Insert + offsets become a minimum check (warning only, bigger is fine), and the construction sheet prints the offset the typed size leaves | Should an oversized panel warn too? Does the Bindery Calculator take a typed board size, or only insert + offsets? |
| 43 | No read-only view | The spec column is gone; the output pages are the summary. Its flags moved to a count on the option card | Confirm |
| 44 | Inventory attributes per catalog | `inventory-catalog-attributes` and `inventory-item-attributes` are prototype-only; Core's InventoryItem has product line, family and color | How should Core store attributes that differ by catalog? |
| 45 | Components are computed | Each row points at the field it came from; nothing is saved for the table | Does the Bindery Calculator read this list as its materials + hardware input? |
| 46 | Artwork View on every feature | Automatic until someone turns Artwork View on for a card | Confirm the automatic labels |
| 47 | Material names as free text | Typing a name that isn't in the library is allowed and flagged | Require a library match? |
| 48 | Combobox: `.combobox*` | Copied from Bindery Proofing (`import/combobox.js`), styled with Platinum tokens in `integrated-mcs.css` | Shared typeahead component? |
| 49 | Corners and tabs on one cover | Not allowed for now: switching one panel switches the others and keeps the settings | Allow mixing later? |
| 50 | Page color: 12 set styles | Cool, warm or accent, each light, medium, dark or a photo backdrop gradient; replaces the free color picker. All Platinum colors except Accent, medium (`#c6dadf`), which has no token | Add a token for it? Confirm the names |
| 51 | Mockup polish always on | Cast shadow and sheen from Bindery Proofing on the client proof, with no Polished / Flat toggle. Production art stays flat | Confirm |
| 52 | Print-size art in saved PDFs | `print-images.js`: art goes into the PDF as JPEGs at 200 ppi (Bindery Proofing uses 300; 200 is less than half the size), with the page color filled in behind transparent art | Fine for production art too? |
| 53 | Panels have two sides | Interior and exterior (front and back on a single panel), each with its own boards, pockets or panel. Corners and tabs on a single panel start on both sides | Does the Bindery Calculator need to know which side a board is on? |
| 54 | Center and liner worked out from the panels | The field's name follows what's on the panels. A cover with both can give the center its own material (rare); blank means same as the liner | Decided |
| 55 | Liner offset with a cover binding | A menu cord's insert keeps the Bindery Calculator's 1/2" V offset; the center or liner stays at 1/4", since the insert isn't attached to the panel | Decided |
| 56 | Wrapped / Lexide panel size and offsets | Own size per panel, one pair of offsets per cover shared with the center or liner | Does the Bindery Calculator take a panel size, or work it out? |
| 57 | Full page aside: `.aside-overlay--full` | Variation of `<aside-flyout>` in `job-management-page.css`: slides up from the bottom, covers everything but the sidebar. Replaces the job page's Construction tab | Add as an `<aside-flyout>` variant? |
| 58 | Drawing lives in the preview | Mechanical / Client proof toggle in the Proof stage only. Edits on the drawing apply right away, like the proof settings | Should the other stages show the mechanical too? |
| 59 | Non-standard configuration | Worked out per option: a diecut panel, less than the minimum space around an insert, Other binding, custom hardware, a decoration that crosses the spine. Offsets can't be edited, so a bigger panel never triggers it | Settle the conditions |
| 60 | Loose hardware | A button per catalog in the Hardware library; the card's fields are the catalog's attributes, each narrowed by the picks before it | Does it need a panel, like decorations? |
| 61 | Decoration size and place | Drawn on the cover, in inches from the top and the outer edge (away from the spine) of the panel or spine under its middle, or of the wrapped / Lexide panel there; blank = centered. Can sit on or cross a spine. Replaces the diecut window's Size field | The spine is drawn at a fixed 3/4": a decoration that crosses it makes the configuration non-standard for now. A common production issue this tool should help solve later |
| 62 | Interior features drawn to size | Pockets, CC slit, CC pocket and pen loop, measured from their wrapped / Lexide panel (`featureBox()`) | Confirm the CC Pocket size (1.6 × 1.7) and the pockets' starting heights |
| 63 | Lead time tier | Estimated per option with the lead time calculator's rules, copied into `lead-time-tier.js`. Only material availability is missing. 4C Litho is added to the material list in code, since the sheet doesn't have it | Where should the rules live so there's one copy? Is an emboss full Metal Shop (Tier 3) or like a tip-in (Tier 2)? Add 4C Litho to the sheet? |
| 64 | Sewing decoration | Size, place, file and thread color, drawn as a box like the others | How should sewing be drawn? |
| 65 | Start from another job's spec | Not built. Jobs for one customer often share a look (three Limoncello covers, four Bay Gardens) | Copy a spec from another job? Tie it to Linked Jobs? |
| 66 | More cover types | Not built. The tool only understands covers made of rigid panels. Example: job 413388, a floppy leather cover with 1/8" panel offsets, which this tool would call non-standard. The Bindery Calculator doesn't need to figure these | How to add floppy leather, sandwich style, married, diecut boards for placemats, etc. |
| 67 | Wording | The same part has several names, and the same word means several parts. "Board" can be a single panel menu, a woodshop component, an interior board or Davey board. A bracket is a type of screwpost mechanism | Audit the wording with the creative and production teams, and use plain language throughout |
| 68 | Woodshop materials and wood finishes | From the material sheet: its Woodshop Component column picks what's suggested for a component, and the Wood Finish tab lists the finishes. Only wood has a finish | A custom paint's color is typed into the finish. Does it need its own field? |
| 69 | 4C Litho printed on | One field per cover, shown when anything is 4C Litho | Ever two different ones on a cover? |
| 70 | Options that differ by a spec or two | Copy to other options, a section at a time, instead of linked variants: nothing changes on an option you aren't looking at. Each option keeps its own colors and materials unless told otherwise | Is there a need for undo after a copy? |
| 71 | Inserts per carrier | A carrier holds two inserts (confirmed), so its field is an insert count in multiples of 2. One entry per panel, up to 6 inserts (three carriers; to confirm). The interior board sheet still counts carriers | Decided |
| 72 | Linked fields (chain buttons) | Back, on by default: one row sets every place it names, and unlinking splits it into a row each. Replaces the version that was removed. | Should relinking warn when the values differ? It takes the first one's |
| 73 | More than one exterior material ("+ Add material") | Placeholder: each material picks a fixed area (Front, Back, Sailcloth…), and the list doesn't follow the panels on a 3 panel cover | Probably not as simple as picking a panel. It may need its own controls, similar to decoration (placed and sized on the drawing). It happens, but not often: no examples found yet on the creative team's Trello boards. Walk through it at handoff, ideally with a real job |
| 74 | Decoration artwork files | The size and place are read from the art and its artboard, one decoration per file (each goes to a different vendor or shop). The browser reads the file; nothing is stored. The drawing shows the art in magenta (#D6006E, no token) for position only | Where should the file live in Platinum? Should the tool also send it to the vendor or shop? |
| 75 | Card buttons: `.mcs-icon-toggle`, `.mcs-note-menu` | `integrated-mcs.css`. An active note button uses `--datacolor-lemon-00` / `-01`; an active Artwork View uses `--datacolor-grape-00` / `-01` | Share the button? |
| 76 | Notes per feature | On any card, for the client proof, construction sheet or interior board sheet. Replaces Special instructions and Color Print's Information. An interior board sheet note on another card prints with that card's name on every board sheet | Confirm where each one prints |
| 77 | Vertical fold and custom flat size on the cover | Print on the construction sheet only. The drawing opens sideways either way | Draw a vertical fold with its panels stacked |
| 78 | Interior board sheets when corners are unlinked | One sheet for each combination of board type, board wrap, corner size and corner wrap. A carrier's corners can differ from its panel's; its board can't | Confirm with the bindery |
