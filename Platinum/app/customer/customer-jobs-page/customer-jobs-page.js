/* ==================================================================
   CustomerJobsPage — prototype behavior. PROTOTYPE ONLY.
   In Angular: CustomerJobsPage (customer-jobs-page.component.ts).
   Here it reads shared/prototype/data.

   Simulated, following Core's component logic:
     • ?custId= loads the customer. A management group lists its
       properties' jobs (flag: confirm Core does the same).
     • Search: every word must appear in job #, description, production
       type, job type, notes or created date.
     • Column header menus (job-filters.css): every column header except
       Detail Quantity opens a popover. It sorts the table and, for Production
       Type, Job Type, Status, Shipped Quantity and the three dates, filters
       it. Checklists show cross-filtered counts (Inventory's Bookcloth
       pattern); active filters also show as removable chips under search.
       Default sort: Job #, newest first.
     • Column visibility: jobs-column-settings.js. Hiding a column clears
       its filter (and its sort), so you only filter what you can see.
     • Account team (Sales + Billing initials) beside the customer name.
     • Row checkboxes enable Print Job Tickets (toast only) and
       Create Shipment Tracker (opens shipment-tracker.js).
   ================================================================== */
MockData.ready.then(db => {
  const $ = sel => document.querySelector(sel);

  /* ── Load ── */
  const customer = db.find('customers', Proto.param('custId')) || db.find('customers', 10234);
  const group = customer.managementGroupId ? db.find('customers', customer.managementGroupId) : null;
  const customerIds = customer.managementGroupFlag
    ? db.where('customers', 'managementGroupId', customer.id).map(c => c.id)
    : [customer.id];
  const desc = (table, id) => (db.find(table, id) || {}).description || '';
  const jobs = db.all('jobs').filter(j => customerIds.includes(j.customerId)).map(j => ({
    ...j,
    productionType: desc('production-types', j.productionTypeId),
    jobType: desc('job-types', j.jobTypeId),
    notesText: db.where('job-notes', 'jobId', j.id).map(n => n.noteText).join(' '),
    ...derivedFields(j),
  }));

  /* Prototype-only: fields the filter bar needs that aren't columns on
     a Job. Flag: confirm Core can return these on the jobs list.
       details     one { detailNum, name, quantity } per job detail
                   (view-only column; not filterable)
       shippedQty  sum of ship-to quantities with a shipped package
       lastScanDate newest job-scans row (blank when the job has none)
       dates       normalized to YYYY-MM-DD so they compare as strings */
  function derivedFields(j) {
    const sum = list => list.reduce((t, n) => t + (Number(n) || 0), 0);
    const details = db.where('job-details', 'jobId', j.id)
      .map(d => ({ detailNum: d.detailNum, name: (d.detailGeneralData || {}).description || 'Untitled detail', quantity: (d.detailGeneralData || {}).quantity ?? '—' }))
      .sort((a, b) => a.detailNum - b.detailNum);
    const shippedQty = sum(db.where('job-ship-tos', 'jobId', j.id)
      .filter(st => db.where('job-ship-to-packages', 'shipToId', st.id).some(pkg => pkg.shippedDate))
      .map(st => st.quantity));
    const scans = db.where('job-scans', 'jobId', j.id).slice().sort((a, b) => String(a.at).localeCompare(String(b.at)));
    const last = scans[scans.length - 1];
    return {
      details,
      shippedQty,
      status: ShippingStatus.jobStatus(db, j),
      lastScanDate: last ? isoDate(last.at) : null,
      lastModified: isoDate(j.lastModifiedOn),
      createdOn: isoDate(j.createdOn),
    };
  }
  // "10/20/26" or "2026-10-14T08:10" → "2026-10-20"
  function isoDate(v) {
    if (!v) return null;
    const m = String(v).match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
    if (m) return `${m[3].length === 2 ? '20' + m[3] : m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
    return String(v).slice(0, 10);
  }

  document.title = `${customer.name} Jobs — Platinum`;
  Proto.fill($('.page-container'), { customer });
  $('[data-manage-account]').addEventListener('click', () => { location.href = Proto.url('customer', { custId: customer.id }); });
  // Account team (same as the job page): hide a role with no one assigned
  Proto.show($('[data-avatar="sales"]'), !!customer.salesPerson);
  Proto.show($('[data-avatar="billing"]'), !!customer.billingAssociation);

  /* ── Breadcrumbs (Core: CustomerBreadcrumbService with the jobs route) ── */
  const crumb = name => $(`[data-crumb="${name}"]`);
  Proto.show(crumb('group'), !!group);
  if (group) {
    crumb('group').querySelector('a').href = Proto.url('customer-jobs', { custId: group.id });
    crumb('group').querySelector('.breadcrumb-bar__label').textContent = `(${group.id}) ${group.name}`;
  }
  crumb('customer').querySelector('.breadcrumb-bar__label').textContent = `(${customer.id}) ${customer.name}`;

  /* ── Filter definitions (Angular: JobFilterBar's filter config) ──
     kind 'list'  → checklist of the values this customer's jobs hold
     kind 'range' → min/max per quantity field
     kind 'date'  → is before / is after / is between                 */
  const FILTERS = {
    jobTypeId:          { kind: 'list',  label: 'Job Type',        optionLabel: id => desc('job-types', id) },
    productionTypeId:   { kind: 'list',  label: 'Production Type', optionLabel: id => desc('production-types', id) },
    shippedQty:         { kind: 'range', label: 'Shipped Quantity', fields: { shippedQty: 'Shipped Quantity' } },
    status:             { kind: 'list',  label: 'Status',          optionLabel: v => v },
    lastScanDate:       { kind: 'date',  label: 'Last Scan Date' },
    lastModified:       { kind: 'date',  label: 'Last Modified' },
    createdOn:          { kind: 'date',  label: 'Date Created' },
  };
  const emptyFilter = def =>
    def.kind === 'list' ? []
    : def.kind === 'range' ? Object.fromEntries(Object.keys(def.fields).map(f => [f, { min: null, max: null }]))
    : { op: 'before', from: '', to: '' };

  /* Status dot: same .status-dot as the job page. Flag: the job page
     picks its dot from approval date, not the status word, so a list of
     statuses needs its own mapping. This one is a placeholder. */
  const STATUS_DOT = { 'Billed': 'status-dot--success', 'Proof Out': 'status-dot--warning', 'In Production': 'status-dot--info' };

  /* ── State ── */
  const state = {
    search: '', sortKey: 'id', sortDir: 'desc', checked: new Set(),
    filters: Object.fromEntries(Object.entries(FILTERS).map(([k, def]) => [k, emptyFilter(def)])),
  };

  const matchesSearch = job => {
    const words = state.search.toLowerCase().split(/\s+/).filter(Boolean);
    const haystack = [job.id, job.jobDescription, job.productionType, job.jobType, job.notesText, job.createdOn].join(' ').toLowerCase();
    return words.every(w => haystack.includes(w));
  };

  const isActive = key => {
    const def = FILTERS[key], f = state.filters[key];
    if (def.kind === 'list') return f.length > 0;
    if (def.kind === 'range') return Object.values(f).some(r => r.min != null || r.max != null);
    return !!f.from && (f.op !== 'between' || !!f.to);
  };

  function matchesOne(job, key) {
    if (!isActive(key)) return true;
    const def = FILTERS[key], f = state.filters[key];
    if (def.kind === 'list') return f.includes(job[key]);
    if (def.kind === 'range') {
      return Object.entries(f).every(([field, r]) =>
        (r.min == null || job[field] >= r.min) && (r.max == null || job[field] <= r.max));
    }
    const v = job[key];
    if (!v) return false;                    // no date → can't satisfy a date filter
    if (f.op === 'before') return v < f.from;
    if (f.op === 'after') return v > f.from;
    const [lo, hi] = [f.from, f.to].sort();  // "between" is inclusive, either order
    return v >= lo && v <= hi;
  }
  // `except`: leave one filter out, so a checklist's counts ignore its own picks
  const matchesFilters = (job, except) => Object.keys(FILTERS).every(k => k === except || matchesOne(job, k));
  const blank = v => v == null || v === '';
  const compare = (a, b) => {
    const x = a[state.sortKey], y = b[state.sortKey];
    if (blank(x) !== blank(y)) return blank(x) ? 1 : -1;   // blanks last, either direction
    const c = typeof x === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true });
    return (c || a.id - b.id) * (state.sortDir === 'asc' ? 1 : -1);
  };

  /* ── Render ── */
  const tbody = $('[data-list="jobs"]');

  function render() {
    const shown = jobs.filter(j => matchesSearch(j) && matchesFilters(j)).sort(compare);

    Proto.list(tbody, tbody.querySelector(':scope > template'), shown, (row, job) => {
      row.querySelectorAll('[data-job-link]').forEach(a => { a.href = Proto.url('job', { jobId: job.id }); });
      const detailList = row.querySelector('[data-list="details"]');
      Proto.list(detailList, detailList.querySelector(':scope > template'), job.details, (li, d) => {
        li.title = `(${d.detailNum}) ${d.name}: ${d.quantity}`;  // full text for truncated names
      });
      const dot = row.querySelector('[data-status-dot]');
      if (STATUS_DOT[job.status]) dot.classList.add(STATUS_DOT[job.status]);
      // Core: the .cb-zone cell takes the click, not the checkbox itself
      const box = row.querySelector('.row-select');
      box.checked = state.checked.has(job.id);
      row.querySelector('.cb-zone').addEventListener('click', () => {
        box.checked = !box.checked;
        box.checked ? state.checked.add(job.id) : state.checked.delete(job.id);
        updateSelection(shown);
      });
      row.querySelector('.print-zone').addEventListener('click', () => Toastr.success(`Printing the job ticket for ${job.id}`));
    });

    // Result count + empty message (Core: jobResultCountLabel / emptyJobsMessage)
    const total = jobs.length;
    const resultCount = total === 0 ? '0 jobs'
      : shown.length === total ? `${total} job${total === 1 ? '' : 's'}`
      : `${shown.length} of ${total} jobs`;
    const hasSearch = !!state.search.trim();
    const hasFilters = Object.keys(FILTERS).some(isActive);
    const emptyMessage = total === 0 ? 'No jobs found for this customer.'
      : hasSearch && hasFilters ? 'No jobs match your search and filters.'
      : hasSearch ? 'No jobs match your search.' : 'No jobs match the current filters.';
    Proto.fill($('.job-search-row'), { resultCount });
    $('#jobs-empty').textContent = emptyMessage;
    Proto.show($('#jobs-empty'), shown.length === 0);

    renderFilterBar();

    updateSelection(shown);
  }

  function updateSelection(shown) {
    const n = state.checked.size;
    $('[data-print-selected]').disabled = n === 0;
    $('[data-create-tracker]').disabled = n === 0;
    $('#select-all').checked = shown.length > 0 && shown.every(j => state.checked.has(j.id));
  }

  function toggleFilter(key, id) {
    const list = state.filters[key];
    const i = list.indexOf(id);
    i >= 0 ? list.splice(i, 1) : list.push(id);
    render();
  }

  function clearFilter(key) {
    state.filters[key] = emptyFilter(FILTERS[key]);
    render();
  }

  /* ── Render header menus (sort + filter state) and the chip row ── */
  const fmtDate = iso => new Date(iso + 'T00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  const fmtRange = r => r.min != null && r.max != null ? `${r.min} to ${r.max}` : r.min != null ? `at least ${r.min}` : `at most ${r.max}`;

  function renderFilterBar() {
    // Sort state on every column header menu
    document.querySelectorAll('[data-column-menu]').forEach(menu => {
      const active = menu.dataset.sortKey === state.sortKey;
      menu.closest('th').setAttribute('aria-sort', active ? (state.sortDir === 'asc' ? 'ascending' : 'descending') : 'none');
      const icon = menu.querySelector('[data-sort-icon]');
      Proto.show(icon, active);
      icon.classList.toggle('fa-arrow-up', active && state.sortDir === 'asc');
      icon.classList.toggle('fa-arrow-down', active && state.sortDir === 'desc');
      menu.querySelectorAll('[data-sort-dir]').forEach(opt =>
        opt.setAttribute('aria-pressed', String(active && opt.dataset.sortDir === state.sortDir)));
    });

    document.querySelectorAll('[data-filter]').forEach(menu => {
      const key = menu.dataset.filter, def = FILTERS[key], f = state.filters[key];
      const count = def.kind === 'list' ? f.length
        : def.kind === 'range' ? Object.values(f).filter(r => r.min != null || r.max != null).length : 0;
      menu.querySelector('.filter-btn').classList.toggle('is-active', isActive(key));
      const badge = menu.querySelector('[data-filter-count]');
      badge.textContent = count;
      Proto.show(badge, count > 0);

      if (def.kind === 'list') {
        // Count = jobs that would show with this value, given search + every other filter
        const base = jobs.filter(j => matchesSearch(j) && matchesFilters(j, key));
        menu.querySelectorAll('.filter-option').forEach(row => {
          const input = row.querySelector('input');
          const value = optionValue(key, input.value);
          const n = base.filter(j => j[key] === value).length;
          input.checked = f.includes(value);
          row.querySelector('[data-field="count"]').textContent = n;
          row.classList.toggle('is-zero', n === 0);
        });
      } else if (def.kind === 'range') {
        menu.querySelectorAll('[data-range]').forEach(input => {
          const v = f[input.dataset.range][input.dataset.bound];
          const want = v == null ? '' : String(v);
          if (input.value !== want) input.value = want;
        });
      } else {
        const sync = (el, v) => { if (el.value !== v) el.value = v; };
        sync(menu.querySelector('[data-date-op]'), f.op);
        sync(menu.querySelector('[data-date-from]'), f.from);
        sync(menu.querySelector('[data-date-to]'), f.to);
        Proto.show(menu.querySelector('[data-date-and]'), f.op === 'between');
        Proto.show(menu.querySelector('[data-date-to]'), f.op === 'between');
      }
    });

    // Chips: one per checked value, one per active range field, one per date filter
    const chips = [];
    Object.entries(FILTERS).forEach(([key, def]) => {
      if (!isActive(key)) return;
      const f = state.filters[key];
      if (def.kind === 'list') {
        f.forEach(v => chips.push({ label: def.label + ':', value: def.optionLabel(v), dot: key === 'status' ? (STATUS_DOT[v] || '') : null, remove: () => toggleFilter(key, v) }));
      } else if (def.kind === 'range') {
        Object.entries(f).forEach(([field, r]) => {
          if (r.min == null && r.max == null) return;
          chips.push({ label: def.fields[field] + ':', value: fmtRange(r), remove: () => { f[field] = { min: null, max: null }; render(); } });
        });
      } else {
        const value = f.op === 'between' ? `${fmtDate([f.from, f.to].sort()[0])} – ${fmtDate([f.from, f.to].sort()[1])}` : `${f.op} ${fmtDate(f.from)}`;
        chips.push({ label: def.label + ':', value, remove: () => clearFilter(key) });
      }
    });
    const chipList = $('[data-list="filterChips"]');
    Proto.list(chipList, chipList.querySelector(':scope > template'), chips, (chip, c) => {
      const dot = chip.querySelector('[data-status-dot]');
      Proto.show(dot, c.dot != null);
      if (c.dot) dot.classList.add(c.dot);
      chip.querySelector('.chip-x').addEventListener('click', c.remove);
    });
    Proto.show($('[data-filter-chips]'), chips.length > 0);
  }

  // Checkbox values are strings; ids in the data are numbers
  const optionValue = (key, raw) => key === 'status' ? raw : Number(raw);

  /* ── Wire up ── */
  const search = $('[data-job-search]');
  search.addEventListener('input', () => { state.search = search.value; Proto.show($('[data-job-search-clear]'), !!search.value); render(); });
  search.addEventListener('keydown', e => { if (e.key === 'Escape') $('[data-job-search-clear]').click(); });
  $('[data-job-search-clear]').addEventListener('click', () => { search.value = ''; state.search = ''; Proto.show($('[data-job-search-clear]'), false); render(); });

  /* Column chips. Every chip opens its popover and sorts; chips with
     data-filter also filter. Checklist options = the values this
     customer's jobs hold (built once; render() updates checked state +
     counts in place). */
  let openMenu = null;
  const closeMenu = () => {
    if (!openMenu) return;
    openMenu.classList.remove('is-open');
    openMenu.querySelector('[data-filter-popover]').hidden = true;
    openMenu.querySelector('[data-filter-toggle]').setAttribute('aria-expanded', 'false');
    openMenu = null;
  };

  document.querySelectorAll('[data-column-menu]').forEach(menu => {
    const key = menu.dataset.filter, def = FILTERS[key];
    const btn = menu.querySelector('[data-filter-toggle]');
    const popover = menu.querySelector('[data-filter-popover]');

    btn.addEventListener('click', e => {
      e.stopPropagation();
      const wasOpen = openMenu === menu;
      closeMenu();
      if (wasOpen) return;
      menu.classList.add('is-open');
      popover.hidden = false;
      btn.setAttribute('aria-expanded', 'true');
      openMenu = menu;
      popover.querySelector('button, input, select')?.focus();
    });
    popover.addEventListener('click', e => e.stopPropagation());

    menu.querySelectorAll('[data-sort-dir]').forEach(opt => opt.addEventListener('click', () => {
      state.sortKey = menu.dataset.sortKey;
      state.sortDir = opt.dataset.sortDir;
      closeMenu();
      render();
    }));

    if (!def) return;  // sort-only chip (Job #, Description)
    menu.querySelector('[data-filter-none]').addEventListener('click', () => clearFilter(key));

    if (def.kind === 'list') {
      const values = [...new Set(jobs.map(j => j[key]))]
        .filter(v => v != null && v !== '')
        .map(v => ({ value: v, label: def.optionLabel(v), count: '' }))
        .sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
      const list = menu.querySelector('[data-filter-options]');
      Proto.list(list, list.querySelector(':scope > template'), values, (row, o) => {
        const input = row.querySelector('input');
        input.value = o.value;
        input.addEventListener('change', () => toggleFilter(key, o.value));
        const dot = row.querySelector('[data-status-dot]');
        if (dot && STATUS_DOT[o.value]) dot.classList.add(STATUS_DOT[o.value]);
      });
      menu.querySelector('[data-filter-all]').addEventListener('click', () => {
        state.filters[key] = values.map(o => o.value);
        render();
      });
    } else if (def.kind === 'range') {
      menu.querySelectorAll('[data-range]').forEach(input => input.addEventListener('input', () => {
        const n = input.value === '' ? null : Number(input.value);
        state.filters[key][input.dataset.range][input.dataset.bound] = Number.isFinite(n) ? n : null;
        render();
      }));
    } else {
      const f = () => state.filters[key];
      menu.querySelector('[data-date-op]').addEventListener('change', e => { f().op = e.target.value; render(); });
      menu.querySelector('[data-date-from]').addEventListener('change', e => { f().from = e.target.value; render(); });
      menu.querySelector('[data-date-to]').addEventListener('change', e => { f().to = e.target.value; render(); });
    }
  });
  document.addEventListener('click', closeMenu);
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || !openMenu) return;
    const btn = openMenu.querySelector('[data-filter-toggle]');
    closeMenu();
    btn.focus();
  });
  /* Hiding a column (jobs-column-settings.js) clears its filter and
     its sort — a column can only be filtered while it's visible. */
  document.addEventListener('jobs-column:hidden', e => {
    const menu = document.querySelector(`.jobs-col-${e.detail.col} [data-column-menu]`);
    if (!menu) return;
    const key = menu.dataset.filter;
    const hadFilter = key && isActive(key);
    if (key) state.filters[key] = emptyFilter(FILTERS[key]);
    if (state.sortKey === menu.dataset.sortKey) { state.sortKey = 'id'; state.sortDir = 'desc'; }
    if (openMenu === menu) closeMenu();
    render();
    if (hadFilter) Toastr.warning(`Removed the ${FILTERS[key].label} filter because its column is hidden.`);
  });

  $('[data-filter-clear-all]').addEventListener('click', () => {
    Object.entries(FILTERS).forEach(([k, def]) => { state.filters[k] = emptyFilter(def); });
    render();
  });

  $('.th-cb .cb-zone').addEventListener('click', () => {
    const selectAll = $('#select-all');
    selectAll.checked = !selectAll.checked;
    const shown = jobs.filter(j => matchesSearch(j) && matchesFilters(j));
    shown.forEach(j => selectAll.checked ? state.checked.add(j.id) : state.checked.delete(j.id));
    render();
  });
  $('[data-print-selected]').addEventListener('click', () => Toastr.success(`Printing ${state.checked.size} job ticket${state.checked.size === 1 ? '' : 's'}`));
  // Create Shipment Tracker → shipment-tracker.js, seeded with the selected rows
  $('[data-create-tracker]').addEventListener('click', () => ShipmentTracker.open([...state.checked]));
  document.addEventListener('shipment-tracker:created', () => { state.checked.clear(); render(); });

  render();
});
