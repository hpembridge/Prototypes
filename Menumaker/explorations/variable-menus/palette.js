/* =========================================================
   Variable Menu (palette version) — prototype interactions
   All markup lives in palette.html; this file only wires behavior.

   1. Element references
   2. Sidebar tabs
   3. Page settings (size, flow, fill, widths, spacing)   → component inputs
   4. Layout status + auto section columns               → computed view state
   5. Helpers
   6. Selection + context palette + properties           → selected-node signal
   7. Text editing (one field at a time)                 → (dblclick)/(keydown)
   8. Drag & drop (palette → page, and moving anything)  → CDK drag-drop
   9. Edge resizing                                       → resize directive
   10. Spacing handle                                     → spacing directive
   11. Hover controller
   12. Init
   ========================================================= */


/* ---------- 1. Element references ---------- */
const menu = document.querySelector("#menu");
const page = document.querySelector("#menu-page");
const menuBody = document.querySelector(".menu-body");
const canvas = document.querySelector("#menu-canvas");

const tabs = document.querySelectorAll(".sidebar-tabs__tab");
const palette = document.querySelector("#palette");
const paletteTiles = document.querySelectorAll(".palette-tile");
const contextTarget = document.querySelector("#context-target");
const properties = document.querySelector("#properties");
const sectionColumnRadios = document.querySelectorAll("input[name='section-columns']");
const textStyleRadios = document.querySelectorAll("input[name='text-style']");
const deleteButton = document.querySelector("#delete-selection");
const styleList = document.querySelector("#style-list");
const styleRows = document.querySelectorAll(".style-row");
const styleControls = document.querySelectorAll("[data-style-font], [data-style-color]");
const spanToggle = document.querySelector("#span-columns");
const widthLabel = document.querySelector("#width-label");
const widthValue = document.querySelector("#width-value");
const widthMode = document.querySelector("#width-mode");
const resetWidthButton = document.querySelector("#reset-width");

const widthInput = document.querySelector("#menu-width");
const heightInput = document.querySelector("#menu-height");
const presetButtons = document.querySelectorAll("[data-preset-width]");
const layoutRadios = document.querySelectorAll("#panel-page input[type='radio']");
const sectionBasisInput = document.querySelector("#section-basis");
const sectionBasisOutput = document.querySelector("#section-basis-value");
const spacingInputs = document.querySelectorAll("[data-spacing]");

const statusColumns = document.querySelector("#status-columns");
const statusFont = document.querySelector("#status-font");
const fitBadge = document.querySelector("#fit-badge");

const dragPreview = document.querySelector("#drag-preview");
const dropIndicator = document.querySelector("#drop-indicator");
const dropIndicatorLabel = document.querySelector("#drop-indicator-label");
const resizeHandle = document.querySelector("#resize-handle");
const resizeHandleLabel = document.querySelector("#resize-handle-label");
const spacingHandle = document.querySelector("#spacing-handle");
const spacingHandleLabel = document.querySelector("#spacing-handle-label");

const PX_PER_INCH = 96;


/* ---------- 2. Sidebar tabs ---------- */
tabs.forEach((tab) => {
  tab.addEventListener("click", () => {
    tabs.forEach((other) => {
      const isActive = other === tab;
      other.classList.toggle("is-active", isActive);
      other.setAttribute("aria-selected", String(isActive));
      document.querySelector(`#${other.dataset.panel}`).hidden = !isActive;
    });
  });
});


/* ---------- 2b. Text styles ----------
   Each control writes one CSS variable on :root (--style-<name>-font / -color). */
function applyStyleControl(control) {
  const isFont = "styleFont" in control.dataset;
  const name = isFont ? control.dataset.styleFont : control.dataset.styleColor;
  document.documentElement.style.setProperty(`--style-${name}-${isFont ? "font" : "color"}`, control.value);
  scheduleLayoutStatus(); // a new font can change line lengths
}

styleControls.forEach((control) => {
  control.addEventListener("input", () => applyStyleControl(control));
});

// Native form reset restores the defaults; re-apply once the values are back
styleList.addEventListener("reset", () => {
  requestAnimationFrame(() => styleControls.forEach(applyStyleControl));
});

// Which style rows does the selected element use?
function getStylesFor(element) {
  if (!element) return [];
  if (element.matches(".menu-section")) return ["heading"];
  if (element.matches(".menu-item")) return ["item-name", "item-price", "item-description"];
  const type = getBlockType(element);
  return TEXT_TYPES.includes(type) ? [type] : [];
}

function highlightStyles() {
  const active = getStylesFor(selected);
  styleRows.forEach((row) => row.classList.toggle("is-active", active.includes(row.dataset.style)));
}


/* ---------- 3. Page settings ---------- */
function setMenuSize(width, height) {
  menu.style.setProperty("--menu-width", `${width}in`);
  menu.style.setProperty("--menu-height", `${height}in`);
  presetButtons.forEach((button) => {
    const isMatch =
      Number(button.dataset.presetWidth) === Number(width) &&
      Number(button.dataset.presetHeight) === Number(height);
    button.classList.toggle("is-active", isMatch);
  });
  scheduleLayoutStatus();
}

function updateMenuSizeFromInputs() {
  setMenuSize(widthInput.value, heightInput.value);
}

widthInput.addEventListener("input", updateMenuSizeFromInputs);
heightInput.addEventListener("input", updateMenuSizeFromInputs);

presetButtons.forEach((button) => {
  button.addEventListener("click", () => {
    widthInput.value = button.dataset.presetWidth;
    heightInput.value = button.dataset.presetHeight;
    updateMenuSizeFromInputs();
  });
});

// Radios named flow / fill / item-style map straight to data-* attributes on .menu
layoutRadios.forEach((radio) => {
  radio.addEventListener("change", () => {
    menu.setAttribute(`data-${radio.name}`, radio.value);
    scheduleLayoutStatus();
  });
});

sectionBasisInput.addEventListener("input", () => {
  menu.style.setProperty("--section-basis", sectionBasisInput.value);
  sectionBasisOutput.textContent = `${sectionBasisInput.value}%`;
  scheduleLayoutStatus();
});

const SPACING_TOKENS = {
  gutter: "--gutter",
  section: "--section-spacing",
  item: "--item-spacing",
};

function getSpacing(kind) {
  return Number(document.querySelector(`[data-spacing="${kind}"]`).value);
}

function setSpacing(kind, inches) {
  const input = document.querySelector(`[data-spacing="${kind}"]`);
  const value = Number(clamp(inches, Number(input.min), Number(input.max)).toFixed(2));
  input.value = value;
  document.querySelector(`[data-spacing-output="${kind}"]`).textContent = `${value}in`;
  menu.style.setProperty(SPACING_TOKENS[kind], `${value}in`);
  scheduleLayoutStatus();
}

spacingInputs.forEach((input) => {
  input.addEventListener("input", () => setSpacing(input.dataset.spacing, Number(input.value)));
});


/* ---------- 4. Layout status + auto section columns ---------- */
let statusFrame = null;
const MAX_SECTION_COLUMNS = 3;

function scheduleLayoutStatus() {
  if (statusFrame) return;
  statusFrame = requestAnimationFrame(() => {
    statusFrame = null;
    updateLayoutStatus();
  });
}

// Forced (1/2/3) is used as-is; Auto = how many minimum-width columns fit the section
function updateSectionColumns() {
  const basisPx = (Number(sectionBasisInput.value) / 100) * menuBody.clientWidth;
  const gutterPx = getSpacing("gutter") * PX_PER_INCH;
  getSections().forEach((section) => {
    const choice = section.dataset.columns ?? "auto";
    let count = Number(choice);
    if (choice === "auto") {
      const fits = Math.floor((section.clientWidth + gutterPx + 1) / (basisPx + gutterPx));
      count = clamp(fits, 1, MAX_SECTION_COLUMNS);
    }
    if (section.dataset.columnCount !== String(count)) section.dataset.columnCount = count;
  });
}

function updateLayoutStatus() {
  updateSectionColumns();
  const columnPositions = new Set(getSections().map((section) => Math.round(section.offsetLeft)));
  statusColumns.textContent = columnPositions.size;
  statusFont.textContent = `${(parseFloat(getComputedStyle(page).fontSize) * 0.75).toFixed(1)}pt`;

  const isOverflowing =
    page.scrollHeight > page.clientHeight + 1 ||
    page.scrollWidth > page.clientWidth + 1 ||
    menuBody.scrollWidth > menuBody.clientWidth + 1;
  menu.classList.toggle("is-overflowing", isOverflowing);
  updateWidthInfo();
  fitBadge.classList.toggle("is-overflowing", isOverflowing);
  fitBadge.textContent = isOverflowing ? "Content overflows the page" : "Content fits the page";
}


/* ---------- 5. Helpers ---------- */
const BLOCK_CONTAINERS = ".menu-section, .menu-header, .menu-footer";
const TEXT_TYPES = ["title", "subheading", "body", "description", "fine-print"];

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function isColumnFlow() {
  return menu.dataset.flow === "columns";
}

function getSections() {
  return Array.from(page.querySelectorAll(".menu-section"));
}

function getGroups() {
  return Array.from(menuBody.querySelectorAll(":scope > .menu-group"));
}

function cloneTemplate(id) {
  return document.querySelector(`#${id}`).content.firstElementChild.cloneNode(true);
}

function getBlockType(block) {
  const modifier = Array.from(block.classList).find((name) => name.startsWith("block--"));
  return modifier ? modifier.replace("block--", "") : null;
}

// Fixed-position overlays get their box from --overlay-* variables
function placeOverlay(element, left, top, width, height) {
  element.style.setProperty("--overlay-x", `${left}px`);
  element.style.setProperty("--overlay-y", `${top}px`);
  if (width !== undefined) element.style.setProperty("--overlay-w", `${width}px`);
  if (height !== undefined) element.style.setProperty("--overlay-h", `${height}px`);
}

// Toggles .is-empty so CSS can show placeholders
function refreshEmptyStates() {
  page.querySelectorAll("[data-editable]").forEach((field) => {
    field.classList.toggle("is-empty", field.textContent.trim() === "");
  });
}

function cleanupGroups() {
  getGroups().forEach((group) => {
    if (!group.querySelector(".menu-section")) group.remove();
  });
}

// A section with no text and no image disappears (unless it's the one being worked on)
function isSectionEmpty(section) {
  if (section.querySelector(".block--image")) return false;
  return Array.from(section.querySelectorAll("[data-editable]")).every((field) => field.textContent.trim() === "");
}

function removeEmptySections() {
  const keep = selected?.closest(".menu-section");
  getSections().forEach((section) => {
    if (section !== keep && isSectionEmpty(section)) section.remove();
  });
  cleanupGroups();
  scheduleLayoutStatus();
}


/* ---------- 6. Selection + context palette + properties ---------- */
let selected = null;

function select(element) {
  if (selected === element) return;
  selected?.classList.remove("is-selected");
  selected = element;
  selected?.classList.add("is-selected");
  updateContext();
  removeEmptySections();
}

// The palette adapts to where a click-to-add would go
function getContextContainer() {
  if (!selected) return null;
  return selected.matches(BLOCK_CONTAINERS) ? selected : selected.closest(BLOCK_CONTAINERS);
}

function updateContext() {
  const container = getContextContainer();
  let context = "page";
  let label = "Page";
  if (container?.matches(".menu-section")) {
    context = "section";
    label = container.querySelector(".block--heading")?.textContent.trim() || "Untitled section";
  } else if (container?.matches(".menu-header")) {
    context = "header";
    label = "Header";
  } else if (container?.matches(".menu-footer")) {
    context = "footer";
    label = "Footer";
  }
  palette.dataset.context = context;
  highlightStyles();
  contextTarget.textContent = label;

  // Properties panel
  let selection = "none";
  if (selected?.matches(".menu-section")) selection = "section";
  else if (selected && TEXT_TYPES.includes(getBlockType(selected))) selection = "text";
  else if (selected) selection = "block";
  properties.dataset.selection = selection;

  // Column span: any element inside a section (not the section itself, not its heading)
  const section = selection !== "section" ? selected?.closest(".menu-section") : null;
  properties.dataset.inSection = String(Boolean(section));
  if (section) {
    spanToggle.checked = selected.dataset.span === "all";
  }

  if (selection === "section") {
    updateWidthInfo();
    const value = selected.dataset.columns ?? "auto";
    sectionColumnRadios.forEach((radio) => { radio.checked = radio.value === value; });
  }
  if (selection === "text") {
    const type = getBlockType(selected);
    textStyleRadios.forEach((radio) => { radio.checked = radio.value === type; });
  }
}

sectionColumnRadios.forEach((radio) => {
  radio.addEventListener("change", () => {
    if (!selected?.matches(".menu-section")) return;
    selected.dataset.columns = radio.value;
    scheduleLayoutStatus();
  });
});

// "Turn into": swap the selected text block for another text template, keeping its text
textStyleRadios.forEach((radio) => {
  radio.addEventListener("change", () => {
    if (!selected) return;
    const replacement = cloneTemplate(`template-${radio.value}`);
    replacement.textContent = selected.textContent;
    selected.replaceWith(replacement);
    selected = null;
    select(replacement);
    refreshEmptyStates();
    scheduleLayoutStatus();
  });
});

// Section width readout. In Columns flow the width belongs to the column (group) holding the section.
function getWidthBox(section) {
  return isColumnFlow() ? section.closest(".menu-group") : section;
}

function updateWidthInfo() {
  if (!selected?.matches(".menu-section")) return;
  const box = getWidthBox(selected);
  const isFixed = "sized" in box.dataset;
  const percent = (box.getBoundingClientRect().width / menuBody.clientWidth) * 100;
  widthLabel.textContent = isColumnFlow() ? "Column width" : "Width";
  widthValue.textContent = `${Math.round(percent)}% · ${(box.offsetWidth / PX_PER_INCH).toFixed(2)}in`;
  widthMode.textContent = isFixed ? "Fixed" : "Auto";
  widthMode.dataset.mode = isFixed ? "fixed" : "auto";
  resetWidthButton.disabled = !isFixed;
}

function resetBoxWidth(box) {
  delete box.dataset.sized;
  box.style.removeProperty("--group-size");
  box.style.removeProperty("--section-size");
}

resetWidthButton.addEventListener("click", () => {
  if (!selected?.matches(".menu-section")) return;
  resetBoxWidth(getWidthBox(selected));
  updateLayoutStatus();
});

spanToggle.addEventListener("change", () => {
  if (!selected) return;
  if (spanToggle.checked) selected.dataset.span = "all";
  else delete selected.dataset.span;
  scheduleLayoutStatus();
});

function deleteSelection() {
  if (!selected) return;
  const target = selected;
  select(null);
  target.remove();
  cleanupGroups();
  removeEmptySections();
}

deleteButton.addEventListener("click", deleteSelection);


/* ---------- 7. Text editing (one field at a time) ---------- */
const EDIT_MODE = (() => {
  const probe = document.createElement("div");
  probe.contentEditable = "plaintext-only";
  return probe.contentEditable === "plaintext-only" ? "plaintext-only" : "true";
})();
let editingField = null;

function startEditing(field, x, y) {
  stopEditing();
  editingField = field;
  field.contentEditable = EDIT_MODE;
  field.classList.add("is-editing");
  field.focus();

  // Put the caret where the user double-clicked, otherwise at the end
  const range = x !== undefined ? document.caretRangeFromPoint?.(x, y) : null;
  const caret = range && field.contains(range.startContainer) ? range : document.createRange();
  if (caret !== range) {
    caret.selectNodeContents(field);
    caret.collapse(false);
  }
  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(caret);
}

function stopEditing() {
  if (!editingField) return;
  const field = editingField;
  editingField = null;
  field.removeAttribute("contenteditable");
  field.classList.remove("is-editing");
  field.textContent = field.textContent.replace(/\n+$/, "");
  window.getSelection().removeAllRanges();
  refreshEmptyStates();
  updateContext(); // section name may have changed
  scheduleLayoutStatus();
}

function firstField(element) {
  return element.matches("[data-editable]") ? element : element.querySelector("[data-editable]");
}

// Select the element that owns a field (the heading belongs to its section)
function ownerOf(field) {
  if (field.matches(".block--heading")) return field.closest(".menu-section");
  return field.closest(".block");
}

page.addEventListener("dblclick", (event) => {
  const field = event.target.closest("[data-editable]");
  if (!field) return;
  select(ownerOf(field));
  startEditing(field, event.clientX, event.clientY);
});

page.addEventListener("focusout", (event) => {
  if (event.target === editingField) stopEditing();
});

page.addEventListener("input", () => {
  refreshEmptyStates();
  scheduleLayoutStatus();
});

document.addEventListener("keydown", (event) => {
  if (editingField) {
    if (event.key === "Escape" || (event.key === "Enter" && !event.shiftKey)) {
      event.preventDefault();
      stopEditing();
    } else if (event.key === "Tab") {
      // Tab / Shift+Tab: next / previous field in the same element (name → price → description)
      const fields = Array.from(selected?.querySelectorAll("[data-editable]") ?? []);
      const next = fields[fields.indexOf(editingField) + (event.shiftKey ? -1 : 1)];
      if (next) {
        event.preventDefault();
        startEditing(next);
      }
    }
    return;
  }

  const isTyping = event.target.matches?.("input, textarea, select");
  if (!selected || isTyping) return;

  if (event.key === "Delete" || event.key === "Backspace") {
    event.preventDefault();
    deleteSelection();
  } else if (event.key === "Enter") {
    event.preventDefault();
    const field = firstField(selected);
    if (field) startEditing(field);
  } else if (event.key === "Escape") {
    // Walk up: block → section → nothing
    const parent = selected.parentElement.closest(".menu-section");
    select(selected.matches(".menu-section") ? null : parent);
  }
});


/* ---------- 8. Drag & drop ----------
   Two kinds of things move:
   - "section": lands in a group (row/column) or a new group
   - "block":   lands in a section / header / footer, or creates a new section */
const DRAG_THRESHOLD = 4;   // px before a press becomes a drag
const DROP_EDGE_BAND = 14;  // px at the start/end of a group that means "new row/column"
let pending = null;         // pointer pressed, not yet dragging
let drag = null;            // { kind, element, templateId, label, target }

function getPressTarget(target) {
  const block = target.closest(".block");
  if (block && !block.matches(".block--heading")) return { kind: "block", element: block };
  const section = target.closest(".menu-section");
  if (section) return { kind: "section", element: section };
  return null;
}

function getDragLabel(kind, element, tile) {
  if (tile) return tile.querySelector(".palette-tile__name").textContent;
  if (kind === "section") return element.querySelector(".block--heading")?.textContent.trim() || "Section";
  const field = firstField(element);
  return field?.textContent.trim().slice(0, 30) || "Element";
}

page.addEventListener("pointerdown", (event) => {
  if (event.button !== 0) return;
  if (editingField?.contains(event.target)) return; // normal text interaction while editing
  const press = getPressTarget(event.target);
  stopEditing();
  if (!press) {
    select(null);
    return;
  }
  event.preventDefault(); // no text selection while dragging
  pending = { ...press, x: event.clientX, y: event.clientY, tile: null };
});

// Clicking the canvas around the page clears the selection
canvas.addEventListener("pointerdown", (event) => {
  if (page.contains(event.target) || spacingHandle.contains(event.target)) return;
  stopEditing();
  select(null);
});

paletteTiles.forEach((tile) => {
  tile.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    stopEditing();
    pending = { kind: tile.dataset.kind, element: null, x: event.clientX, y: event.clientY, tile };
  });
});

document.addEventListener("pointermove", (event) => {
  if (pending && !drag) {
    const distance = Math.hypot(event.clientX - pending.x, event.clientY - pending.y);
    if (distance > DRAG_THRESHOLD) beginDrag(pending);
  }
  if (drag) updateDrag(event.clientX, event.clientY);
});

document.addEventListener("pointerup", () => {
  if (drag) {
    finishDrag(true);
  } else if (pending) {
    // A press without movement is a click
    if (pending.tile) addFromPalette(pending.tile);
    else select(pending.element);
  }
  pending = null;
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && drag) finishDrag(false);
});

function beginDrag(press) {
  drag = {
    kind: press.kind,
    element: press.element,
    templateId: press.tile?.dataset.template ?? null,
    label: getDragLabel(press.kind, press.element, press.tile),
    target: null,
  };
  pending = null;
  drag.element?.classList.add("is-dragging");
  dragPreview.textContent = drag.label;
  document.body.dataset.dragging = "";
  hideOverlays();
}

function updateDrag(x, y) {
  placeOverlay(dragPreview, x, y);
  dragPreview.hidden = false;
  drag.target = drag.kind === "section" ? getSectionDropTarget(x, y) : getBlockDropTarget(x, y);
  showDropIndicator(drag.target);
}

function finishDrag(commit) {
  const current = drag;
  drag = null;
  current.element?.classList.remove("is-dragging");
  delete document.body.dataset.dragging;
  dragPreview.hidden = true;
  dropIndicator.hidden = true;
  if (commit && current.target) applyDrop(current);
  scheduleLayoutStatus();
}

/* Drop targets: sections → groups */
function getSectionDropTarget(x, y) {
  const dragged = drag.kind === "section" ? drag.element : null;
  const columns = isColumnFlow();
  const holdsOthers = (group) =>
    Array.from(group.children).some((child) => child.matches(".menu-section") && child !== dragged);
  const groups = getGroups().filter(holdsOthers);
  const pointer = columns ? x : y;

  for (let i = 0; i < groups.length; i++) {
    const r = groups[i].getBoundingClientRect();
    const start = columns ? r.left : r.top;
    const end = columns ? r.right : r.bottom;
    if (pointer < start + DROP_EDGE_BAND) return { type: "new-group", groups, index: i };
    if (pointer <= end - DROP_EDGE_BAND) {
      return { type: "group", group: groups[i], before: getSectionInsertBefore(groups[i], x, y, dragged) };
    }
    if (pointer <= end) return { type: "new-group", groups, index: i + 1 };
  }
  return { type: "new-group", groups, index: groups.length };
}

function getSectionInsertBefore(group, x, y, dragged) {
  const sections = Array.from(group.children).filter((c) => c.matches(".menu-section") && c !== dragged);
  return sections.find((section) => {
    const r = section.getBoundingClientRect();
    if (isColumnFlow()) return y < r.top + r.height / 2;
    return y < r.top || (y <= r.bottom && x < r.left + r.width / 2);
  }) ?? null;
}

/* Drop targets: blocks → a section / header / footer, else a new section */
function getBlockDropTarget(x, y) {
  const containers = Array.from(page.querySelectorAll(BLOCK_CONTAINERS))
    .filter((container) => !container.classList.contains("is-dragging"));
  const container = containers.find((candidate) => {
    const r = candidate.getBoundingClientRect();
    return x >= r.left - 4 && x <= r.right + 4 && y >= r.top - 4 && y <= r.bottom + 4;
  });
  if (!container) return { type: "new-section", sectionTarget: getSectionDropTarget(x, y) };
  return { type: "block", container, before: getBlockInsertBefore(container, x, y) };
}

function getMovableBlocks(container) {
  return Array.from(container.children).filter(
    (child) => child.matches(".block") && !child.matches(".block--heading") && child !== drag.element
  );
}

// Works for single- and multi-column sections: find the pointer's column, then the slot in it
function getBlockInsertBefore(container, x, y) {
  const blocks = getMovableBlocks(container);
  const halfGutter = (getSpacing("gutter") * PX_PER_INCH) / 2;
  const inColumn = (r) => x >= r.left - halfGutter && x <= r.right + halfGutter;

  const hit = blocks.find((block) => {
    const r = block.getBoundingClientRect();
    return inColumn(r) && y < r.top + r.height / 2;
  });
  if (hit) return hit;

  const sameColumn = blocks.filter((block) => inColumn(block.getBoundingClientRect()));
  if (!sameColumn.length) return null;
  return blocks[blocks.indexOf(sameColumn[sameColumn.length - 1]) + 1] ?? null;
}

function showDropIndicator(target) {
  const thickness = 3;
  const half = thickness / 2;

  if (target.type === "block") {
    dropIndicator.dataset.target = "into";
    const blocks = getMovableBlocks(target.container);
    const itemGap = getSpacing("item") * PX_PER_INCH;
    if (target.before) {
      const r = target.before.getBoundingClientRect();
      placeOverlay(dropIndicator, r.left, r.top - itemGap / 2 - half, r.width, thickness);
    } else {
      const heading = target.container.querySelector(":scope > .block--heading");
      const last = blocks[blocks.length - 1] ?? heading;
      const r = (last ?? target.container).getBoundingClientRect();
      const lineY = last ? r.bottom + itemGap / 2 : r.top;
      placeOverlay(dropIndicator, r.left, lineY - half, r.width, thickness);
    }
    dropIndicator.hidden = false;
    return;
  }

  // Section-level targets (also used for "new section" block drops)
  const sectionTarget = target.type === "new-section" ? target.sectionTarget : target;
  const isNewSection = target.type === "new-section";
  const body = menuBody.getBoundingClientRect();
  const columns = isColumnFlow();

  if (sectionTarget.type === "new-group") {
    dropIndicator.dataset.target = "new";
    dropIndicatorLabel.textContent = `${isNewSection ? "New section in a new" : "New"} ${columns ? "column" : "row"}`;
    const before = sectionTarget.groups[sectionTarget.index]?.getBoundingClientRect();
    const after = sectionTarget.groups[sectionTarget.index - 1]?.getBoundingClientRect();
    const gapPx = (columns ? getSpacing("gutter") : getSpacing("section")) * PX_PER_INCH;
    if (columns) {
      const lineX = before && after ? (after.right + before.left) / 2
        : before ? before.left - gapPx / 2 : after ? after.right + gapPx / 2 : body.left;
      placeOverlay(dropIndicator, lineX - half, body.top, thickness, body.height);
    } else {
      const lineY = before && after ? (after.bottom + before.top) / 2
        : before ? before.top - gapPx / 2 : after ? after.bottom + gapPx / 2 : body.top;
      placeOverlay(dropIndicator, body.left, lineY - half, body.width, thickness);
    }
  } else {
    dropIndicator.dataset.target = isNewSection ? "new" : "into";
    dropIndicatorLabel.textContent = "New section";
    const dragged = drag.kind === "section" ? drag.element : null;
    const siblings = Array.from(sectionTarget.group.children).filter(
      (c) => c.matches(".menu-section") && c !== dragged
    );
    const anchor = (sectionTarget.before ?? siblings[siblings.length - 1]).getBoundingClientRect();
    const isBefore = Boolean(sectionTarget.before);
    if (columns) {
      const gapPx = getSpacing("section") * PX_PER_INCH;
      const lineY = isBefore ? anchor.top - gapPx / 2 : anchor.bottom + gapPx / 2;
      placeOverlay(dropIndicator, anchor.left, lineY - half, anchor.width, thickness);
    } else {
      const gapPx = getSpacing("gutter") * PX_PER_INCH;
      const lineX = isBefore ? anchor.left - gapPx / 2 : anchor.right + gapPx / 2;
      placeOverlay(dropIndicator, lineX - half, anchor.top, thickness, anchor.height);
    }
  }
  dropIndicator.hidden = false;
}

function placeSection(section, target) {
  if (target.type === "group") {
    target.group.insertBefore(section, target.before);
  } else {
    const group = cloneTemplate("template-menu-group");
    menuBody.insertBefore(group, target.groups[target.index] ?? null);
    group.append(section);
  }
}

// New section from the palette = heading + one empty item
function createSection() {
  const section = cloneTemplate("template-menu-section");
  section.append(cloneTemplate("template-menu-item"));
  return section;
}

function applyDrop({ kind, element, templateId, target }) {
  const isNew = !element;
  let placed;

  if (kind === "section") {
    placed = element ?? createSection();
    placeSection(placed, target);
  } else {
    placed = element ?? cloneTemplate(templateId);
    if (target.type === "block") {
      target.container.insertBefore(placed, target.before);
    } else {
      const section = cloneTemplate("template-menu-section");
      section.append(placed);
      placeSection(section, target.sectionTarget);
    }
  }

  cleanupGroups();
  refreshEmptyStates();
  select(placed);
  // Fresh elements go straight into text editing
  if (isNew) {
    const field = firstField(placed);
    if (field) startEditing(field);
  }
}

// Click a tile: add it to the current context without dragging
function addFromPalette(tile) {
  const kind = tile.dataset.kind;
  const container = getContextContainer();

  if (kind === "section") {
    const section = createSection();
    const currentSection = container?.matches(".menu-section") ? container : null;
    if (currentSection) currentSection.after(section);
    else placeSection(section, { type: "new-group", groups: getGroups(), index: getGroups().length });
    applyFinish(section);
    return;
  }

  const element = cloneTemplate(tile.dataset.template);
  if (!container) {
    const section = cloneTemplate("template-menu-section");
    section.append(element);
    placeSection(section, { type: "new-group", groups: getGroups(), index: getGroups().length });
  } else if (selected !== container && selected.parentElement === container) {
    selected.after(element);
  } else {
    container.append(element);
  }
  applyFinish(element);
}

function applyFinish(element) {
  refreshEmptyStates();
  select(element);
  const field = firstField(element);
  if (field) startEditing(field);
  scheduleLayoutStatus();
}


/* ---------- 9. Edge resizing (page, section / column width, section height) ---------- */
const EDGE_INSIDE = 2;
const EDGE_OUTSIDE = 5;
let hoveredEdge = null;
let resizeDrag = null;

function nearEdge(pointer, edge) {
  return pointer >= edge - EDGE_INSIDE && pointer <= edge + EDGE_OUTSIDE;
}

function findEdgeAt(x, y) {
  const pageRect = menu.getBoundingClientRect();
  const nearRight = nearEdge(x, pageRect.right) && y >= pageRect.top && y <= pageRect.bottom + EDGE_OUTSIDE;
  const nearBottom = nearEdge(y, pageRect.bottom) && x >= pageRect.left && x <= pageRect.right + EDGE_OUTSIDE;
  if (nearRight && nearBottom) return { type: "page", axis: "both", element: menu };
  if (nearRight) return { type: "page", axis: "x", element: menu };
  if (nearBottom) return { type: "page", axis: "y", element: menu };

  const widthBoxes = isColumnFlow() ? getGroups() : getSections();
  const widthBox = widthBoxes.find((box) => {
    const r = box.getBoundingClientRect();
    return nearEdge(x, r.right) && y >= r.top && y <= r.bottom;
  });
  if (widthBox) return { type: "width", axis: "x", element: widthBox };

  const heightBox = getSections().find((section) => {
    const r = section.getBoundingClientRect();
    return nearEdge(y, r.bottom) && x >= r.left && x <= r.right;
  });
  if (heightBox) return { type: "height", axis: "y", element: heightBox };
  return null;
}

function getEdgeLabel(edge) {
  if (edge.type === "page") return `${widthInput.value} × ${heightInput.value}in`;
  if (edge.type === "width") {
    if (!("sized" in edge.element.dataset)) return "Auto width";
    const variable = edge.element.matches(".menu-group") ? "--group-size" : "--section-size";
    return `${Number(edge.element.style.getPropertyValue(variable)).toFixed(0)}%`;
  }
  if (!("minHeight" in edge.element.dataset)) return "Auto height";
  return `Min ${edge.element.style.getPropertyValue("--section-min-height")}`;
}

function showResizeHandle(edge) {
  hoveredEdge = edge;
  const r = edge.element.getBoundingClientRect();
  const hit = 9;
  if (edge.axis === "both") placeOverlay(resizeHandle, r.right - 6, r.bottom - 6, 12, 12);
  else if (edge.axis === "x") placeOverlay(resizeHandle, r.right - hit / 2, r.top, hit, r.height);
  else placeOverlay(resizeHandle, r.left, r.bottom - hit / 2, r.width, hit);
  resizeHandle.dataset.axis = edge.axis;
  resizeHandleLabel.textContent = getEdgeLabel(edge);
  resizeHandle.hidden = false;
}

function hideResizeHandle() {
  if (resizeDrag) return;
  hoveredEdge = null;
  resizeHandle.hidden = true;
}

function setBoxWidth(box, percent) {
  const variable = box.matches(".menu-group") ? "--group-size" : "--section-size";
  box.dataset.sized = "";
  box.style.setProperty(variable, clamp(percent, 10, 100).toFixed(1));
}

// The page is centered, so its edge moves half as far as its size changes
function pageSizeFromPointer(pointer, axis) {
  const canvasRect = canvas.getBoundingClientRect();
  const isX = axis === "x";
  const canvasSize = isX ? canvas.clientWidth : canvas.clientHeight;
  const padding = 40;
  const center = (isX ? canvasRect.left : canvasRect.top) + canvasSize / 2;
  const centered = 2 * (pointer - center);
  if (centered + padding * 2 <= canvasSize) return centered / PX_PER_INCH;
  const start = (isX ? canvasRect.left - canvas.scrollLeft : canvasRect.top - canvas.scrollTop) + padding;
  return (pointer - start) / PX_PER_INCH;
}

resizeHandle.addEventListener("pointerdown", (event) => {
  if (!hoveredEdge) return;
  event.preventDefault();
  resizeHandle.setPointerCapture(event.pointerId);
  const { element } = hoveredEdge;
  const rect = element.getBoundingClientRect();
  const next = element.nextElementSibling;
  const nextRect = next?.getBoundingClientRect();
  const nextIsPane = next && "sized" in next.dataset && Math.abs(nextRect.top - rect.top) < 2;

  resizeDrag = {
    ...hoveredEdge,
    startX: event.clientX,
    startY: event.clientY,
    startWidth: rect.width,
    startHeight: rect.height,
    bodyWidth: menuBody.clientWidth,
    next: nextIsPane ? { element: next, startWidth: nextRect.width } : null,
  };
  document.body.dataset.draggingAxis = hoveredEdge.axis;
});

resizeHandle.addEventListener("pointermove", (event) => {
  if (!resizeDrag) return;
  const r = resizeDrag;
  const dx = event.clientX - r.startX;
  const dy = event.clientY - r.startY;

  if (r.type === "page") {
    const snap = (inches) => Math.round(inches * 8) / 8; // 1/8"
    if (r.axis !== "y") widthInput.value = clamp(snap(pageSizeFromPointer(event.clientX, "x")), 2, 24);
    if (r.axis !== "x") heightInput.value = clamp(snap(pageSizeFromPointer(event.clientY, "y")), 2, 24);
    updateMenuSizeFromInputs();
  } else if (r.type === "width") {
    setBoxWidth(r.element, ((r.startWidth + dx) / r.bodyWidth) * 100);
    if (r.next) setBoxWidth(r.next.element, ((r.next.startWidth - dx) / r.bodyWidth) * 100);
  } else {
    const inches = Math.max(0, (r.startHeight + dy) / PX_PER_INCH);
    r.element.dataset.minHeight = "";
    r.element.style.setProperty("--section-min-height", `${inches.toFixed(2)}in`);
  }
  updateLayoutStatus();
  showResizeHandle(r);
});

function endResizeDrag() {
  resizeDrag = null;
  delete document.body.dataset.draggingAxis;
}

resizeHandle.addEventListener("pointerup", endResizeDrag);
resizeHandle.addEventListener("pointercancel", endResizeDrag);

// Double-click an edge to go back to automatic sizing
resizeHandle.addEventListener("dblclick", () => {
  if (!hoveredEdge) return;
  const { type, element } = hoveredEdge;
  if (type === "width") resetBoxWidth(element);
  if (type === "height") {
    delete element.dataset.minHeight;
    element.style.removeProperty("--section-min-height");
  }
  updateLayoutStatus();
  showResizeHandle(hoveredEdge);
});


/* ---------- 10. Spacing handle (Figma-style gap affordance) ---------- */
const MIN_HANDLE_THICKNESS = 6;
let hoveredGap = null;
let spacingDrag = null;

function visibleRects(elements) {
  return Array.from(elements)
    .map((element) => element.getBoundingClientRect())
    .filter((rect) => rect.width > 0 && rect.height > 0);
}

function groupLines(rects, edge) {
  const lines = [];
  rects.forEach((rect) => {
    const line = lines.find((candidate) => Math.abs(candidate[0][edge] - rect[edge]) < 2);
    if (line) line.push(rect);
    else lines.push([rect]);
  });
  return lines;
}

function lineBox(line) {
  return {
    left: Math.min(...line.map((r) => r.left)),
    right: Math.max(...line.map((r) => r.right)),
    top: Math.min(...line.map((r) => r.top)),
    bottom: Math.max(...line.map((r) => r.bottom)),
  };
}

function gap(kind, axis, left, top, right, bottom) {
  return { kind, axis, rect: { left, top, width: right - left, height: bottom - top } };
}

function stackedGaps(rects, kind, left, right) {
  const gaps = [];
  for (let i = 1; i < rects.length; i++) gaps.push(gap(kind, "y", left, rects[i - 1].bottom, right, rects[i].top));
  return gaps;
}

function getGaps(container) {
  const box = container.getBoundingClientRect();
  const rects = visibleRects(container.children);

  if (container === menuBody) {
    if (!isColumnFlow()) return stackedGaps(rects, "section", box.left, box.right);
    return rects.slice(1).map((rect, i) => gap("gutter", "x", rects[i].right, box.top, rect.left, box.bottom));
  }
  if (container.matches(".menu-group")) {
    if (isColumnFlow()) return stackedGaps(rects, "section", box.left, box.right);
    const gaps = [];
    const lines = groupLines(rects, "top").map((line) => line.sort((a, b) => a.left - b.left));
    lines.forEach((line, i) => {
      const l = lineBox(line);
      for (let k = 1; k < line.length; k++) gaps.push(gap("gutter", "x", line[k - 1].right, l.top, line[k].left, l.bottom));
      if (lines[i + 1]) gaps.push(gap("section", "y", box.left, l.bottom, box.right, lineBox(lines[i + 1]).top));
    });
    return gaps;
  }
  if (container.matches(".menu-section")) {
    if (Number(container.dataset.columnCount) <= 1) return stackedGaps(rects, "item", box.left, box.right);
    const heading = container.querySelector(":scope > .block--heading");
    const body = visibleRects(Array.from(container.children).filter((child) => child !== heading && child.dataset.span !== "all"));
    const gaps = [];
    const top = Math.min(...body.map((r) => r.top));
    if (heading) gaps.push(gap("item", "y", box.left, heading.getBoundingClientRect().bottom, box.right, top));
    const columns = groupLines(body, "left").map((column) => column.sort((a, b) => a.top - b.top));
    columns.forEach((column, i) => {
      const c = lineBox(column);
      gaps.push(...stackedGaps(column, "item", c.left, c.right));
      if (columns[i + 1]) gaps.push(gap("gutter", "x", c.right, top, lineBox(columns[i + 1]).left, Math.max(c.bottom, lineBox(columns[i + 1]).bottom)));
    });
    return gaps;
  }
  if (container === page) return stackedGaps(rects, "section", box.left, box.right);
  if (container.matches(".menu-header, .menu-footer")) {
    if (!getComputedStyle(container).flexDirection.startsWith("row")) return stackedGaps(rects, "item", box.left, box.right);
    return rects.slice(1).map((rect, i) => gap("item", "x", rects[i].right, box.top, rect.left, box.bottom));
  }
  return [];
}

function isPointInGap(g, x, y) {
  const padX = Math.max(0, (MIN_HANDLE_THICKNESS - g.rect.width) / 2);
  const padY = Math.max(0, (MIN_HANDLE_THICKNESS - g.rect.height) / 2);
  return x >= g.rect.left - padX && x <= g.rect.left + g.rect.width + padX &&
    y >= g.rect.top - padY && y <= g.rect.top + g.rect.height + padY;
}

function showSpacingHandle(g) {
  const pageRect = menu.getBoundingClientRect();
  let { left, top, width, height } = g.rect;
  if (width < MIN_HANDLE_THICKNESS) { left -= (MIN_HANDLE_THICKNESS - width) / 2; width = MIN_HANDLE_THICKNESS; }
  if (height < MIN_HANDLE_THICKNESS) { top -= (MIN_HANDLE_THICKNESS - height) / 2; height = MIN_HANDLE_THICKNESS; }
  spacingHandle.style.setProperty("--handle-x", `${left - pageRect.left}px`);
  spacingHandle.style.setProperty("--handle-y", `${top - pageRect.top}px`);
  spacingHandle.style.setProperty("--handle-w", `${width}px`);
  spacingHandle.style.setProperty("--handle-h", `${height}px`);
  spacingHandle.dataset.kind = g.kind;
  spacingHandle.dataset.axis = g.axis;
  spacingHandleLabel.textContent = `${getSpacing(g.kind)}in`;
  spacingHandle.hidden = false;
}

function hideSpacingHandle() {
  if (spacingDrag) return;
  hoveredGap = null;
  spacingHandle.hidden = true;
}

function updateSpacingHover(target, x, y) {
  const container = target.closest(".menu-section, .menu-group, .menu-header, .menu-footer, .menu-body, .menu__content");
  const gaps = container ? getGaps(container) : [];
  const index = gaps.findIndex((g) => isPointInGap(g, x, y));
  if (index === -1) {
    hideSpacingHandle();
    return;
  }
  hoveredGap = { container, index };
  showSpacingHandle(gaps[index]);
}

spacingHandle.addEventListener("pointerdown", (event) => {
  if (!hoveredGap) return;
  event.preventDefault();
  event.stopPropagation();
  spacingHandle.setPointerCapture(event.pointerId);
  const { kind, axis } = spacingHandle.dataset;
  spacingDrag = { ...hoveredGap, kind, axis, start: axis === "x" ? event.clientX : event.clientY, startValue: getSpacing(kind) };
  document.body.dataset.draggingAxis = axis;
});

spacingHandle.addEventListener("pointermove", (event) => {
  if (!spacingDrag) return;
  const position = spacingDrag.axis === "x" ? event.clientX : event.clientY;
  let value = spacingDrag.startValue + (position - spacingDrag.start) / PX_PER_INCH;
  if (event.shiftKey) value = Math.round(value / 0.05) * 0.05;
  setSpacing(spacingDrag.kind, value);
  updateLayoutStatus();
  const g = getGaps(spacingDrag.container)[spacingDrag.index];
  if (g) showSpacingHandle(g);
});

function endSpacingDrag() {
  spacingDrag = null;
  delete document.body.dataset.draggingAxis;
}

spacingHandle.addEventListener("pointerup", endSpacingDrag);
spacingHandle.addEventListener("pointercancel", endSpacingDrag);


/* ---------- 11. Hover controller ----------
   Edge (resize) wins over gap (spacing). Nothing shows while dragging or editing a press. */
function hideOverlays() {
  hideSpacingHandle();
  hideResizeHandle();
}

document.addEventListener("pointermove", (event) => {
  if (drag || pending || resizeDrag || spacingDrag) return;
  const { target, clientX: x, clientY: y } = event;
  if (target.closest?.("#resize-handle, #spacing-handle")) return;

  const edge = findEdgeAt(x, y);
  if (edge) {
    showResizeHandle(edge);
    hideSpacingHandle();
    return;
  }
  hideResizeHandle();
  if (menu.contains(target)) updateSpacingHover(target, x, y);
  else hideSpacingHandle();
});

canvas.addEventListener("scroll", hideOverlays);
page.addEventListener("scroll", hideOverlays);
window.addEventListener("resize", hideOverlays);


/* ---------- 12. Init ---------- */
new ResizeObserver(scheduleLayoutStatus).observe(menu);
updateMenuSizeFromInputs();
refreshEmptyStates();
document.fonts.ready.then(scheduleLayoutStatus);
