// Customer Proof Viewer — interactive 3D book + real bindery spec categories
// (Material / Decoration / Inserts / Other, matching the internal Bindery
// Proofing tool's option editor) with comment + approve for a customer portal.
// Book rendering lives in book.js; option content lives in proof-data.js —
// both shared with setup.js, the staff-facing configurator for this data.

const OPTIONS = createOptions();

const state = {
  activeId: OPTIONS[0].id,
  rotation: { ...OPTIONS[0].rotation },
  openness: 0,
  activeHotspot: null,
  openCommentField: null,
  // option.id -> { status: 'pending' | 'approved' | 'changes', comments: { [field]: string[] } }
  byOption: Object.fromEntries(
    OPTIONS.map((o) => [o.id, { status: "pending", comments: {} }]),
  ),
};

function activeOption() {
  return OPTIONS.find((o) => o.id === state.activeId);
}

function activeState() {
  return state.byOption[state.activeId];
}

const el = {
  tabs: document.getElementById("optionTabs"),
  statusPill: document.getElementById("jobStatusPill"),
  bookRotator: document.getElementById("bookRotator"),
  bookButton: document.getElementById("bookButton"),
  specCard: document.getElementById("specCard"),
  stageHint: document.getElementById("stageHint"),
  specRows: document.getElementById("specRows"),
  approveBtn: document.getElementById("approveBtn"),
  requestChangesBtn: document.getElementById("requestChangesBtn"),
  resetViewBtn: document.getElementById("resetViewBtn"),
  opennessRange: document.getElementById("opennessRange"),
};

// ── Book ──────────────────────────────────────────────────────────────

function renderBook() {
  const opt = activeOption();
  applyBookVars(el.bookButton, {
    geometry: opt.geometry,
    rotation: state.rotation,
    openness: state.openness,
    colors: { cover: opt.cover, edge: opt.edge, foil: opt.foil },
  });
  el.bookButton.setAttribute("aria-label", state.openness >= 50 ? "Close the book" : "Open the book");
  el.stageHint.textContent = `${Math.round(state.openness)}% open · Drag to rotate · Hover to inspect`;
  el.opennessRange.value = String(state.openness);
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
  () => state.rotation,
  (next) => (state.rotation = next),
  renderBook,
);

// ── Spec sheet (full list + comments) ────────────────────────────────────

function renderSpecRows() {
  const opt = activeOption();
  const comments = activeState().comments;

  el.specRows.innerHTML = SPEC_FIELDS.map(({ key, label }) => {
    const value = opt[key];
    const rowComments = comments[key] || [];
    const isOpen = state.openCommentField === key;
    return `
      <div class="spec-row" data-field="${key}">
        <div class="spec-row-main">
          <div class="spec-row-text">
            <p class="spec-row-label type-body-label uppercase">${label}</p>
            <p class="spec-row-value type-body-md${value ? "" : " is-empty"}">${value || "Not part of this option"}</p>
          </div>
          <button type="button" class="icon-btn comment-toggle" data-toggle-comment="${key}" aria-label="${isOpen ? "Hide" : "Add"} comment on ${label}">
            <i class="fa-regular fa-message"></i>${rowComments.length ? `<span class="comment-count">${rowComments.length}</span>` : ""}
          </button>
        </div>
        ${isOpen ? renderCommentPanel(key, rowComments) : ""}
      </div>`;
  }).join("");

  el.specRows.querySelectorAll("[data-toggle-comment]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const key = btn.dataset.toggleComment;
      state.openCommentField = state.openCommentField === key ? null : key;
      renderSpecRows();
    });
  });

  el.specRows.querySelectorAll("[data-comment-form]").forEach((form) => {
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const key = form.dataset.commentForm;
      const textarea = form.querySelector("textarea");
      const text = textarea.value.trim();
      if (!text) return;
      const list = (comments[key] ||= []);
      list.push(text);
      renderSpecRows();
    });
  });
}

function renderCommentPanel(key, rowComments) {
  const list = rowComments
    .map((text) => `<div class="comment-item"><span class="comment-author">You</span>${escapeHtml(text)}</div>`)
    .join("");
  return `
    <div class="comment-panel">
      ${list ? `<div class="comment-list">${list}</div>` : ""}
      <form class="comment-form" data-comment-form="${key}">
        <textarea placeholder="Leave a note about this spec…" aria-label="Comment on ${key}"></textarea>
        <button type="submit" class="btn-secondary">Add comment</button>
      </form>
    </div>`;
}

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

// ── Tabs, status, approve ────────────────────────────────────────────────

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
      state.rotation = { ...activeOption().rotation };
      state.openness = 0;
      state.activeHotspot = null;
      state.openCommentField = null;
      renderAll();
    });
  });
}

const STATUS_META = {
  pending: { text: "Awaiting review", className: "pill" },
  approved: { text: "Approved", className: "pill pill-success" },
  changes: { text: "Changes requested", className: "pill pill-warn" },
};

function renderStatus() {
  const meta = STATUS_META[activeState().status];
  el.statusPill.className = `status-pill ${meta.className}`;
  el.statusPill.textContent = meta.text;
}

function setStatus(status) {
  activeState().status = status;
  renderStatus();
}

// ── Wiring ───────────────────────────────────────────────────────────────

function renderAll() {
  renderTabs();
  buildBook(el.bookRotator, setActiveHotspot);
  renderBook();
  renderSpecCard();
  renderSpecRows();
  renderStatus();
}

el.approveBtn.addEventListener("click", () => setStatus("approved"));
el.requestChangesBtn.addEventListener("click", () => setStatus("changes"));
el.resetViewBtn.addEventListener("click", () => {
  state.rotation = { ...activeOption().rotation };
  renderBook();
});
el.opennessRange.addEventListener("input", (event) => {
  state.openness = Number(event.target.value);
  renderBook();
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
