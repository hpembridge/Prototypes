// Shared 3D book render + interaction engine, used by both the customer
// proof viewer and the staff setup tool so the book markup/geometry math
// only lives in one place.

function buildCoverFace(side) {
  const bindingClass = side === "left" ? "spec-target-binding-left" : "spec-target-binding-right";
  return `
    <div class="cover cover-${side}">
      <div class="solid-face cover-page">
        <div class="page-paper">
          <div class="page-corners" aria-hidden="true">
            <img class="corner corner-top-left" src="assets/book-corner-left.svg" alt="" />
            <img class="corner corner-top-right" src="assets/book-corner-right.svg" alt="" />
            <img class="corner corner-bottom-left" src="assets/book-corner-right.svg" alt="" />
            <img class="corner corner-bottom-right" src="assets/book-corner-left.svg" alt="" />
          </div>
        </div>
        <button type="button" class="spec-target ${bindingClass}" data-spec="binding" aria-label="View inserts specification"><span></span></button>
      </div>

      <div class="solid-face cover-exterior">
        <div class="foil-mark" aria-hidden="true"></div>
        <button type="button" class="spec-target spec-target-material" data-spec="material" aria-label="View material specification"><span></span></button>
        <button type="button" class="spec-target spec-target-foil" data-spec="foil" aria-label="View decoration specification"><span></span></button>
      </div>

      <div class="solid-edge edge-left"></div>
      <div class="solid-edge edge-right"></div>
      <div class="solid-edge edge-top"></div>
      <div class="solid-edge edge-bottom"></div>

      <div class="page-depth page-depth-outer"></div>
      <div class="page-depth page-depth-top"></div>
      <div class="page-depth page-depth-bottom"></div>
    </div>`;
}

// Builds the book DOM into `rotatorEl` and wires each hotspot to
// `onHotspotChange(fieldKey | null)`, called on hover/click/focus.
function buildBook(rotatorEl, onHotspotChange) {
  rotatorEl.innerHTML = `
    <div class="book-state">
      ${buildCoverFace("left")}
      <div class="spine" aria-hidden="true">
        <div class="spine-face spine-front"></div>
        <div class="spine-face spine-back"></div>
        <div class="spine-side spine-left"></div>
        <div class="spine-side spine-right"></div>
        <div class="spine-side spine-top"></div>
        <div class="spine-side spine-bottom"></div>
      </div>
      ${buildCoverFace("right")}
    </div>`;

  rotatorEl.querySelectorAll(".spec-target").forEach((target) => {
    const field = HOTSPOT_FIELD[target.dataset.spec];
    target.addEventListener("pointerdown", (e) => e.stopPropagation());
    target.addEventListener("click", (e) => {
      e.stopPropagation();
      onHotspotChange(field);
    });
    target.addEventListener("mouseenter", () => onHotspotChange(field));
    target.addEventListener("mouseleave", () => onHotspotChange(null));
    target.addEventListener("focus", () => onHotspotChange(field));
    target.addEventListener("blur", () => onHotspotChange(null));
  });
}

// Sets every CSS custom property the book's CSS reads, on `targetEl`
// (an ancestor of the book markup — the vars inherit down to every face).
function applyBookVars(targetEl, { geometry, rotation, openness, colors }) {
  const totalWidth = geometry.width * 2 + geometry.gap;
  const openProgress = openness / 100;
  const hingeAngle = 90 - openProgress * 80;
  const bookTurn = 90 - openProgress * 90;

  const vars = {
    "--rotate-x": `${rotation.x}deg`,
    "--rotate-y": `${rotation.y}deg`,
    "--w": `${geometry.width}px`,
    "--h": `${geometry.height}px`,
    "--t": `${geometry.thickness}px`,
    "--inset": `${geometry.inset}px`,
    "--gap": `${geometry.gap}px`,
    "--total-w": `${totalWidth}px`,
    "--book-turn": `${bookTurn}deg`,
    "--left-hinge": `${hingeAngle}deg`,
    "--right-hinge": `${hingeAngle * -1}deg`,
    "--cover-color": colors.cover,
    "--edge-color": colors.edge,
    "--foil-color": colors.foil,
  };
  for (const [prop, value] of Object.entries(vars)) {
    targetEl.style.setProperty(prop, value);
  }
}

// Wires pointer-drag rotation on `stageEl`. `getRotation`/`setRotation` read
// and write the caller's rotation state; `onChange` re-renders after a drag
// step. Returns `wasDragged()` so a click handler can ignore a drag-release.
function setupBookDrag(stageEl, getRotation, setRotation, onChange) {
  const pointer = { id: -1, x: 0, y: 0, rotation: getRotation() };
  let dragged = false;

  stageEl.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    stageEl.setPointerCapture(event.pointerId);
    pointer.id = event.pointerId;
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    pointer.rotation = getRotation();
    dragged = false;
  });

  stageEl.addEventListener("pointermove", (event) => {
    if (pointer.id !== event.pointerId) return;
    const deltaX = event.clientX - pointer.x;
    const deltaY = event.clientY - pointer.y;
    if (Math.hypot(deltaX, deltaY) > 4) dragged = true;
    setRotation({
      x: Math.max(-80, Math.min(80, pointer.rotation.x - deltaY * 0.35)),
      y: pointer.rotation.y + deltaX * 0.45,
    });
    onChange();
  });

  const endDrag = (event) => {
    if (pointer.id !== event.pointerId) return;
    stageEl.releasePointerCapture(event.pointerId);
    pointer.id = -1;
  };
  stageEl.addEventListener("pointerup", endDrag);
  stageEl.addEventListener("pointercancel", endDrag);

  return { wasDragged: () => dragged };
}
