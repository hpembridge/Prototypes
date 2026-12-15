// Proof Setup — staff tool for configuring the geometry, finish and spec
// content that the customer-facing proof viewer (proof-viewer.js) reads.
// Unlike the customer page, edits here write straight into the option
// object: there's no separate "live view" vs. "saved" rotation/geometry,
// because setting the pose *is* the job.

const OPTIONS = createOptions();

const GEOMETRY_FIELDS = [
  { key: "width", label: "Width", min: 48, max: 72, unit: "px" },
  { key: "height", label: "Height", min: 73, max: 110, unit: "px" },
  { key: "thickness", label: "Thickness", min: 1, max: 12, step: 0.5, unit: "px" },
  { key: "inset", label: "Inset", min: 0, max: 12, step: 0.5, unit: "px" },
  { key: "gap", label: "Center gap", min: 2, max: 24, unit: "px" },
];

const ORIENTATION_FIELDS = [
  { key: "x", label: "Rotate X", min: -80, max: 80, unit: "°" },
  { key: "y", label: "Rotate Y", min: -180, max: 180, unit: "°" },
];

const COVER_SWATCHES = [
  { id: "ivory", label: "Ivory / Majilite", cover: "var(--color-ivory-300)", edge: "var(--color-ivory-700)" },
  { id: "copper", label: "Wood & leather", cover: "var(--color-copper-700)", edge: "var(--color-copper-900)" },
  { id: "patina", label: "Indigo bookcloth", cover: "var(--color-patina-800)", edge: "var(--color-patina-900)" },
  { id: "carbon", label: "Carbon", cover: "var(--color-carbon-500)", edge: "var(--color-carbon-800)" },
  { id: "titanium", label: "Titanium", cover: "var(--color-titanium-500)", edge: "var(--color-titanium-800)" },
];

const FOIL_SWATCHES = [
  { id: "gold-600", label: "Deep gold", color: "var(--color-gold-600)" },
  { id: "gold-400", label: "Gold", color: "var(--color-gold-400)" },
  { id: "gold-300", label: "Light gold", color: "var(--color-gold-300)" },
  { id: "titanium-00", label: "Silver", color: "var(--color-titanium-00)" },
];

const state = {
  activeId: OPTIONS[0].id,
  openness: 0,
  activeHotspot: null,
};

function activeOption() {
  return OPTIONS.find((o) => o.id === state.activeId);
}

const el = {
  tabs: document.getElementById("optionTabs"),
  bookRotator: document.getElementById("bookRotator"),
  bookButton: document.getElementById("bookButton"),
  specCard: document.getElementById("specCard"),
  stageHint: document.getElementById("stageHint"),
  contentFields: document.getElementById("contentFields"),
  coverSwatches: document.getElementById("coverSwatches"),
  foilSwatches: document.getElementById("foilSwatches"),
  geometryControls: document.getElementById("geometryControls"),
  orientationControls: document.getElementById("orientationControls"),
  centerViewBtn: document.getElementById("centerViewBtn"),
  saveBtn: document.getElementById("saveBtn"),
  saveStatus: document.getElementById("saveStatus"),
};

// ── Book ──────────────────────────────────────────────────────────────

function renderBook() {
  const opt = activeOption();
  applyBookVars(el.bookButton, {
    geometry: opt.geometry,
    rotation: opt.rotation,
    openness: state.openness,
    colors: { cover: opt.cover, edge: opt.edge, foil: opt.foil },
  });
  el.stageHint.textContent = `${Math.round(state.openness)}% open · Drag to pose · Hover to preview`;
}

function setActiveHotspot(field) {
  state.activeHotspot = field;
  renderSpecCard();
}

function renderSpecCard() {
  const field = state.activeHotspot;
  el.specCard.classList.toggle("is-visible", Boolean(field));
  if (!field) {
    el.specCard.innerHTML = "";
    return;
  }
  const meta = SPEC_FIELDS.find((f) => f.key === field);
  const value = activeOption()[field] || "Not specified for this option";
  el.specCard.innerHTML = `
    <p>${meta.label}</p>
    <h2>${activeOption().name}</h2>
    <span>${value}</span>`;
}

const drag = setupBookDrag(
  document.getElementById("bookStage"),
  () => activeOption().rotation,
  (next) => {
    activeOption().rotation = next;
  },
  () => {
    renderBook();
    renderOrientationControls();
  },
);

// ── Content fields ───────────────────────────────────────────────────────

function renderContentFields() {
  const opt = activeOption();
  el.contentFields.innerHTML = SPEC_FIELDS.map(
    ({ key, label }) => `
      <div class="field-row">
        <label class="type-body-label uppercase" for="field-${key}">${label}</label>
        <input type="text" id="field-${key}" data-field="${key}" value="${(opt[key] || "").replace(/"/g, "&quot;")}" placeholder="Not part of this option" />
      </div>`,
  ).join("");

  el.contentFields.querySelectorAll("[data-field]").forEach((input) => {
    input.addEventListener("input", () => {
      activeOption()[input.dataset.field] = input.value.trim() || null;
      if (state.activeHotspot === input.dataset.field) renderSpecCard();
    });
  });
}

// ── Appearance swatches ────────────────────────────────────────────────

function renderSwatches() {
  const opt = activeOption();

  el.coverSwatches.innerHTML = COVER_SWATCHES.map(
    (s) => `<button type="button" class="swatch${opt.cover === s.cover ? " is-active" : ""}" style="background:${s.cover}" data-cover-id="${s.id}" title="${s.label}" aria-label="${s.label}"></button>`,
  ).join("");
  el.coverSwatches.querySelectorAll("[data-cover-id]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const swatch = COVER_SWATCHES.find((s) => s.id === btn.dataset.coverId);
      activeOption().cover = swatch.cover;
      activeOption().edge = swatch.edge;
      renderBook();
      renderSwatches();
    });
  });

  el.foilSwatches.innerHTML = FOIL_SWATCHES.map(
    (s) => `<button type="button" class="swatch${opt.foil === s.color ? " is-active" : ""}" style="background:${s.color}" data-foil-id="${s.id}" title="${s.label}" aria-label="${s.label}"></button>`,
  ).join("");
  el.foilSwatches.querySelectorAll("[data-foil-id]").forEach((btn) => {
    btn.addEventListener("click", () => {
      activeOption().foil = FOIL_SWATCHES.find((s) => s.id === btn.dataset.foilId).color;
      renderBook();
      renderSwatches();
    });
  });
}

// ── Geometry / orientation sliders ───────────────────────────────────────

function renderRangeField(container, { key, label, min, max, step, unit }, value, onInput) {
  const row = document.createElement("label");
  row.className = "range-control";
  row.innerHTML = `
    <span class="range-label-row">${label}<output>${value}${unit}</output></span>
    <input type="range" min="${min}" max="${max}" step="${step || 1}" value="${value}" />`;
  row.querySelector("input").addEventListener("input", (event) => {
    const next = Number(event.target.value);
    row.querySelector("output").textContent = `${next}${unit}`;
    onInput(next);
  });
  container.appendChild(row);
}

function renderGeometryControls() {
  const opt = activeOption();
  el.geometryControls.innerHTML = "";
  GEOMETRY_FIELDS.forEach((field) => {
    renderRangeField(el.geometryControls, field, opt.geometry[field.key], (next) => {
      opt.geometry[field.key] = next;
      renderBook();
    });
  });
}

function renderOrientationControls() {
  const opt = activeOption();
  el.orientationControls.innerHTML = "";
  ORIENTATION_FIELDS.forEach((field) => {
    renderRangeField(el.orientationControls, field, Math.round(opt.rotation[field.key] * 10) / 10, (next) => {
      opt.rotation[field.key] = next;
      renderBook();
    });
  });
}

// ── Tabs ─────────────────────────────────────────────────────────────────

function renderTabs() {
  el.tabs.innerHTML = OPTIONS.map(
    (opt) => `
      <button type="button" class="tab-btn${opt.id === state.activeId ? " active" : ""}" data-option="${opt.id}" role="tab" aria-selected="${opt.id === state.activeId}">
        ${opt.label}
      </button>`,
  ).join("");

  el.tabs.querySelectorAll("[data-option]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.activeId = Number(btn.dataset.option);
      state.openness = 0;
      state.activeHotspot = null;
      renderAll();
    });
  });
}

// ── Wiring ───────────────────────────────────────────────────────────────

function renderAll() {
  renderTabs();
  buildBook(el.bookRotator, setActiveHotspot);
  renderBook();
  renderSpecCard();
  renderContentFields();
  renderSwatches();
  renderGeometryControls();
  renderOrientationControls();
}

el.centerViewBtn.addEventListener("click", () => {
  activeOption().rotation = { x: -12, y: -18 };
  renderBook();
  renderOrientationControls();
});

let saveTimer = null;
el.saveBtn.addEventListener("click", () => {
  el.saveStatus.textContent = `Saved ${activeOption().label} ✓`;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => (el.saveStatus.textContent = ""), 1800);
});

function toggleOpen() {
  state.openness = state.openness >= 50 ? 0 : 100;
  renderBook();
}

el.bookButton.addEventListener("click", () => {
  if (!drag.wasDragged()) toggleOpen();
});
el.bookButton.addEventListener("keydown", (event) => {
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    toggleOpen();
  }
});

renderAll();
