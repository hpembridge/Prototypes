/* ==================================================================
   ProofDesk — prototype behavior. PROTOTYPE ONLY.
   Nothing here does proofing work; every count, row and chart in the
   page is static.

   - Views: Dashboard (#home) and Analytics (#dashboard) are tabs; the
     Workbench (#workspace) is a drill-in page opened from a proof, with
     a back link and no tab row.
     Angular: child routes + ProofStateService.setView(); workbench/:id.
     The Queue/History view (#queue) is still in the markup but has no tab.
   - [data-go-view] jumps to a view (a My Proofs row, Close Sheet, Open).
   - Role switcher (Admin / User) hides [data-admin-only]
     (Core: @if state.isAdmin() / canViewDashboard(), adminGuard).
   - Settings aside tabs show one section at a time.
   - Dashboard proofs table: Status and Mode (one of each at a time,
     press again to clear), Submitted by (multi-select menu) and Show
     completed filter the rows; each group's counts follow the others
     (Angular: signals feeding filteredMyProofs()).
   - Workbench: Type filter (Must fix / Consistency) always shows; rows
     with a decision (Done / Bypass / Ask Client radio) hide unless Show
     completed is on, which also shows the Decision filter. Counts follow
     the other group's choice.
     (Core: state.hideResolved / activeFilter.)
   - Split buttons (.btn-split): the caret opens the menu; any other
     click closes it (Core: <multi-option-button>).
   - Proof job window: minimize and close (Core: ProofJobTrackerService
     collapsed / close()).
   Modals and the aside use shared/components/modal-shell (openModal / closeModal).
   ================================================================== */
(function () {
  const VIEWS = {
    home:      {},
    workspace: {},
    queue:     {},
    dashboard: { adminOnly: true },
  };
  let role = 'admin';
  let statusFilter = null;
  let modeFilter = null;

  function setView(name) {
    if (!VIEWS[name] || (VIEWS[name].adminOnly && role !== 'admin')) name = 'home';

    document.querySelectorAll('[data-view]').forEach(view => { view.hidden = view.dataset.view !== name; });
    document.querySelectorAll('[data-view-tab]').forEach(tab => {
      const active = tab.dataset.viewTab === name;
      tab.classList.toggle('active', active);
      if (active) tab.setAttribute('aria-current', 'page');
      else tab.removeAttribute('aria-current');
    });
    document.querySelector('[data-desk-tabs]').hidden = role !== 'admin' || name === 'workspace';

    if (location.hash !== '#' + name) history.replaceState(null, '', '#' + name);
    document.querySelector('.app-content-body')?.scrollTo({ top: 0 });
  }

  function setRole(next) {
    role = next;
    document.querySelectorAll('[data-role-switch]').forEach(btn => {
      const active = btn.dataset.roleSwitch === role;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active);
    });
    document.querySelectorAll('[data-admin-only]').forEach(el => { el.hidden = role !== 'admin'; });
    if (role !== 'admin') closeModal('settings');
    setView(location.hash.slice(1));
  }

  function setSettingsTab(name) {
    document.querySelectorAll('[data-settings-tab]').forEach(tab => tab.classList.toggle('active', tab.dataset.settingsTab === name));
    document.querySelectorAll('[data-settings-panel]').forEach(panel => { panel.hidden = panel.dataset.settingsPanel !== name; });
  }

  function filterMyProofs() {
    const showCompleted = document.querySelector('[data-show-completed]').checked;
    const submitters = [...document.querySelectorAll('[data-submitter-option]:checked')].map(box => box.value);

    const statusCounts = {};
    const modeCounts = {};
    let shown = 0;
    document.querySelectorAll('.my-proofs-table [data-status]').forEach(row => {
      const { status, mode, submitter } = row.dataset;
      const submitterOk = !submitters.length || submitters.includes(submitter);
      const statusOk = !statusFilter || status === statusFilter;
      const modeOk = !modeFilter || mode === modeFilter;
      // Each group counts against the other group's choice
      if (submitterOk && modeOk) statusCounts[status] = (statusCounts[status] || 0) + 1;
      if (submitterOk && statusOk) modeCounts[mode] = (modeCounts[mode] || 0) + 1;
      const visible = submitterOk && statusOk && modeOk
        && (showCompleted || status !== 'done' || statusFilter === 'done');
      row.hidden = !visible;
      if (visible) shown++;
    });

    document.querySelectorAll('[data-status-filter]').forEach(btn => {
      btn.setAttribute('aria-pressed', btn.dataset.statusFilter === statusFilter);
      btn.querySelector('.proof-filter__count').textContent = statusCounts[btn.dataset.statusFilter] || 0;
    });
    document.querySelectorAll('[data-mode-filter]').forEach(btn => {
      btn.setAttribute('aria-pressed', btn.dataset.modeFilter === modeFilter);
      btn.querySelector('.proof-filter__count').textContent = modeCounts[btn.dataset.modeFilter] || 0;
    });
    document.querySelector('[data-proofs-count]').textContent = shown;

    const badge = document.querySelector('[data-submitter-count]');
    badge.textContent = submitters.length;
    badge.hidden = !submitters.length;
    document.querySelector('[data-submitter-toggle]').classList.toggle('is-active', submitters.length > 0);
  }

  function setSubmitterMenu(open) {
    const menu = document.querySelector('[data-submitter-menu]');
    menu.classList.toggle('is-open', open);
    menu.querySelector('[data-submitter-popover]').hidden = !open;
    menu.querySelector('[data-submitter-toggle]').setAttribute('aria-expanded', open);
  }

  let wbDecisionFilter = null;
  let wbTypeFilter = null;

  function refreshCorrections() {
    const showCompleted = document.querySelector('[data-wb-show-completed]').checked;
    if (!showCompleted) wbDecisionFilter = null;
    document.querySelectorAll('[data-wb-decision-group]').forEach(el => { el.hidden = !showCompleted; });

    const typeCounts = {};
    const decisionCounts = {};
    let shown = 0;
    document.querySelectorAll('.workbench-table tbody tr').forEach(row => {
      const kind = row.dataset.kind;
      const decision = row.querySelector('input[type="radio"]:checked')?.value || '';
      const typeOk = !wbTypeFilter || kind === wbTypeFilter;
      const decisionOk = showCompleted ? !wbDecisionFilter || decision === wbDecisionFilter : !decision;
      // Each group counts against the other group's choice
      if (decisionOk) typeCounts[kind] = (typeCounts[kind] || 0) + 1;
      if (typeOk && decision) decisionCounts[decision] = (decisionCounts[decision] || 0) + 1;
      const visible = typeOk && decisionOk;
      row.hidden = !visible;
      row.classList.remove('row-leaving');
      if (visible) shown++;
    });

    document.querySelectorAll('[data-wb-type-filter]').forEach(btn => {
      btn.setAttribute('aria-pressed', btn.dataset.wbTypeFilter === wbTypeFilter);
      btn.querySelector('.proof-filter__count').textContent = typeCounts[btn.dataset.wbTypeFilter] || 0;
    });
    document.querySelectorAll('[data-wb-decision-filter]').forEach(btn => {
      btn.setAttribute('aria-pressed', btn.dataset.wbDecisionFilter === wbDecisionFilter);
      btn.querySelector('.proof-filter__count').textContent = decisionCounts[btn.dataset.wbDecisionFilter] || 0;
    });
    document.querySelector('.workbench-table').closest('.table-section').querySelector('.empty-state-text').hidden = shown > 0;
  }

  /* Picking a decision with Show completed off: the row shows its choice,
     then fades (row-leaving, 250ms in workbench.css), then hides. */
  function decide(row) {
    if (document.querySelector('[data-wb-show-completed]').checked) return refreshCorrections();
    clearTimeout(row._leaveTimer);
    row._leaveTimer = setTimeout(() => {
      row.classList.add('row-leaving');
      row._leaveTimer = setTimeout(refreshCorrections, 250);
    }, 600);
  }

  function toggleProofJobs(button) {
    const list = document.querySelector('.proof-jobs-list');
    list.hidden = !list.hidden;
    const label = list.hidden ? 'Show proofs' : 'Minimize';
    button.setAttribute('aria-expanded', !list.hidden);
    button.title = label;
    button.setAttribute('aria-label', label);
    button.querySelector('i').className = 'fa-solid ' + (list.hidden ? 'fa-chevron-up' : 'fa-chevron-down');
  }

  document.addEventListener('click', event => {
    const tab = event.target.closest('[data-view-tab]');
    if (tab) return setView(tab.dataset.viewTab);

    const go = event.target.closest('[data-go-view]');
    if (go) {
      return setView(go.dataset.goView);
    }

    const roleBtn = event.target.closest('[data-role-switch]');
    if (roleBtn) return setRole(roleBtn.dataset.roleSwitch);

    const settingsTab = event.target.closest('[data-settings-tab]');
    if (settingsTab) return setSettingsTab(settingsTab.dataset.settingsTab);

    if (event.target.closest('[data-submitter-toggle]')) {
      return setSubmitterMenu(document.querySelector('[data-submitter-popover]').hidden);
    }
    const allOrNone = event.target.closest('[data-submitter-all], [data-submitter-none]');
    if (allOrNone) {
      const checked = allOrNone.matches('[data-submitter-all]');
      document.querySelectorAll('[data-submitter-option]').forEach(box => { box.checked = checked; });
      return filterMyProofs();
    }
    if (!event.target.closest('[data-submitter-menu]')) setSubmitterMenu(false);

    const modeBtn = event.target.closest('[data-mode-filter]');
    if (modeBtn) {
      modeFilter = modeFilter === modeBtn.dataset.modeFilter ? null : modeBtn.dataset.modeFilter;
      return filterMyProofs();
    }

    const statusBtn = event.target.closest('[data-status-filter]');
    if (statusBtn) {
      statusFilter = statusFilter === statusBtn.dataset.statusFilter ? null : statusBtn.dataset.statusFilter;
      return filterMyProofs();
    }

    const splitToggle = event.target.closest('[data-split-toggle]');
    document.querySelectorAll('.btn-split-menu.open').forEach(menu => {
      if (!splitToggle || menu !== splitToggle.nextElementSibling) {
        menu.classList.remove('open');
        menu.previousElementSibling.setAttribute('aria-expanded', 'false');
      }
    });
    if (splitToggle) {
      const open = splitToggle.nextElementSibling.classList.toggle('open');
      return splitToggle.setAttribute('aria-expanded', open);
    }

    const typeFilter = event.target.closest('[data-wb-type-filter]');
    if (typeFilter) {
      wbTypeFilter = wbTypeFilter === typeFilter.dataset.wbTypeFilter ? null : typeFilter.dataset.wbTypeFilter;
      return refreshCorrections();
    }

    const decisionFilter = event.target.closest('[data-wb-decision-filter]');
    if (decisionFilter) {
      wbDecisionFilter = wbDecisionFilter === decisionFilter.dataset.wbDecisionFilter ? null : decisionFilter.dataset.wbDecisionFilter;
      return refreshCorrections();
    }

    const jobsToggle = event.target.closest('[data-proof-jobs-toggle]');
    if (jobsToggle) return toggleProofJobs(jobsToggle);

    if (event.target.closest('[data-proof-jobs-close]')) document.querySelector('[data-proof-jobs]').hidden = true;
  });

  document.addEventListener('change', event => {
    if (event.target.matches('[data-show-completed], [data-submitter-option]')) filterMyProofs();
    if (event.target.matches('[data-wb-show-completed]')) refreshCorrections();
    if (event.target.matches('.workbench-table input[type="radio"]')) decide(event.target.closest('tr'));
  });

  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') setSubmitterMenu(false);
  });

  window.addEventListener('hashchange', () => setView(location.hash.slice(1)));
  setRole('admin');
  filterMyProofs();
  refreshCorrections();
})();
