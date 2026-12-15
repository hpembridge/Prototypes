# Bindery Proofing

HTML/CSS/JS tool for building 17 × 11 bindery proofs. Each **option** is one page: the artwork on top (dropped in as PSDs) and a full-width footer that describes the option (materials, inserts, decorations, features). Each page saves as its own PDF. The layout follows the creative team's examples ("Updated Digital Rendering").

## Run it

```bash
python3 -m http.server
# open http://localhost:8000
```

It has to be served over http, because the dropdown lists are fetched (a `file://` page can't do that).

### Styles

This isn't a Platinum tool, so it doesn't use the PL-shared design tokens or sidebar. Its styles live in `bindery-proofing.css` alone. The values come from Tailwind's scales and are defined as custom properties at the top of that file. Icons use the Font Awesome kit, and the font is Inter from Google Fonts.

## Using it

- **Job details (above the canvas):** Job Number, Management Group, Property Name and Job Name. They apply to every page and print in the running header. **Link folder** starts the row and the **Save Proof** split button ends it.
- **Top bar:** Page color, Polished / Flat (the shadow and sheen on the art; Flat by default, remembered in this browser, and the PDF follows it), Designer (remembered in this browser) and Settings.
- **Pages (left):** one page per option. Click a page to show it. Use **+** to add a page, the hover buttons to duplicate or delete it, and the grip to drag pages into a new order. Options are renumbered to match.
- **Canvas (middle):** the selected page, scaled to fit the window.
  - **17 × 11 / 11 × 17** (canvas toolbar) sets that option's page to landscape or portrait. Each option has its own, so one PDF can mix both (11 × 17 suits tall, skinny menus with a short footer).
  - **Side by side / Stacked** (canvas toolbar, next to the page size) lays that option's images out left to right or top to bottom, e.g. Stacked for a book that opens vertically. Each option has its own, and it's saved in the PDF. When stacked, the heights add up, so images usually show at a smaller %.
  - Drop PSD files onto it, or use **Add images**. PNG and JPG work too.
  - All images on a page are scaled by the same amount, so they keep their real proportions. Each one is labeled "Shown at X%".
  - The % is a tidy number at or below the largest that fits above the footer (never above 100%): rounded down to a multiple of 5. For example, if 58% fits it uses 55%; if 38% fits it uses 35%.
  - Click an image's label (Cover, Interior…) to rename it: type, or pick from the suggestions (the `location_labels` tab). It defaults to the file name. Labels are centered over the image, except on an image with extra labels, where the first label stays at the left edge.
  - Each image gets a little polish: a soft cast shadow falling to its lower left, and a sheen over the art (a touch lighter at the top, darker at the bottom). Both follow the art's shape, so a round coaster casts a round shadow and transparent corners stay clean. Turn both off with **Flat** in the top bar. The shadow is the art's outline squashed onto the "floor", slanted left, faded and blurred; it sits under the image and only the part outside shows, so the printed size and "Shown at X%" don't change. Shadow: `.proof-image__shadow` (length, slant and darkness are custom properties at the top of the rule); sheen: `.proof-image__sheen`, with the same gradient stops as `SHEEN_STOPS` in `print-images.js`, which paints the sheen into the PDF's copy of the art.
  - Hover an image to drag it into a new order or remove it.
  - **Add label** (hover an image) adds another label to the same image, for files that hold more than one part (Exterior and Interior side by side). It works like another image: it gets its own location form in the drawer and its own footer box. Drag its grip left or right to place it over its part of the art (or focus the grip and use the arrow keys: 1% a step, Shift for 10%). Its ✕ removes the label and its specs. Labels are kept inside the image's width, and their forms and footer boxes follow them left to right. The labels, and where they sit, are saved in the PDF and come back when the image does.
- **Running header:** the job info prints in one line across the top of every page, plus "Option N" on the right when there's more than one option.
- **Footer:** fills in live. One box per image (location) that has specs, with the image's label above it (EXTERIOR, INTERIOR…) and Material, Inserts, Decoration and Other columns inside, split by thin rules (empty columns and boxes are left out). Boxes sit side by side and wrap to a new row when there's no room. **Page color** in the top bar sets the background of the whole page (art area and footer); white by default. Check **Gradient** to pick a second color: the page color holds to 60% of the way down (`--proof-fade-start`), then fades to it at the bottom, like a floor. The footer's text and logo then follow the bottom color, and the contrast check covers both. A gray behind very dark art keeps it from looking darker than it is. Text, rules and the logo turn black or white, whichever has more contrast with the color (WCAG contrast ratio). If even that is below 7:1 (WCAG AAA; mid grays and saturated mid-tones), a warning next to the picker shows the ratio, since the footer text is small. The PDF uses the same color, including behind transparent art.
- **Edit option** (or hover the footer and click **Edit**) opens that option's specs in a drawer on the right, so the page stays in view. Each image gets its own set of specs there. See [The option editor](#the-option-editor).
- **Save Proof** (at the end of the job details): saves every option as one multi-page PDF, one page per option (17 × 11 or 11 × 17) in Pages-panel order, with no margins. It uses the print dialog like the MCS does: choose **Save as PDF**. The file name is filled in as `<job number> Rendering`. To keep the PDF small enough to email (under 20 MB), the art in the PDF is a JPEG resampled to 300 ppi at its printed size (`print-images.js`; `PRINT_PPI` and `JPEG_QUALITY` are at the top). Only the pixels change, so the printed size and "Shown at X%" stay exact. The art on screen is left at full resolution.
- **Save Production Art** (the arrow next to Save Proof): one page per option that has images, with the running header and the labeled images (and their "Shown at X%"), no footer and no mockup polish, always on a white background (whatever the Page color). If the first image has to be scaled down, its "Shown at X%" is bold on a yellow highlight. The file name is `<job number> Production Art`. For each option:
  - If every image fits on one page at 100% (17 × 11 or 11 × 17, side by side or stacked), that's the page.
  - Otherwise the first image prints at 100%, or as large as fits if it's bigger than the art area, and the rest are scaled together, as large as possible, into the space it leaves (beside it or below it).
  - The orientation is whichever fits the first image larger, then the rest larger.
  - If the rest would print below 80% that way (`MIN_SHARED_PCT` in `proof-page.js`), they go on a second page instead.
  - Production art doesn't embed proof data or clear the page flags; only Save Proof does.

### Image files

| File | What happens |
|---|---|
| RGB PSD (8-bit) | Added. Only the flattened preview stored in the PSD is read, so it's quick even for big files. The layer data is skipped without being read at all (see [Reading from the file server](#reading-from-the-file-server)). Its size comes from the PSD's resolution. |
| 16/32-bit PSD | Added, with a note that it's shown at 8-bit. |
| PSD saved without **Maximize Compatibility** | Not added. The file has no flattened preview, and a message says to re-save it with that option on or to export a PNG. |
| CMYK PSD (8-bit) | Added. Colors are converted to RGB with the color profile embedded in the file (see "CMYK colors" below), so they match what Photoshop shows. With no embedded profile, ag-psd's simple formula is used instead and a warning says colors may look darker than print. Transparency is kept (a PSD with no Background layer stores it as a 5th channel that Photoshop's Channels panel doesn't show), and any other extra channels are ignored. 16-bit CMYK isn't supported by ag-psd and shows its error. |
| Lab, Duotone or Multichannel PSD | Not added. ag-psd can't read them; its message is shown. |
| PNG / JPG | Added. Browsers can't read their resolution, so 300 ppi is assumed (no message). If it's different, put the resolution in the file name, e.g. `cover@150.png`. |

Images are kept only until the page is reloaded. A [linked folder](#linking-the-proofs-folder) can bring them back.

PSDs are read with **ag-psd** (MIT license, `vendor/ag-psd-31.0.3.js`). It's kept in the repo so the tool works offline and doesn't change unexpectedly. Five places are patched (search for "Bindery Proofing patch"): CMYK is added to `supportedColorModes` (ag-psd has the CMYK → RGB conversion but refused CMYK files before reaching it); CMYK files with more than 4 channels are read, skipping the extras; CMYK transparency is no longer flipped (it made those images fully transparent); `readPsd` takes a `globalAlpha` option, so transparency still works when the layer section is skipped; and the raw CMYK pixels are kept on the result (`psd.cmykImageData`) for `cmyk-convert.js`. Re-apply the patches if the file is ever updated.

### Options files (.opt) from Photoshop

For layered PSDs with live effects, `photoshop/export-options.psjs` flattens every option in Photoshop and packs them into one `.opt` file. Drop that file on the tool (or pick it with **Add images**) to get every option at once. Delete the ones you don't need in the Pages panel.

**Run it:** open the PSD, then double-click `export-options.psjs` (or **File › Scripts › Browse…** in Photoshop 2022 / 23.5 or later). It renders in a temporary copy, "… (export)", which it closes at the end, so your PSD isn't changed. When every image is done, it asks where to save the `.opt`.

**Set up the PSD** (read from the top of the Layers panel down):

- Each top-level group is an option. Its name isn't used.
- Each group inside an option is a location. Its name becomes the image's label (EXTERIOR → "Exterior" when the label list has it).
- In a group named **VARIABLE**, each layer or group is a variant, and the option is exported once per variant. With more than one VARIABLE group in an option, you get every combination.
- The option, location and VARIABLE groups are switched on for each render, whatever their eye icon says. Every other layer keeps its own visibility, so a hidden layer stays out.
- A location without a VARIABLE group is rendered once and shared by all of that option's variants.
- Each render is trimmed to its visible pixels, shadows and glows included, so it shows at its real size. It's saved as an 8-bit RGB PNG at the document's resolution.

**After reloading a saved rendering**, dropping the `.opt` back in fills that rendering's images in and keeps the specs. A newer `.opt` than the rendering raises the **Artwork updated** flag, the same as a changed PSD. The file format is described at the top of `opt-import.js`.

### CMYK colors

ag-psd's own CMYK → RGB step is a simple formula with no color profile. Rich, heavy-ink colors come out far too dark with it. So `cmyk-convert.js` redoes that step with **Little CMS**, the open-source color engine, compiled to WebAssembly (**lcms-wasm**, MIT license, `vendor/lcms-wasm-1.0.5/`): from the profile embedded in the PSD to sRGB, relative colorimetric with black point compensation, which are Photoshop's defaults. `lcms.js` loads `lcms.wasm` from its own folder, and only the first time a CMYK file is added. The console logs the profile used, e.g. `[psd-import] cover.psd · CMYK converted with U.S. Web Coated (SWOP) v2`.

If a CMYK file has no embedded profile, or the conversion fails, the formula's version is kept and the image gets a warning. Mac Quick Look previews CMYK files without black point compensation, so they look a bit lighter there than in Photoshop and this tool.

### Reading from the file server

Most of the time spent adding a PSD from the shared server is spent waiting for the file to arrive, not processing it. A layered PSD is mostly layer data, and the tool only needs the flattened preview at the end of the file. So `readPreview()` in `psd-import.js` reads the small sections at the start, steps over the layer data using its stored length, and reads only the preview. Layered files read a fraction of their size; flattened files read about the same as before. If a file can't be read that way, the whole file is read instead (a console warning says so).

- **Timings:** each PSD logs a line to the browser console, e.g. `[psd-import] cover.psd · preview read: 48.2 MB of 210.5 MB in 1840 ms · decode 230 ms · encode 310 ms · total 2380 ms`.
- **Comparing:** add `?fullread` to the page address to read whole files the old way.

### Logo

`assets/logo-on-dark.png` and `assets/logo-on-light.png` were cropped from the example PDF as stand-ins. Swap in the real logo files (SVG preferred) with the same names, or update the two `<img>` tags in the footer.

## The option editor

One **location form** per image on the page, in the same order as the images, titled with the image's label (Cover, Interior…). Each has its own four tables and its own box in the footer. So with two images you fill in Material, Inserts, Decoration and Other twice, once for each.

- Only **Material** shows at first. **Add inserts**, **Add decoration** and **Add other** at the bottom of each form open those tables (the button goes away once its table is open). A table that has rows opens on its own, for example in a reloaded or duplicated option.
- An image with extra labels (see **Add label** above) has one form per label, in left-to-right order.
- With no images, there's one form titled **Specs** (its footer box has no label). The first image added takes it over, so specs typed before the art arrives are kept.
- Renaming an image renames its form and footer box. Dragging images reorders the forms and boxes.
- Removing an image removes its form and specs.

Each table always has one empty row at the bottom: start typing in it and a new empty row appears below. Clear every field in a row and it disappears when you leave it. There are no Add or Remove buttons. Drag a row's grip to reorder.

| Table | Columns | Prints as |
|---|---|---|
| **Material** | Name, Function | "Full Wrap: Majilite (#50)", "Front: Wood". Name suggests every material (Wood, Leather, Bookcloth…) and every Bookcloth and Rockboard entry, in one list grouped by heading: Bookcloth, then Rockboard, then the generic materials (each group shows up to 50 matches, so the generic ones are never pushed off). Whatever you pick decides the Function suggestions (that material's functions), and a Bookcloth/Rockboard entry prints its Customer Facing Name. You search by the entry's Name. A name on no list prints as typed and suggests every function. |
| **Inserts** | Binding Type, Size, Count | One size: a single line, "Corners hold (2) 4.25 x 11". More than one size: "Menu Cord holds:" with a line per size under it: "(1) 8.5 x 11 insert", "(2) 8.5 x 11 inserts", "Multiple 8.5 x 11 inserts" (or just "8.5 x 11 inserts" with no count). Binding Type narrows the Size suggestions; sizes are formatted when you leave the field (width first: `12 x 8.5 folded (17 x 12 flat)`). The folded and flat sizes aren't checked against each other, since folds vary; type the flat size when it matters, or it's left off (`8.5 x 11 folded`). Count suggests **Multiple** when the binding type has an `x` in the `variable` column. |
| **Decoration** | Name, Note | "Deboss". A Note that's a number prints as "Deboss x2" (1 is left off); any other note prints in parentheses: "Deboss (logo on front)". |
| **Other** | Name, Note | Same as Decoration. |

The Decoration and Other names are suggestions from the `features` tab; any name works.

## Data source: the Google Sheet

All suggestion lists come from the spreadsheet, so the team can edit them without touching code.

1. Share the sheet: **Anyone with the link → Viewer**.
2. Paste its ID into `sheet-config.js` → `SHEET_ID`.

A toast at the bottom of the window shows where the lists came from. It fades out when the sheet loads; warnings stay until you close them. If the sheet is unreachable, the page falls back to the CSV snapshots in `data/`.

| Tab | Columns | Notes |
|---|---|---|
| `materials` | `Material`, `Detail List`, one column per function | Put `x` where a material can be used for a function. Columns are read by name, so their order doesn't matter. `Detail List` names a tab whose entries are also Name suggestions for that material (Bookcloth → `Bookcloth`, Rockboard → `Rockboard`). |
| `Bookcloth`, `Rockboard` (any Detail List tab) | `Name`, `Customer Facing Name`, … | `Name` is what you search by; `Customer Facing Name` is what prints, exactly as written (the Name if it's blank). |
| `binding_types` | `Binding Type`, `standard`, `folded`, `variable` | `x` chooses which Size suggestions an insert row gets once its Binding Type is picked (`standard` = flat sizes, `folded` = folded sizes), and `variable` = suggest "Multiple" for its Count. |
| `features` | `Feature`, `Type` | `Type` is `Decoration` or `Other`: the suggestions for those two tables. |
| `location_labels` | `Label`, … | Optional. The image-label suggestions. Other columns aren't used. |
| `sizes` | `w`, `h`, `flat w`, `folded` (+ the `inch marks?` checkbox) | Size suggestions. The `inch marks?` checkbox turns inch marks on or off everywhere. |

## Files

| File | What it is |
|---|---|
| `index.html` | All markup, plus the `<template>`s for pages, images, the footer boxes, location forms, table rows and option cards |
| `bindery-proofing.css` | All styles, in component order |
| `proof-page.js` | Pages panel, canvas, image fitting, footer, Edit drawer, Save Proof, Save Production Art |
| `psd-import.js` | Reads PSD/PNG/JPG files and checks them |
| `opt-import.js` | Reads `.opt` options files from the Photoshop script |
| `photoshop/export-options.psjs` | Photoshop script: flattens every option into one `.opt` file |
| `cmyk-convert.js` | Converts CMYK PSDs to RGB with their color profile (Little CMS) |
| `folder-link.js` | Links the proof's art folder for this session (Chrome/Edge only) |
| `bindery-proofing.js` | The option editor: one location form per image (each with the four tables and their empty last row), the material Name list, footer content |
| `combobox.js` | Type-ahead fields |
| `size-format.js` | Parses, validates and formats sizes (W x H, folded/flat) |
| `sortable.js` | Drag & drop reordering (pages, images, table rows) |
| `saved-suggestions.js` | Remembers Management Group / Property Name in this browser + Settings |
| `sheet-config.js`, `sheet-data.js` | Google Sheet ID and loader (stands in for a real API) |
| `vendor/` | ag-psd (patched for CMYK) and lcms-wasm (Little CMS), each with its license |
| `assets/` | Footer logos |
| `data/` | CSV snapshots of the sheet |
| `proof-footer.js` | **No longer used** (the old footer-only version). Safe to delete. |

## Other behavior

- **Footer lists** with more than one line get a "- " in front of each item. The Option chip in the header only shows when there's more than one option.
- **Saved suggestions:** Management Group and Property Name remember what you type in this browser. Use the gear button to turn this off or remove entries.
- **Drag & drop:** grips on pages, images and table rows. Items stay within their own list. Grips also work with the arrow keys.

## Reloading a saved proof

Like the MCS, **Save Proof** writes the proof's data into the PDF as tiny white text on the first page, between `%%BP%%` marks. That covers the job fields, page color, and every option's orientation, image layout and location forms (each with its label, image file name and tables). PDFs saved before specs were split by image come back with one **Specs** form per option, which the first image takes over. PDFs saved with an earlier editor reload their job details and images, but not their specs; a message says so.

Location forms come back before their images do. Until an image is back on the page, its form shows "Image not added: cover.psd" and a ✕ to remove it; its specs still print. When the image comes back (from the linked folder, or dropped in by hand), the form is matched to it by file name. **Drop that PDF anywhere on the tool** to reload it. The PDF is read with pdf.js, the same version the MCS loads from cdnjs. If you already have work open, it asks before replacing it.

Images aren't stored in the PDF, because they'd make it huge. Their labels and file names are. If the job's folder is linked, the images are added back automatically (see below). Otherwise a message lists which images each option had (e.g. "Option 1: Cover, Interior") so you can drop them back in.

**Designer** is remembered in this browser and filled in automatically, like the MCS. It uses the same storage key (`mcs_designer`), so the two tools share it when they're opened from the same address.

## Linking the proof's folder

**Chrome and Edge only.** Safari and Firefox can't link a folder, so the button doesn't show there.

- **Link folder** (at the start of the job details) picks the folder with this proof's art. It isn't remembered: each proof links its own folder, and the link lasts until the page is closed or reloaded.
- Only files directly in the folder are used. Subfolders are ignored.
- With a folder linked:
  - **Reloading a PDF** adds the images back by file name, in their original order and with their labels. You can link the folder before or after dropping the PDF.
  - **↻ (Reload images)** re-reads every image on the proof from the folder, e.g. after a PSD is re-saved. Labels and order stay the same.
  - **Add images** opens the file picker in that folder.
- Browsers only give the folder's name, not its full path. The PDF stores the name, so the reload message can say which folder it was.

### Flags on the Pages panel

Each image's **last-modified date** is saved in the PDF. When the images come back from the linked folder (or ↻ re-reads them), the dates are compared:

| Flag | Means | Message above the canvas |
|---|---|---|
| Amber **\*** badge | **Art changed** since the proof was saved, so the specs may need edits. | "Artwork updated since last proof." with **Review Option N specifications** (one per option): opens that option in the Edit drawer. |
| Red **?** badge | **None of the option's files** are in the folder, so it may have been omitted. (If only some are missing, nothing is flagged.) | "Files for option N weren't found in the artwork folder." with **Remove missing option(s)**: deletes those options. |

The badges sit in the top-left corner of the page's thumbnail. Hover one to see which files.

Clicking a message's button, or its ✕, closes the message and clears that badge. **Save Proof** also clears all badges, since the new PDF is the new starting point. Dropping a missing file in by hand keeps its original label.

PDFs saved before dates were added can't be compared, so they never show the Art changed flag.
