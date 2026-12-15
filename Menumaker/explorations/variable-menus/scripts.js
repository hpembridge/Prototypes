/* =========================================================
   Variable Menu — prototype interactions
   All markup lives in menu.html; this file only wires behavior.

   1. Element references
   2. Page size + layout controls   → Angular: component inputs / host bindings
   3. Layout status                 → Angular: computed view state
   4. Editor helpers                → Angular: block model operations
   5. Slash menu                    → Angular: SlashMenu component
   6. Keyboard behavior             → Angular: (keydown) handlers
   7. Init
   ========================================================= */


/* ---------- 1. Element references ---------- */
const menu = document.querySelector("#menu");
const editor = document.querySelector("#menu-editor");
const canvas = document.querySelector("#menu-canvas");

const widthInput = document.querySelector("#menu-width");
const heightInput = document.querySelector("#menu-height");
const presetButtons = document.querySelectorAll("[data-preset-width]");
const layoutRadios = document.querySelectorAll(".layout-controls input[type='radio']");
const sectionBasisInput = document.querySelector("#section-basis");
const sectionBasisOutput = document.querySelector("#section-basis-value");
const spacingInputs = document.querySelectorAll("[data-spacing]");
const spacingHandle = document.querySelector("#spacing-handle");
const spacingHandleLabel = document.querySelector("#spacing-handle-label");
const sectionGrip = document.querySelector("#section-grip");
const dragPreview = document.querySelector("#drag-preview");
const dropIndicator = document.querySelector("#drop-indicator");
const dropIndicatorLabel = document.querySelector("#drop-indicator-label");
const resizeHandle = document.querySelector("#resize-handle");
const resizeHandleLabel = document.querySelector("#resize-handle-label");
const menuBody = document.querySelector(".menu-body");

const statusColumns = document.querySelector("#status-columns");
const statusFont = document.querySelector("#status-font");
const fitBadge = document.querySelector("#fit-badge");

const slashMenu = document.querySelector("#slash-menu");
const slashOptions = Array.from(slashMenu.querySelectorAll(".slash-menu__option"));
const slashGroups = slashMenu.querySelectorAll(".slash-menu__group");
const slashEmpty = slashMenu.querySelector(".slash-menu__empty");

const PX_PER_INCH = 96;


/* ---------- 2. Page size + layout controls ---------- */
function setMenuSize(width, height) {
  // Clear any size left behind by the CSS resize handle, then drive size from variables
  menu.style.removeProperty("width");
  menu.style.removeProperty("height");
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
  menu.style.setProperty("--section-basis", sectionBasisInput.value); // unitless %, multiplied by cqi in CSS
  sectionBasisOutput.textContent = `${sectionBasisInput.value}%`;
  scheduleLayoutStatus();
});

// Spacing tokens: one value per kind, used by every gap of that kind on the page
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
  const value = Math.min(Number(input.max), Math.max(Number(input.min), inches));
  const rounded = Number(value.toFixed(2));
  input.value = rounded;
  document.querySelector(`[data-spacing-output="${kind}"]`).textContent = `${rounded}in`;
  menu.style.setProperty(SPACING_TOKENS[kind], `${rounded}in`);
  scheduleLayoutStatus();
}

spacingInputs.forEach((input) => {
  input.addEventListener("input", () => setSpacing(input.dataset.spacing, Number(input.value)));
});

/* ---------- 3. Layout status ---------- */
let statusFrame = null;

function scheduleLayoutStatus() {
  if (statusFrame) return;
  statusFrame = requestAnimationFrame(() => {
    statusFrame = null;
    updateLayoutStatus();
  });
}

// Resolve each section's column count.
// Forced (1/2/3) is used as-is. Auto = how many minimum-width columns fit in the section's
// current width (e.g. a section left alone on the last row stretches wide and splits).
const MAX_SECTION_COLUMNS = 3;

function updateSectionColumns() {
  const basisPx = (Number(sectionBasisInput.value) / 100) * menuBody.clientWidth;
  const gutterPx = getSpacing("gutter") * PX_PER_INCH;

  editor.querySelectorAll(".menu-section").forEach((section) => {
    const choice = section.dataset.columns ?? "auto";
    let count = Number(choice);
    if (choice === "auto") {
      const fits = Math.floor((section.clientWidth + gutterPx + 1) / (basisPx + gutterPx));
      count = Math.min(MAX_SECTION_COLUMNS, Math.max(1, fits));
    }
    if (section.dataset.columnCount !== String(count)) section.dataset.columnCount = count;
  });
}

function updateLayoutStatus() {
  updateSectionColumns();
  const sections = editor.querySelectorAll(".menu-section");
  const columnPositions = new Set(Array.from(sections, (section) => Math.round(section.offsetLeft)));
  statusColumns.textContent = columnPositions.size;

  const basePx = parseFloat(getComputedStyle(editor).fontSize);
  statusFont.textContent = `${(basePx * 0.75).toFixed(1)}pt`;

  // Overflow past the page, or sections pushed into the side margin (Columns flow)
  const isOverflowing =
    editor.scrollHeight > editor.clientHeight + 1 ||
    editor.scrollWidth > editor.clientWidth + 1 ||
    menuBody.scrollWidth > menuBody.clientWidth + 1;
  menu.classList.toggle("is-overflowing", isOverflowing);
  fitBadge.classList.toggle("is-overflowing", isOverflowing);
  fitBadge.textContent = isOverflowing ? "Content overflows the page" : "Content fits the page";
}


/* ---------- 3b. Spacing handle (Figma-style gap affordance) ----------
   Gaps aren't elements, so we measure the space between sibling boxes,
   find the one under the pointer, and move a single overlay onto it. */
const MIN_HANDLE_THICKNESS = 6; // px — keeps tiny gaps grabbable
let hoveredGap = null;   // { container, index }
let spacingDrag = null;  // { kind, axis, container, index, start, startValue }

function visibleRects(elements) {
  return Array.from(elements)
    .map((element) => element.getBoundingClientRect())
    .filter((rect) => rect.width > 0 && rect.height > 0);
}

// Group rects into lines that share a top (rows) or a left edge (columns)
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

// Vertical gaps between rects stacked in one column
function stackedGaps(rects, kind, left, right) {
  const gaps = [];
  for (let i = 1; i < rects.length; i++) {
    gaps.push(gap(kind, "y", left, rects[i - 1].bottom, right, rects[i].top));
  }
  return gaps;
}

function isColumnFlow() {
  return menu.dataset.flow === "columns";
}

// Gaps between groups in .menu-body: rows stack (section spacing), columns sit side by side (gutter)
function getBodyGaps() {
  const body = menuBody.getBoundingClientRect();
  const rects = visibleRects(menuBody.children);
  if (!isColumnFlow()) return stackedGaps(rects, "section", body.left, body.right);
  return rects.slice(1).map((rect, i) => gap("gutter", "x", rects[i].right, body.top, rect.left, body.bottom));
}

// Gaps between sections inside one group
function getGroupGaps(group) {
  const box = group.getBoundingClientRect();
  const rects = visibleRects(group.children);
  if (isColumnFlow()) return stackedGaps(rects, "section", box.left, box.right);

  // A row can wrap: gutters within each line, section spacing between lines
  const gaps = [];
  const lines = groupLines(rects, "top").map((line) => line.sort((a, b) => a.left - b.left));
  lines.forEach((line, i) => {
    const lineRect = lineBox(line);
    for (let k = 1; k < line.length; k++) {
      gaps.push(gap("gutter", "x", line[k - 1].right, lineRect.top, line[k].left, lineRect.bottom));
    }
    const next = lines[i + 1];
    if (next) gaps.push(gap("section", "y", box.left, lineRect.bottom, box.right, lineBox(next).top));
  });
  return gaps;
}

// Gaps inside a section (item spacing, plus inner gutters when multi-column)
function getSectionGaps(section) {
  const box = section.getBoundingClientRect();
  const blocks = Array.from(section.children).filter((child) => child.matches(".block"));
  const heading = blocks[0]?.matches(".block--heading") ? blocks[0] : null;
  const isMultiColumn = Number(section.dataset.columnCount) > 1;

  if (!isMultiColumn) {
    return stackedGaps(visibleRects(blocks), "item", box.left, box.right);
  }

  const gaps = [];
  const rects = visibleRects(blocks.filter((block) => block !== heading));
  const columns = groupLines(rects, "left").map((column) => column.sort((a, b) => a.top - b.top));
  const columnsTop = Math.min(...rects.map((r) => r.top));
  if (heading) {
    gaps.push(gap("item", "y", box.left, heading.getBoundingClientRect().bottom, box.right, columnsTop));
  }
  columns.forEach((column, i) => {
    const col = lineBox(column);
    gaps.push(...stackedGaps(column, "item", col.left, col.right));
    const next = columns[i + 1];
    if (next) gaps.push(gap("gutter", "x", col.right, columnsTop, lineBox(next).left, box.bottom));
  });
  return gaps;
}

function getGaps(container) {
  if (container === menuBody) return getBodyGaps();
  if (container.matches(".menu-group")) return getGroupGaps(container);
  if (container.matches(".menu-section")) return getSectionGaps(container);
  const box = container.getBoundingClientRect();
  if (container === editor) return stackedGaps(visibleRects(container.children), "section", box.left, box.right);
  if (container.matches(".menu-header, .menu-footer")) {
    const rects = visibleRects(container.children);
    const isRow = getComputedStyle(container).flexDirection.startsWith("row");
    if (!isRow) return stackedGaps(rects, "item", box.left, box.right);
    return rects.slice(1).map((rect, i) => gap("item", "x", rects[i].right, box.top, rect.left, box.bottom));
  }
  return [];
}

function isPointInGap(g, x, y) {
  const padX = Math.max(0, (MIN_HANDLE_THICKNESS - g.rect.width) / 2);
  const padY = Math.max(0, (MIN_HANDLE_THICKNESS - g.rect.height) / 2);
  return (
    x >= g.rect.left - padX && x <= g.rect.left + g.rect.width + padX &&
    y >= g.rect.top - padY && y <= g.rect.top + g.rect.height + padY
  );
}

function showSpacingHandle(g) {
  const page = menu.getBoundingClientRect();
  let { left, top, width, height } = g.rect;
  if (width < MIN_HANDLE_THICKNESS) { left -= (MIN_HANDLE_THICKNESS - width) / 2; width = MIN_HANDLE_THICKNESS; }
  if (height < MIN_HANDLE_THICKNESS) { top -= (MIN_HANDLE_THICKNESS - height) / 2; height = MIN_HANDLE_THICKNESS; }

  spacingHandle.style.setProperty("--handle-x", `${left - page.left}px`);
  spacingHandle.style.setProperty("--handle-y", `${top - page.top}px`);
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

// Called by the hover controller (section 3d) for pointers over the page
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
  spacingHandle.setPointerCapture(event.pointerId);
  const { kind, axis } = spacingHandle.dataset;
  spacingDrag = {
    ...hoveredGap,
    kind,
    axis,
    start: axis === "x" ? event.clientX : event.clientY,
    startValue: getSpacing(kind),
  };
  document.body.dataset.draggingAxis = axis;
});

spacingHandle.addEventListener("pointermove", (event) => {
  if (!spacingDrag) return;
  const position = spacingDrag.axis === "x" ? event.clientX : event.clientY;
  let value = spacingDrag.startValue + (position - spacingDrag.start) / PX_PER_INCH;
  if (event.shiftKey) value = Math.round(value / 0.05) * 0.05;
  setSpacing(spacingDrag.kind, value);

  // Re-measure right away so the handle follows its gap
  updateLayoutStatus();
  const g = getGaps(spacingDrag.container)[spacingDrag.index];
  if (g) showSpacingHandle(g);
});

function endSpacingDrag() {
  if (!spacingDrag) return;
  spacingDrag = null;
  delete document.body.dataset.draggingAxis;
}

spacingHandle.addEventListener("pointerup", endSpacingDrag);
spacingHandle.addEventListener("pointercancel", endSpacingDrag);


/* ---------- 3c. Overlay helpers ---------- */
// Fixed-position overlays get their box from --overlay-* variables
function placeOverlay(element, left, top, width, height) {
  element.style.setProperty("--overlay-x", `${left}px`);
  element.style.setProperty("--overlay-y", `${top}px`);
  if (width !== undefined) element.style.setProperty("--overlay-w", `${width}px`);
  if (height !== undefined) element.style.setProperty("--overlay-h", `${height}px`);
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function getSections() {
  return Array.from(editor.querySelectorAll(".menu-section"));
}

function getGroups() {
  return Array.from(menuBody.querySelectorAll(":scope > .menu-group"));
}

// Remove groups that no longer hold a section
function cleanupGroups() {
  getGroups().forEach((group) => {
    if (!group.querySelector(".menu-section")) group.remove();
  });
}

// A section with no text and no image is "empty"
function isSectionEmpty(section) {
  if (section.querySelector(".block--image")) return false;
  return Array.from(section.querySelectorAll(FIELD_SELECTOR)).every((field) => field.textContent.trim() === "");
}

// Empty sections disappear once the caret is no longer inside them
function removeEmptySections(keep) {
  let removed = false;
  getSections().forEach((section) => {
    if (section !== keep && isSectionEmpty(section)) {
      section.remove();
      removed = true;
    }
  });
  if (removed) {
    cleanupGroups();
    scheduleLayoutStatus();
  }
}


/* ---------- 3d. Section drag & drop ---------- */
let hoveredSection = null;
let sectionDrag = null; // { section, target }
const DROP_EDGE_BAND = 14; // px at the start/end of a group that means "new row/column"

function showGrip(section) {
  hoveredSection = section;
  const rect = section.getBoundingClientRect();
  placeOverlay(sectionGrip, rect.left - 24, rect.top + 2);
  sectionGrip.hidden = false;
}

function hideGrip() {
  if (sectionDrag) return;
  hoveredSection = null;
  sectionGrip.hidden = true;
}

function updateGripHover(x, y) {
  // Hit area extends left of the section so the pointer can travel to the grip
  const section = getSections().find((candidate) => {
    const r = candidate.getBoundingClientRect();
    return x >= r.left - 30 && x <= r.right && y >= r.top && y <= r.bottom;
  });
  if (section) showGrip(section);
  else hideGrip();
}

// Where would the section land? Groups run down the page in Rows flow and across in Columns flow.
function getDropTarget(x, y) {
  const dragged = sectionDrag.section;
  const columns = isColumnFlow();
  const holdsOthers = (group) =>
    Array.from(group.children).some((child) => child.matches(".menu-section") && child !== dragged);
  const groups = getGroups().filter(holdsOthers);
  const pointer = columns ? x : y;

  for (let i = 0; i < groups.length; i++) {
    const r = groups[i].getBoundingClientRect();
    const start = columns ? r.left : r.top;
    const end = columns ? r.right : r.bottom;
    if (pointer < start + DROP_EDGE_BAND) return { type: "new", groups, index: i };
    if (pointer <= end - DROP_EDGE_BAND) {
      return { type: "into", group: groups[i], before: getInsertBefore(groups[i], x, y) };
    }
    if (pointer <= end) return { type: "new", groups, index: i + 1 };
  }
  return { type: "new", groups, index: groups.length };
}

function getInsertBefore(group, x, y) {
  const sections = Array.from(group.children).filter(
    (child) => child.matches(".menu-section") && child !== sectionDrag.section
  );
  return sections.find((section) => {
    const r = section.getBoundingClientRect();
    if (isColumnFlow()) return y < r.top + r.height / 2;
    return y < r.top || (y <= r.bottom && x < r.left + r.width / 2);
  }) ?? null;
}

function showDropIndicator(target) {
  const body = menuBody.getBoundingClientRect();
  const columns = isColumnFlow();
  const thickness = 3;
  const half = thickness / 2;
  dropIndicator.dataset.target = target.type;

  if (target.type === "new") {
    dropIndicatorLabel.textContent = columns ? "New column" : "New row";
    const before = target.groups[target.index]?.getBoundingClientRect();
    const after = target.groups[target.index - 1]?.getBoundingClientRect();
    const gapPx = (columns ? getSpacing("gutter") : getSpacing("section")) * PX_PER_INCH;
    if (columns) {
      const lineX = before && after ? (after.right + before.left) / 2
        : before ? before.left - gapPx / 2
        : after ? after.right + gapPx / 2 : body.left;
      placeOverlay(dropIndicator, lineX - half, body.top, thickness, body.height);
    } else {
      const lineY = before && after ? (after.bottom + before.top) / 2
        : before ? before.top - gapPx / 2
        : after ? after.bottom + gapPx / 2 : body.top;
      placeOverlay(dropIndicator, body.left, lineY - half, body.width, thickness);
    }
  } else {
    const siblings = Array.from(target.group.children).filter(
      (child) => child.matches(".menu-section") && child !== sectionDrag.section
    );
    const anchor = (target.before ?? siblings[siblings.length - 1]).getBoundingClientRect();
    const isBefore = Boolean(target.before);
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

function applyDrop(target) {
  const { section } = sectionDrag;
  if (target.type === "into") {
    target.group.insertBefore(section, target.before);
  } else {
    const group = cloneTemplate("template-menu-group");
    menuBody.insertBefore(group, target.groups[target.index] ?? null);
    group.append(section);
  }
  cleanupGroups();
}

function endSectionDrag(shouldDrop) {
  if (!sectionDrag) return;
  if (shouldDrop && sectionDrag.target) applyDrop(sectionDrag.target);
  sectionDrag.section.classList.remove("is-dragging");
  sectionDrag = null;
  delete document.body.dataset.draggingSection;
  dragPreview.hidden = true;
  dropIndicator.hidden = true;
  hideGrip();
  scheduleLayoutStatus();
}

sectionGrip.addEventListener("pointerdown", (event) => {
  if (!hoveredSection) return;
  event.preventDefault();
  sectionGrip.setPointerCapture(event.pointerId);
  closeSlashMenu();
  hideSpacingHandle();
  hideResizeHandle();
  sectionDrag = { section: hoveredSection, target: null };
  hoveredSection.classList.add("is-dragging");
  document.body.dataset.draggingSection = "";
  dragPreview.textContent = hoveredSection.querySelector(".block--heading")?.textContent.trim() || "Section";
});

sectionGrip.addEventListener("pointermove", (event) => {
  if (!sectionDrag) return;
  placeOverlay(dragPreview, event.clientX, event.clientY);
  dragPreview.hidden = false;
  sectionDrag.target = getDropTarget(event.clientX, event.clientY);
  showDropIndicator(sectionDrag.target);
});

sectionGrip.addEventListener("pointerup", () => endSectionDrag(true));
sectionGrip.addEventListener("pointercancel", () => endSectionDrag(false));
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && sectionDrag) endSectionDrag(false);
});


/* ---------- 3e. Edge resizing (page, section width / column width, section height) ---------- */
const EDGE_INSIDE = 2;   // px of the hit zone inside the edge
const EDGE_OUTSIDE = 5;  // px of the hit zone outside the edge
let hoveredEdge = null;  // { type: "page" | "width" | "height", axis, element }
let resizeDrag = null;

function nearEdge(pointer, edge) {
  return pointer >= edge - EDGE_INSIDE && pointer <= edge + EDGE_OUTSIDE;
}

function findEdgeAt(x, y) {
  const page = menu.getBoundingClientRect();
  const nearRight = nearEdge(x, page.right) && y >= page.top && y <= page.bottom + EDGE_OUTSIDE;
  const nearBottom = nearEdge(y, page.bottom) && x >= page.left && x <= page.right + EDGE_OUTSIDE;
  if (nearRight && nearBottom) return { type: "page", axis: "both", element: menu };
  if (nearRight) return { type: "page", axis: "x", element: menu };
  if (nearBottom) return { type: "page", axis: "y", element: menu };

  // Widths: sections in Rows flow, whole groups (columns) in Columns flow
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

function resetBoxWidth(box) {
  delete box.dataset.sized;
  box.style.removeProperty("--group-size");
  box.style.removeProperty("--section-size");
}

// Page edges: the page is centered in the canvas, so its edge moves half as far as its size
// changes. Solve for the size that puts the edge under the pointer.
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
  hideGrip();
  hideSpacingHandle();
  const { element } = hoveredEdge;
  const rect = element.getBoundingClientRect();

  // Split-pane: if the next box in the same line also has a fixed width, it gives/takes the difference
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
  const drag = resizeDrag;
  const dx = event.clientX - drag.startX;
  const dy = event.clientY - drag.startY;

  if (drag.type === "page") {
    const snap = (inches) => Math.round(inches * 8) / 8; // 1/8"
    if (drag.axis !== "y") widthInput.value = clamp(snap(pageSizeFromPointer(event.clientX, "x")), 2, 24);
    if (drag.axis !== "x") heightInput.value = clamp(snap(pageSizeFromPointer(event.clientY, "y")), 2, 24);
    updateMenuSizeFromInputs();
  } else if (drag.type === "width") {
    setBoxWidth(drag.element, ((drag.startWidth + dx) / drag.bodyWidth) * 100);
    if (drag.next) setBoxWidth(drag.next.element, ((drag.next.startWidth - dx) / drag.bodyWidth) * 100);
  } else {
    const inches = Math.max(0, (drag.startHeight + dy) / PX_PER_INCH);
    drag.element.dataset.minHeight = "";
    drag.element.style.setProperty("--section-min-height", `${inches.toFixed(2)}in`);
  }

  updateLayoutStatus();
  showResizeHandle(drag);
});

function endResizeDrag() {
  if (!resizeDrag) return;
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


/* ---------- 3f. Hover controller ----------
   One pointermove listener decides which overlay to show:
   edge (resize) > gap (spacing) ; the section grip shows alongside either. */
function isDragging() {
  return Boolean(spacingDrag || sectionDrag || resizeDrag);
}

function hideOverlays() {
  hideSpacingHandle();
  hideResizeHandle();
  hideGrip();
}

document.addEventListener("pointermove", (event) => {
  if (isDragging()) return;
  const { target, clientX: x, clientY: y } = event;
  if (target.closest?.("#section-grip, #resize-handle, #spacing-handle")) return; // keep what's showing

  const edge = findEdgeAt(x, y);
  if (edge) {
    showResizeHandle(edge);
    hideSpacingHandle();
  } else {
    hideResizeHandle();
    if (menu.contains(target)) updateSpacingHover(target, x, y);
    else hideSpacingHandle();
  }
  updateGripHover(x, y);
});

canvas.addEventListener("scroll", hideOverlays);
editor.addEventListener("scroll", hideOverlays);
editor.addEventListener("keydown", hideOverlays);
window.addEventListener("resize", hideOverlays);


/* ---------- 4. Editor helpers ---------- */
const BLOCK_SELECTOR = ".block";
const ATOMIC_SELECTOR = ".block--divider, .block--spacer, .block--image";
const FIELD_SELECTOR = [
  ".block--title", ".block--heading", ".block--subheading", ".block--body",
  ".block--description", ".block--fine-print",
  ".menu-item__name", ".menu-item__price", ".menu-item__description",
].join(", ");
const TEXT_BLOCK_TAGS = {
  title: "h1",
  heading: "h2",
  subheading: "h3",
  body: "p",
  description: "p",
  "fine-print": "p",
};

function getSelectionRange() {
  const selection = window.getSelection();
  if (!selection.rangeCount) return null;
  const range = selection.getRangeAt(0);
  return editor.contains(range.startContainer) ? range : null;
}

function elementFrom(node) {
  return node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
}

function getCurrentBlock() {
  const range = getSelectionRange();
  return range ? elementFrom(range.startContainer).closest(BLOCK_SELECTOR) : null;
}

function getCurrentField() {
  const range = getSelectionRange();
  return range ? elementFrom(range.startContainer).closest(FIELD_SELECTOR) : null;
}

function getBlockType(block) {
  const modifier = Array.from(block.classList).find((name) => name.startsWith("block--"));
  return modifier ? modifier.replace("block--", "") : null;
}

function isTextBlock(block) {
  return getBlockType(block) in TEXT_BLOCK_TAGS;
}

// Empty = every editable field in the block is empty (ignores template whitespace)
function isBlockEmpty(block) {
  if (block.matches(ATOMIC_SELECTOR)) return false;
  const fields = block.matches(FIELD_SELECTOR) ? [block] : Array.from(block.querySelectorAll(FIELD_SELECTOR));
  return fields.every((field) => field.textContent === "");
}

function cloneTemplate(id) {
  return document.querySelector(`#${id}`).content.firstElementChild.cloneNode(true);
}

function createTextBlock(type) {
  const block = document.createElement(TEXT_BLOCK_TAGS[type]);
  block.className = `block block--${type}`;
  block.append(document.createElement("br"));
  return block;
}

function placeCaret(element, atEnd = false) {
  if (!element) return;
  const range = document.createRange();
  range.selectNodeContents(element);
  range.collapse(!(atEnd && element.textContent !== ""));
  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
}

function focusBlock(block, atEnd = false) {
  if (!block) return;
  if (block.matches(".menu-item")) {
    const description = block.querySelector(".menu-item__description");
    const target = atEnd
      ? (description.textContent ? description : block.querySelector(".menu-item__price"))
      : block.querySelector(".menu-item__name");
    placeCaret(target, atEnd);
  } else {
    placeCaret(block, atEnd);
  }
}

// How many characters sit before / after the caret inside an element
function caretOffsetsWithin(element) {
  const range = getSelectionRange();
  if (!range || !range.collapsed) return null;
  const before = document.createRange();
  before.selectNodeContents(element);
  before.setEnd(range.startContainer, range.startOffset);
  const after = document.createRange();
  after.selectNodeContents(element);
  after.setStart(range.startContainer, range.startOffset);
  return { before: before.toString().length, after: after.toString().length };
}

// Editable blocks in document order (skips dividers / spacers / images)
function getAdjacentEditableBlock(block, direction) {
  const blocks = Array.from(editor.querySelectorAll(BLOCK_SELECTOR)).filter(
    (candidate) => !candidate.matches(ATOMIC_SELECTOR)
  );
  return blocks[blocks.indexOf(block) + direction] ?? null;
}

// Toggles .is-empty so CSS can show placeholders
function refreshEmptyStates() {
  editor.querySelectorAll(FIELD_SELECTOR).forEach((field) => {
    field.classList.toggle("is-empty", field.textContent === "");
  });
}

// Make sure an emptied field keeps a <br> so it keeps its line height and stays clickable
function ensurePlaceholderBreak(field) {
  if (field && field.textContent === "" && !field.querySelector("br")) {
    field.replaceChildren(document.createElement("br"));
  }
}

// Track the block the caret is in (.is-current) — drives contextual placeholders
let currentBlock = null;

function updateCurrentBlock() {
  const block = getCurrentBlock();
  if (block === currentBlock) return;
  currentBlock?.classList.remove("is-current");
  block?.classList.add("is-current");
  currentBlock = block;
  removeEmptySections(block?.closest(".menu-section"));
  scheduleLayoutStatus();
}

// Atomic block selection (divider / spacer / image)
let selectedAtomic = null;

function selectAtomic(block) {
  selectedAtomic?.classList.remove("is-selected");
  selectedAtomic = block;
  block?.classList.add("is-selected");
}

function removeBlock(block) {
  const section = block.closest(".menu-section");
  block.remove();
  if (section && !section.querySelector(BLOCK_SELECTOR)) {
    section.remove();
    cleanupGroups();
  }
}

/* Commands: insert content */
function insertContent(type, block) {
  if (type === "section") {
    insertSection(block);
    return;
  }

  const newBlock = cloneTemplate(type === "item" ? "template-menu-item" : `template-${type}`);

  if (!block) {
    getSections().at(-1)?.append(newBlock);
  } else if (isBlockEmpty(block)) {
    block.replaceWith(newBlock); // Notion-style: an empty line becomes the new content
  } else {
    block.after(newBlock);
  }

  if (newBlock.matches(ATOMIC_SELECTOR)) {
    // Give the writer somewhere to keep typing after a non-editable block
    let next = newBlock.nextElementSibling;
    if (!next || next.matches(ATOMIC_SELECTOR)) {
      next = createTextBlock("body");
      newBlock.after(next);
    }
    focusBlock(next);
  } else {
    focusBlock(newBlock);
  }
}

function insertSection(block) {
  const section = cloneTemplate("template-menu-section");
  const body = editor.querySelector(".menu-body");
  const currentSection = block?.closest(".menu-section");

  if (currentSection) {
    currentSection.after(section); // same row / column as the current section
    const siblings = currentSection.querySelectorAll(BLOCK_SELECTOR);
    if (isTextBlock(block) && isBlockEmpty(block) && siblings.length > 1) block.remove();
  } else {
    // From the header or footer: start a new group at the top or bottom
    const group = cloneTemplate("template-menu-group");
    group.append(section);
    if (block?.closest(".menu-header")) body.prepend(group);
    else body.append(group);
  }

  placeCaret(section.querySelector(".block--heading"));
}

/* Commands: section columns */
function setSectionColumns(block, value) {
  const section = block?.closest(".menu-section");
  if (!section) return;
  section.dataset.columns = value;
  focusBlock(block, true);
}

/* Commands: turn into */
function turnInto(block, type) {
  if (!block || block.matches(ATOMIC_SELECTOR)) return;
  if (getBlockType(block) === type) {
    focusBlock(block, true);
    return;
  }

  let newBlock;
  let caretTarget;

  if (type === "item") {
    newBlock = cloneTemplate("template-menu-item");
    caretTarget = newBlock.querySelector(".menu-item__name");
    if (block.textContent) caretTarget.replaceChildren(...block.childNodes);
  } else {
    newBlock = createTextBlock(type);
    caretTarget = newBlock;
    // An item keeps only its name when turned into text
    const source = block.matches(".menu-item") ? block.querySelector(".menu-item__name") : block;
    if (source.textContent) newBlock.replaceChildren(...source.childNodes);
  }

  block.replaceWith(newBlock);
  placeCaret(caretTarget, true);
}


/* ---------- 5. Slash menu ---------- */
const slash = {
  isOpen: false,
  node: null,     // text node that holds the "/"
  offset: 0,      // index of the "/" inside that node
  highlighted: null,
  inSection: false, // column commands only apply inside a section
};

function openSlashMenu(node, offset) {
  slash.isOpen = true;
  slash.node = node;
  slash.offset = offset;

  // Check-mark the current block type ("Turn into") and the section's column setting
  const block = getCurrentBlock();
  const currentType = block ? getBlockType(block) : null;
  const section = block?.closest(".menu-section");
  slash.inSection = Boolean(section);
  const currentColumns = section?.dataset.columns ?? "auto";
  slashOptions.forEach((option) => {
    const { action, type } = option.dataset;
    const isCurrent =
      (action === "turn" && type === currentType) || (action === "columns" && type === currentColumns);
    option.classList.toggle("is-current-type", isCurrent);
  });

  filterSlashMenu("");
  slashMenu.hidden = false;
  positionSlashMenu();
}

function closeSlashMenu() {
  slash.isOpen = false;
  slash.node = null;
  slashMenu.hidden = true;
}

function positionSlashMenu() {
  const range = getSelectionRange();
  let rect = range?.getBoundingClientRect();
  if (!rect || (rect.top === 0 && rect.left === 0)) rect = getCurrentBlock()?.getBoundingClientRect();
  if (!rect) return;

  const gap = 6;
  const edge = 8;
  const menuHeight = slashMenu.offsetHeight;
  const menuWidth = slashMenu.offsetWidth;

  let top = rect.bottom + gap;
  if (top + menuHeight > window.innerHeight - edge) {
    top = Math.max(edge, rect.top - menuHeight - gap); // flip above the caret
  }
  const left = Math.max(edge, Math.min(rect.left, window.innerWidth - menuWidth - edge));

  slashMenu.style.setProperty("--slash-menu-x", `${left}px`);
  slashMenu.style.setProperty("--slash-menu-y", `${top}px`);
}

// Text typed after the "/" — or null if the caret has left it
function getSlashQuery() {
  const range = getSelectionRange();
  if (!range || !range.collapsed || range.startContainer !== slash.node) return null;
  if (range.startOffset <= slash.offset) return null;
  if (slash.node.data[slash.offset] !== "/") return null;
  return slash.node.data.slice(slash.offset + 1, range.startOffset);
}

function updateSlashMenu() {
  if (!slash.isOpen) return;
  const query = getSlashQuery();
  if (query === null || query.length > 24) {
    closeSlashMenu();
    return;
  }
  const matches = filterSlashMenu(query);
  if (matches === 0 && /\s$/.test(query)) closeSlashMenu();
}

function filterSlashMenu(query) {
  const term = query.trim().toLowerCase();
  const visible = [];

  slashOptions.forEach((option) => {
    const name = option.querySelector(".slash-menu__name").textContent;
    const haystack = `${name} ${option.dataset.keywords}`.toLowerCase();
    const isAvailable = option.dataset.action !== "columns" || slash.inSection;
    const isMatch = isAvailable && haystack.includes(term);
    option.hidden = !isMatch;
    if (isMatch) visible.push(option);
  });

  slashGroups.forEach((group) => {
    group.hidden = !group.querySelector(".slash-menu__option:not([hidden])");
  });
  slashEmpty.hidden = visible.length > 0;
  highlightOption(visible[0] ?? null);
  return visible.length;
}

function highlightOption(option) {
  slash.highlighted?.classList.remove("is-highlighted");
  slash.highlighted?.setAttribute("aria-selected", "false");
  slash.highlighted = option;
  if (!option) return;
  option.classList.add("is-highlighted");
  option.setAttribute("aria-selected", "true");
  option.scrollIntoView({ block: "nearest" });
}

function moveHighlight(step) {
  const visible = slashOptions.filter((option) => !option.hidden);
  if (!visible.length) return;
  const index = visible.indexOf(slash.highlighted);
  highlightOption(visible[(index + step + visible.length) % visible.length]);
}

function runSlashCommand(option) {
  const node = slash.node;
  if (!option || !node) {
    closeSlashMenu();
    return;
  }

  // Remove the "/query" text that opened the menu
  const range = getSelectionRange();
  const end = range && range.startContainer === node ? range.startOffset : slash.offset + 1;
  // (plus the space before it, so "mascarpone /2 col" doesn't leave "mascarpone ")
  const start = slash.offset > 0 && /\s/.test(node.data[slash.offset - 1]) ? slash.offset - 1 : slash.offset;
  node.deleteData(start, end - start);
  closeSlashMenu();

  const field = elementFrom(node).closest(FIELD_SELECTOR);
  const block = elementFrom(node).closest(BLOCK_SELECTOR);
  ensurePlaceholderBreak(field);
  placeCaret(field, true);

  const { action, type } = option.dataset;
  if (action === "insert") insertContent(type, block);
  else if (action === "columns") setSectionColumns(block, type);
  else turnInto(block, type);

  refreshEmptyStates();
  updateCurrentBlock();
  scheduleLayoutStatus();
}

// Keep focus + caret in the editor while clicking options
slashMenu.addEventListener("mousedown", (event) => event.preventDefault());

slashMenu.addEventListener("click", (event) => {
  const option = event.target.closest(".slash-menu__option");
  if (option) runSlashCommand(option);
});

slashMenu.addEventListener("pointerover", (event) => {
  const option = event.target.closest(".slash-menu__option");
  if (option) highlightOption(option);
});

document.addEventListener("mousedown", (event) => {
  if (slash.isOpen && !slashMenu.contains(event.target)) closeSlashMenu();
});

canvas.addEventListener("scroll", closeSlashMenu);
editor.addEventListener("scroll", closeSlashMenu);
window.addEventListener("resize", closeSlashMenu);


/* ---------- 6. Keyboard behavior ---------- */
editor.addEventListener("input", (event) => {
  if (event.inputType === "insertText" && event.data === "/") {
    const range = getSelectionRange();
    const node = range?.startContainer;
    if (node && node.nodeType === Node.TEXT_NODE) {
      const slashIndex = range.startOffset - 1;
      const previousChar = node.data[slashIndex - 1];
      // Only open at the start of a line or after a space (so "12/14" doesn't trigger it)
      if (slashIndex === 0 || /\s/.test(previousChar)) openSlashMenu(node, slashIndex);
    }
  } else {
    updateSlashMenu();
  }

  refreshEmptyStates();
  scheduleLayoutStatus();
});

editor.addEventListener("keydown", (event) => {
  if (slash.isOpen) {
    if (event.key === "ArrowDown") { event.preventDefault(); moveHighlight(1); return; }
    if (event.key === "ArrowUp") { event.preventDefault(); moveHighlight(-1); return; }
    if (event.key === "Enter" || event.key === "Tab") { event.preventDefault(); runSlashCommand(slash.highlighted); return; }
    if (event.key === "Escape") { event.preventDefault(); closeSlashMenu(); return; }
  }

  if (selectedAtomic) {
    if (event.key === "Backspace" || event.key === "Delete") {
      event.preventDefault();
      const next = getAdjacentEditableBlock(selectedAtomic, 1) ?? getAdjacentEditableBlock(selectedAtomic, -1);
      removeBlock(selectedAtomic);
      selectAtomic(null);
      focusBlock(next);
      scheduleLayoutStatus();
      return;
    }
    selectAtomic(null);
  }

  if (event.key === "Enter" && !event.shiftKey) handleEnter(event);
  else if (event.key === "Backspace") handleBackspace(event);
});

function handleEnter(event) {
  const field = getCurrentField();
  const block = getCurrentBlock();
  if (!field || !block) return;
  event.preventDefault();

  // MenuItem: name → price → description → new item
  const item = field.closest(".menu-item");
  if (item) {
    if (isBlockEmpty(item)) {
      turnInto(item, "body"); // Enter on an empty item exits "item mode"
    } else if (field.matches(".menu-item__name")) {
      placeCaret(item.querySelector(".menu-item__price"), true);
    } else if (field.matches(".menu-item__price")) {
      placeCaret(item.querySelector(".menu-item__description"), true);
    } else {
      const nextItem = cloneTemplate("template-menu-item");
      item.after(nextItem);
      focusBlock(nextItem);
    }
    refreshEmptyStates();
    scheduleLayoutStatus();
    return;
  }

  // Heading followed by an empty item (e.g. a new section): jump into that item
  const nextSibling = block.nextElementSibling;
  const offsetsInBlock = caretOffsetsWithin(block);
  if (offsetsInBlock?.after === 0 && nextSibling?.matches(".menu-item") && isBlockEmpty(nextSibling)) {
    focusBlock(nextSibling);
    return;
  }

  // Text blocks: split at the caret
  const type = getBlockType(block);
  const nextType = ["body", "description", "fine-print"].includes(type) ? type : "body";
  const range = getSelectionRange();
  range.deleteContents();
  const offsets = caretOffsetsWithin(block);

  if (offsets && offsets.before === 0 && block.textContent !== "") {
    block.before(createTextBlock(nextType)); // caret at start: open a line above
  } else {
    const tail = document.createRange();
    tail.setStart(range.startContainer, range.startOffset);
    tail.setEnd(block, block.childNodes.length);
    const fragment = tail.extractContents();

    const newBlock = createTextBlock(nextType);
    if (fragment.textContent !== "") newBlock.replaceChildren(fragment);
    ensurePlaceholderBreak(block);
    block.after(newBlock);
    placeCaret(newBlock);
  }

  refreshEmptyStates();
  updateCurrentBlock();
  scheduleLayoutStatus();
}

function handleBackspace(event) {
  const field = getCurrentField();
  const block = getCurrentBlock();
  if (!field || !block) return;
  const offsets = caretOffsetsWithin(field);
  if (!offsets || offsets.before !== 0) return; // only special-case the start of a field

  const item = field.closest(".menu-item");
  if (item) {
    event.preventDefault();
    if (field.matches(".menu-item__description")) {
      placeCaret(item.querySelector(".menu-item__price"), true);
    } else if (field.matches(".menu-item__price")) {
      placeCaret(item.querySelector(".menu-item__name"), true);
    } else {
      const previous = getAdjacentEditableBlock(item, -1);
      if (isBlockEmpty(item)) removeBlock(item);
      focusBlock(previous, true);
    }
    refreshEmptyStates();
    scheduleLayoutStatus();
    return;
  }

  const previousSibling = block.previousElementSibling;
  if (previousSibling?.matches(ATOMIC_SELECTOR)) {
    event.preventDefault();
    previousSibling.remove();
    scheduleLayoutStatus();
    return;
  }

  if (isBlockEmpty(block)) {
    event.preventDefault();
    const container = block.parentElement;
    const isOnlyBlock = container.querySelectorAll(BLOCK_SELECTOR).length === 1;
    if (isOnlyBlock && !container.matches(".menu-section")) return; // keep header/footer clickable
    const previous = getAdjacentEditableBlock(block, -1);
    removeBlock(block);
    focusBlock(previous, true);
    scheduleLayoutStatus();
    return;
  }

  // Non-empty text block at its start: let the browser merge into a previous text block,
  // otherwise just hop the caret back
  if (previousSibling && isTextBlock(previousSibling)) return;
  event.preventDefault();
  focusBlock(getAdjacentEditableBlock(block, -1), true);
}

// Click a divider / spacer / image to select it
editor.addEventListener("click", (event) => {
  selectAtomic(event.target.closest(ATOMIC_SELECTOR));
});

// Paste as plain text so outside formatting can't break the block structure
editor.addEventListener("paste", (event) => {
  event.preventDefault();
  const text = event.clipboardData.getData("text/plain").replace(/\s*\n+\s*/g, " ");
  document.execCommand("insertText", false, text);
});

document.addEventListener("selectionchange", () => {
  updateCurrentBlock();
  if (slash.isOpen) updateSlashMenu();
});


/* ---------- 7. Init ---------- */
new ResizeObserver(scheduleLayoutStatus).observe(menu);

updateMenuSizeFromInputs();
refreshEmptyStates();
document.fonts.ready.then(scheduleLayoutStatus);
