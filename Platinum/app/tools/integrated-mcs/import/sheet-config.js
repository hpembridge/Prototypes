// ── Data source config ──
// The prototype reads its dropdown lists from a Google Sheet so the team
// can edit them without touching code.
//
// To point at the sheet:
//   1. Share the sheet as "Anyone with the link → Viewer".
//   2. Paste the ID from its URL below:
//      https://docs.google.com/spreadsheets/d/<THIS PART>/edit
//
// Leave SHEET_ID empty to use the CSV snapshots in data/ instead.

window.SHEET_CONFIG = {
  SHEET_ID: '1MrhjkwiHDAnV9QNOPLsRv26G3pDpKf8k7pXdgu8BPcQ',

  // Tab names in the sheet (and matching data/<name>.csv snapshots).
  TABS: {
    materials: 'materials',
    locationLabels: 'location_labels',     // image label suggestions (optional tab)
    bindingTypes: 'binding_types',
    features: 'features',
    sizes: 'sizes',
    woodFinish: 'Wood Finish',             // stains, paints and lacquers (optional tab)
  },
  // Detail lists (e.g. bookcloth) are loaded from whatever tab name appears
  // in the materials tab's "Detail List" column — no config needed here.
};
