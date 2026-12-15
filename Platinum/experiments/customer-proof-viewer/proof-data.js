// Shared data shape for the interactive bindery proof: what Setup configures
// and what the customer-facing viewer reads. No backend yet — each page gets
// its own copy of this array, seeded with the same sample options.

const SPEC_FIELDS = [
  { key: "material", label: "Material" },
  { key: "decoration", label: "Decoration" },
  { key: "inserts", label: "Inserts" },
  { key: "other", label: "Other" },
];

// Hotspots that sit on the book itself map to a subset of the spec fields:
// material + decoration are visible on the closed cover, inserts are shown
// on the interior board where the binding mechanism actually lives. "Other"
// has no fixed visual location, so it only ever shows in the full spec list.
const HOTSPOT_FIELD = { material: "material", foil: "decoration", binding: "inserts" };

function createOptions() {
  return [
    {
      id: 1,
      label: "Option 1",
      name: "Classic Wrap",
      geometry: { width: 50, height: 77, thickness: 2, inset: 2, gap: 8 },
      rotation: { x: -12, y: -18 },
      cover: "var(--color-ivory-300)",
      edge: "var(--color-ivory-700)",
      foil: "var(--color-gold-600)",
      material: "Full Wrap: Majilite (#50)",
      decoration: "Deboss (logo on front)",
      inserts: "Menu Cord holds: (1) 8.5 x 11 insert",
      other: null,
    },
    {
      id: 2,
      label: "Option 2",
      name: "Wood & Leather",
      geometry: { width: 54, height: 82, thickness: 3, inset: 2, gap: 9 },
      rotation: { x: -12, y: -18 },
      cover: "var(--color-copper-700)",
      edge: "var(--color-copper-900)",
      foil: "var(--color-gold-300)",
      material: "Front: Wood, Back: Leather",
      decoration: "Foil Stamp x2",
      inserts: "(2) 8.5 x 11 inserts",
      other: null,
    },
    {
      id: 3,
      label: "Option 3",
      name: "Indigo Bookcloth",
      geometry: { width: 50, height: 77, thickness: 2, inset: 2, gap: 8 },
      rotation: { x: -12, y: -18 },
      cover: "var(--color-patina-800)",
      edge: "var(--color-patina-900)",
      foil: "var(--color-gold-400)",
      material: "Full Wrap: Bookcloth — Deep Indigo",
      decoration: "Deboss",
      inserts: "Multiple 8.5 x 11 inserts",
      other: "Edge painting (gold)",
    },
  ];
}
