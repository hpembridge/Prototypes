/* ============================================================
   Messaging prototype — interaction simulation only.
   No data layer: every pane is static markup in index.html and
   this file only shows/hides it and flips state attributes.
   Everything here would become Angular state / event handlers.
   ============================================================ */

const column      = document.querySelector('.inbox-column');
const sections    = document.querySelector('[data-msg-sections]');
const panes       = document.querySelectorAll('.thread-pane');
const bell        = document.querySelector('.sb-bell');
const bellBadge   = document.querySelector('.sb-bell__badge');

/* ── Show one pane (Angular: router outlet / selected thread) ── */
function openPane(paneId, row = null) {
  panes.forEach(pane => { pane.hidden = pane.id !== paneId; });
  scrollToLatest(document.getElementById(paneId));
  column.querySelectorAll('.msg-row').forEach(r => {
    r.setAttribute('aria-current', r === row ? 'true' : 'false');
  });
}

/* Threads open at the newest message */
function scrollToLatest(pane) {
  const timeline = pane.querySelector('.thread-timeline');
  if (timeline) timeline.scrollTop = timeline.scrollHeight;
}

/* Opening a chat reads it: its dot goes away.
   Rows that open a real pane share read state (same chat in a
   board and in search). Placeholder rows only clear themselves. */
function selectRow(row) {
  const paneId = row.dataset.pane;
  const same = paneId === 'pane-placeholder'
    ? [row]
    : column.querySelectorAll(`.msg-row[data-pane="${paneId}"]`);
  same.forEach(r => r.querySelector('.msg-dot')?.remove());
  openPane(paneId, row);
  updateBell();
}

/* ── Bell badge = chats where you were mentioned ─────────── */
function updateBell() {
  // The sidebar bell was replaced by the shared side nav's Activity item,
  // which has no badge yet. Skip until a badge is added there.
  if (!bell || !bellBadge) return;
  const count = sections.querySelectorAll('.board-section:not([hidden]) .msg-dot--mention, .msg-section .msg-dot--mention').length;
  bellBadge.textContent = count;
  bellBadge.hidden = count === 0;
  bell.setAttribute('aria-label', `Inbox, ${count} mentions`);
}

column.addEventListener('click', event => {
  const row = event.target.closest('.msg-row');
  if (row) selectRow(row);
});

/* ── Arrow keys move through visible rows ────────────────── */
column.addEventListener('keydown', event => {
  if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
  const rows = [...column.querySelectorAll('.msg-row')].filter(r => r.offsetParent !== null);
  const index = rows.indexOf(document.activeElement);
  if (index === -1) return;
  event.preventDefault();
  const next = rows[index + (event.key === 'ArrowDown' ? 1 : -1)];
  if (next) { next.focus(); selectRow(next); }
});

/* ── Unread / Mentions filters (toggle; one at a time) ───── */
const msgFilters = document.querySelectorAll('[data-msg-filter]');
function setFilter(value) {
  if (value) sections.dataset.filter = value;
  else delete sections.dataset.filter;
  msgFilters.forEach(b => b.setAttribute('aria-pressed', b.dataset.msgFilter === value));
}
msgFilters.forEach(btn => {
  btn.addEventListener('click', () => {
    setFilter(sections.dataset.filter === btn.dataset.msgFilter ? null : btn.dataset.msgFilter);
  });
});
document.querySelector('[data-clear-msg-filter]').addEventListener('click', () => setFilter(null));

/* ── Search: shows every match, even hidden or unwatched ─── */
const search  = document.querySelector('[data-msg-search]');
const results = document.querySelector('[data-search-results]');
search.addEventListener('input', () => {
  const q = search.value.trim().toLowerCase();
  results.hidden = q === '';
  sections.hidden = q !== '';
  results.querySelectorAll('li').forEach(li => {
    li.hidden = !li.querySelector('.msg-row').dataset.searchText.includes(q);
  });
});

/* ── Customer groups: collapse / expand jobs ─────────────── */
document.querySelectorAll('.customer-group__toggle').forEach(btn => {
  btn.addEventListener('click', () => {
    const expanded = btn.getAttribute('aria-expanded') !== 'true';
    btn.setAttribute('aria-expanded', expanded);
    btn.setAttribute('aria-label', btn.getAttribute('aria-label').replace(/^(Collapse|Expand)/, expanded ? 'Collapse' : 'Expand'));
  });
});

/* ── Messages menu: mark all read + boards in Messages ───── */
document.querySelector('[data-mark-all-read]').addEventListener('click', event => {
  column.querySelectorAll('.msg-dot').forEach(dot => dot.remove());
  event.target.closest('details').open = false;
  updateBell();
});

// Adding a board = watching every job on it (Angular: user setting)
document.querySelectorAll('[data-board-toggle]').forEach(box => {
  box.addEventListener('change', () => {
    document.getElementById(box.dataset.boardToggle).hidden = !box.checked;
    updateBell();
  });
});

// Close the menu on outside click
document.addEventListener('click', event => {
  document.querySelectorAll('details.menu[open]').forEach(menu => {
    if (!menu.contains(event.target)) menu.open = false;
  });
});

/* ── Links that open another pane (crumbs, record links) ─── */
document.addEventListener('click', event => {
  const opener = event.target.closest('[data-open-pane]');
  if (!opener) return;
  event.preventDefault();
  const paneId = opener.dataset.openPane;
  const row = sections.querySelector(`.msg-row[data-pane="${paneId}"]`);
  if (row) selectRow(row); else openPane(paneId);

});

// Prototype only: other links don't navigate
document.querySelectorAll('a.record-link:not([data-open-pane]), .thread-header__actions a, a.panel-link')
  .forEach(link => link.addEventListener('click', event => event.preventDefault()));

/* ── Context panel: expand a stage ───────────────────────── */
document.addEventListener('click', event => {
  const stage = event.target.closest('.ctx-stage');
  if (stage) {
    const expanded = stage.getAttribute('aria-expanded') !== 'true';
    stage.setAttribute('aria-expanded', expanded);
    stage.nextElementSibling.hidden = !expanded;
  }
});

/* ── Recently Visited: filter by kind ────────────────────── */
document.querySelectorAll('[data-recent-filter]').forEach(btn => {
  btn.addEventListener('click', () => {
    const kind = btn.dataset.recentFilter;
    document.querySelectorAll('[data-recent-filter]').forEach(b => b.setAttribute('aria-pressed', b === btn));
    document.querySelectorAll('.recent-row').forEach(row => {
      row.parentElement.hidden = kind !== 'all' && row.dataset.kind !== kind;
    });
    // Hide a day with nothing left in it
    document.querySelectorAll('.recent-list').forEach(list => {
      list.previousElementSibling.hidden = !list.querySelector('li:not([hidden])');
    });
  });
});

/* ── Sent message: clone the template into the thread ────── */
const sentTemplate = document.getElementById('sent-message-template');
function addSentMessage(pane, text) {
  const message = sentTemplate.content.cloneNode(true);
  message.querySelector('.message__time').textContent =
    new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  message.querySelector('.message__body').textContent = text;
  pane.querySelector('.thread-timeline').append(message);
  scrollToLatest(pane);
}

/* ── Composer: send, and @ opens the mention menu ────────── */
document.querySelectorAll('[data-composer]').forEach(form => {
  const input = form.querySelector('.composer__input');
  const menu  = form.querySelector('.mention-menu');

  form.addEventListener('submit', event => {
    event.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    addSentMessage(form.closest('.thread-pane'), text);
    input.value = '';
    if (menu) menu.hidden = true;
  });

  // Enter sends, Shift+Enter adds a line
  input.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
    event.preventDefault();
    if (!menu || menu.hidden) form.requestSubmit();
  });

  if (!menu) return;

  input.addEventListener('input', () => {
    menu.hidden = !/(^|\s)@\S*$/.test(input.value);
  });

  input.addEventListener('keydown', event => {
    if (event.key === 'Escape') menu.hidden = true;
  });

  menu.addEventListener('click', event => {
    const option = event.target.closest('[data-insert]');
    if (!option) return;
    input.value = input.value.replace(/@\S*$/, option.dataset.insert + ' ');
    menu.hidden = true;
    input.focus();
  });
});

/* ── Initial state: nothing selected (pane-none) ──────────── */
updateBell();
