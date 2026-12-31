/* ==================================================================
   JobShippingLabelsPage — prototype behavior. PROTOTYPE ONLY.
   Reads shared/prototype/data. Table behavior (select, edit, bulk edit)
   is shared/components/ship-to-table/ship-to-table.js.

   Here: loading the job (?jobId=) and the job it ships with, sorting
   addresses into the job tables and the shared table, working out the
   boxes, printing (Core sends ZPL to a Zebra printer) and marking a
   job as shipped.
   ================================================================== */
MockData.ready.then(db => {
  const $ = sel => document.querySelector(sel);

  /* ── Jobs: the one opened and its ship-with, lowest number first, so
     either job number gives the same page ── */
  const opened = db.find('jobs', Proto.param('jobId')) || db.all('jobs')[0];
  let jobs = [];
  function loadJobs() {
    const shipWith = ShipWith.get(db, opened.id);
    jobs = [opened, ...(shipWith ? [db.find('jobs', shipWith)] : [])].sort((a, b) => a.id - b.id);
  }

  /* ── Job header ── */
  const SHIPPING_NOTE = 3;   // job-note-types.csv
  function renderHeader() {
    document.title = `Shipping Labels ${jobs.map(job => job.id).join(' + ')} — Platinum`;
    const list = $('[data-list="jobs"]');
    const views = jobs.map(job => ({ job: { ...job, targetDate: job.targetDate || '—' }, customer: db.find('customers', job.customerId) }));
    Proto.list(list, list.querySelector(':scope > template'), views, (card, { job, customer }) => {
      card.querySelector('[data-customer-link]').href = Proto.url('customer', { custId: customer.id });
      card.querySelector('[data-job-link]').href = Proto.url('job', { jobId: job.id });
      card.querySelectorAll('[data-job-flag]').forEach(pill => Proto.show(pill, !!job[pill.dataset.jobFlag]));
      Proto.show(card.querySelector('[data-avatar="sales"]'), !!customer.salesPerson);
      Proto.show(card.querySelector('[data-avatar="billing"]'), !!customer.billingAssociation);
      const notes = db.where('job-notes', 'jobId', job.id).filter(n => n.noteTypeId === SHIPPING_NOTE)
        .map((n, i) => ({ ...n, num: `(${i + 1})` }));
      const notesList = card.querySelector('[data-list="shippingNotes"]');
      Proto.list(notesList, notesList.querySelector(':scope > template'), notes);
      Proto.show(notesList.querySelector('[data-empty]'), notes.length === 0);
    });
  }

  /* ── Job status + Mark as Shipped ── */
  const markMenu = $('[data-mark-menu]');
  let unshipped = [];

  function renderStatus() {
    document.querySelectorAll('[data-field="jobStatus"]').forEach((el, i) => { el.textContent = ShippingStatus.jobStatus(db, jobs[i]); });
    unshipped = jobs.filter(job => ShippingStatus.get(db, job.id) !== ShippingStatus.SHIPPED);
    Proto.show($('[data-mark-one]'), unshipped.length === 1);
    Proto.show($('[data-mark-both]'), unshipped.length === 2);
    if (unshipped.length === 1) $('[data-mark-one]').textContent = jobs.length === 1 ? 'Mark as Shipped' : `Mark ${unshipped[0].id} as Shipped`;
    Proto.list(markMenu, markMenu.querySelector(':scope > template'),
      unshipped.map(job => ({ job, label: `Mark ${job.id} as Shipped` })),
      (button, { job }) => button.addEventListener('click', () => markShipped([job])));
  }

  function markShipped(shippedJobs) {
    shippedJobs.forEach(job => ShippingStatus.set(job.id, ShippingStatus.SHIPPED));
    renderStatus();
    const ids = shippedJobs.map(job => job.id).join(' and ');
    Toastr.success(`${shippedJobs.length > 1 ? 'Jobs' : 'Job'} ${ids} marked as shipped`);
  }

  function toggleMarkMenu(open) {
    markMenu.classList.toggle('open', open);
    $('[data-mark-caret]').setAttribute('aria-expanded', open);
  }
  $('[data-mark-one]').addEventListener('click', () => markShipped(unshipped));
  $('[data-mark-all]').addEventListener('click', () => markShipped(unshipped));
  // The caret toggles the menu; any other click, or Escape, closes it
  document.addEventListener('click', e => toggleMarkMenu(!!e.target.closest('[data-mark-caret]') && !markMenu.classList.contains('open')));
  document.addEventListener('keydown', e => { if (e.key === 'Escape') toggleMarkMenu(false); });

  /* ── Boxes ──
     Entering one of Box Count / Count Per Box works out the other two
     from Qty. Final Box Count can be typed over. */
  const lastBox = (s, perBox) => s.quantity - perBox * (s.totalNumBoxes - 1);

  function splitByBoxCount(s) {
    if (!s.totalNumBoxes) { s.totalShipQuantity = 0; s.finalBoxQuantity = 0; return; }
    // Round up so every box fits; round down when that would empty the last box
    const even = s.quantity / s.totalNumBoxes;
    s.totalShipQuantity = lastBox(s, Math.ceil(even)) > 0 ? Math.ceil(even) : Math.floor(even);
    s.finalBoxQuantity = lastBox(s, s.totalShipQuantity);
  }

  function splitByCountPerBox(s) {
    s.totalNumBoxes = s.totalShipQuantity ? Math.ceil(s.quantity / s.totalShipQuantity) : 0;
    s.finalBoxQuantity = s.totalNumBoxes ? lastBox(s, s.totalShipQuantity) : 0;
  }

  const hasBoxes = s => s.totalNumBoxes > 0 && s.totalShipQuantity > 0 && s.finalBoxQuantity > 0;

  function boxError(s) {
    if (!s.totalNumBoxes) return '';
    if (s.totalNumBoxes > s.quantity) return 'More boxes than pieces';
    const total = s.totalShipQuantity * (s.totalNumBoxes - 1) + s.finalBoxQuantity;
    return total === s.quantity ? '' : `Adds up to ${total}, not ${s.quantity}`;
  }

  /* ── Print state: not printed, printed, or changed since it was printed ──
     s.printed holds what was on the label, so undoing a change reads
     "Printed" again. Angular: compare with the last print's saved values. */
  const onLabel = s => JSON.stringify([s.address.id, s.attention, s.shippingMethodId, s.shippingAccountNum, s.additionalNotes,
    s.quantity, s.totalNumBoxes, s.totalShipQuantity, s.finalBoxQuantity]);

  function showPrintState(button, s) {
    const updated = !!s.printed && s.printed !== onLabel(s);
    button.disabled = !hasBoxes(s);
    button.classList.toggle('is-printed', !!s.printed && !updated);
    button.classList.toggle('is-updated', updated);
    button.title = updated ? 'Changed since this label was last printed' : '';
  }

  function showBoxes(row, s, typingIn) {
    row.querySelectorAll('[data-input]').forEach(input => {
      if (input !== typingIn) input.value = s[input.dataset.input];
    });
    const error = row.querySelector('[data-box-error]');
    error.textContent = boxError(s);
    Proto.show(error, !!error.textContent);
    showPrintState(row.querySelector('[data-print-label]'), s);
    updatePrintAll();
  }

  function updatePrintAll() {
    const all = shipTos.filter(onPage);
    const ready = all.length > 0 && all.every(hasBoxes);
    $('[data-print-all]').disabled = !ready;
    $('[data-print-all]').title = ready ? '' : 'Every row needs its box values first';
  }
  $('[data-print-all]').addEventListener('click', () => {
    const all = shipTos.filter(onPage);
    const count = new Set(all.map(place)).size;
    all.forEach(s => { s.printed = onLabel(s); });
    ShipToTable.renderAll();
    Toastr.success(`Labels for ${count} ${count === 1 ? 'address' : 'addresses'} sent to printer`);
  });

  /* ── Which table an address belongs in ── */
  const shipTos = db.all('job-ship-tos');
  const place = shipTo => ShipWith.place(db, shipTo);
  const onPage = shipTo => jobs.some(job => job.id === shipTo.jobId);
  const atSamePlace = shipTo => shipTos.filter(s => onPage(s) && place(s) === place(shipTo));
  const isShared = shipTo => atSamePlace(shipTo).some(s => s.jobId !== shipTo.jobId);

  /* ── Tables ── */
  const blankBoxes = s => {
    s.totalNumBoxes ??= 0;
    s.totalShipQuantity ??= 0;
    s.finalBoxQuantity ??= 0;
  };
  shipTos.forEach(blankBoxes);

  function eachRow(row, shipTo) {
    showBoxes(row, shipTo);
    row.addEventListener('valueChange', e => {
      const field = e.target.dataset.input;
      shipTo[field] = Number(e.target.value);
      if (field === 'totalNumBoxes') splitByBoxCount(shipTo);
      if (field === 'totalShipQuantity') splitByCountPerBox(shipTo);
      showBoxes(row, shipTo, e.target);
    });
    const printButton = row.querySelector('[data-print-label]');
    printButton.addEventListener('click', () => {
      Toastr.success(!shipTo.printed ? 'Label sent to printer'
        : shipTo.printed === onLabel(shipTo) ? 'Label sent to printer again' : 'Updated label sent to printer');
      shipTo.printed = onLabel(shipTo);
      showPrintState(printButton, shipTo);
      printButton.classList.add('just-printed');
    });
    // Reads "Printed" right after the click; "Reprint?" waits for the next hover or focus
    ['mouseleave', 'blur'].forEach(type => printButton.addEventListener(type, () => printButton.classList.remove('just-printed')));
  }

  function afterSave(shipTo, { quantity, boxes, perBox }) {
    blankBoxes(shipTo);
    if (boxes && perBox) {
      shipTo.totalNumBoxes = boxes;
      shipTo.totalShipQuantity = perBox;
      shipTo.finalBoxQuantity = Math.max(0, lastBox(shipTo, perBox));
    } else if (perBox) {
      shipTo.totalShipQuantity = perBox;
      splitByCountPerBox(shipTo);
    } else if (boxes || quantity) {
      if (boxes) shipTo.totalNumBoxes = boxes;
      splitByBoxCount(shipTo);
    }
  }

  function showEmpty(area, text) {
    const empty = area.querySelector('[data-table-empty]');
    empty.textContent = text;
    Proto.show(empty, !!text);
    updatePrintAll();
  }
  const searching = () => $('[data-search-all]').value !== '';
  const common = { db, shipTos, deliveryOnly: true, eachRow, afterSave };

  /* One table per job: addresses the other job isn't going to */
  function mountJobTable(area, job) {
    ShipToTable.mount({
      ...common, area, job,
      rows: all => all.filter(s => s.jobId === job.id && !isShared(s)),
      afterRender(shown) {
        // With a ship-with, a job that has only shared addresses gets no table
        const has = shipTos.some(s => s.jobId === job.id && !isShared(s));
        Proto.show(area, has || jobs.length === 1);
        showEmpty(area, shown.length ? '' : searching() ? 'No matching addresses' : 'No addresses');
      },
    });
  }

  /* Shared: grouped by address, one row per job */
  function mountSharedTable(area) {
    ShipToTable.mount({
      ...common, area,
      rows: all => all.filter(s => onPage(s) && isShared(s))
        .sort((a, b) => place(a).localeCompare(place(b)) || a.jobId - b.jobId),
      // The customers may name an address differently; a search finds both rows
      searchText: s => atSamePlace(s).map(other => JSON.stringify(other.address)).join(' '),
      eachRow(row, shipTo) {
        row.querySelector('[data-row-job-link]').href = Proto.url('job', { jobId: shipTo.jobId });
        eachRow(row, shipTo);
      },
      afterRender(shown) {
        const rows = [...area.querySelectorAll('[data-ship-to-id]')];
        shown.forEach((s, i) => {
          const cell = rows[i].querySelector('[data-address-cell]');
          if (i && place(shown[i - 1]) === place(s)) { cell.remove(); return; }
          cell.rowSpan = shown.filter(other => place(other) === place(s)).length;
          rows[i].classList.toggle('ship-address-row--next-address', i > 0);
        });
        showEmpty(area, shown.length ? '' : searching() ? 'No matching addresses' : 'These jobs have no addresses in common');
      },
    });
  }

  function renderJobs() {
    loadJobs();
    renderHeader();
    renderStatus();
    renderShipWith();
    const list = $('[data-list="jobTables"]');
    Proto.list(list, list.querySelector(':scope > template'), jobs);
    list.querySelectorAll('[data-job-table]').forEach((area, i) => mountJobTable(area, jobs[i]));
    Proto.show($('[data-shared-table]'), jobs.length > 1);
    ShipToTable.search($('[data-search-all]').value);
  }

  /* ── Ship-with: the field adds one; the chip shows it, and its x removes it ── */
  function renderShipWith() {
    const paired = jobs.length > 1;
    Proto.show($('[data-add-ship-with]'), !paired);
    Proto.show($('[data-ship-with]'), paired);
    if (!paired) return;
    const ids = { a: jobs[0].id, b: jobs[1].id };
    Proto.fill($('[data-ship-with]'), ids);
    Proto.fill($('#modal-removeShipWith'), ids);
  }

  const shipWithInput = $('#ship-with-job');
  function saveShipWith() {
    const text = shipWithInput.value.trim();
    const error = text ? ShipWith.errorFor(db, opened.id, text) : 'Enter a job number';
    shipWithInput.classList.toggle('is-invalid', !!error);
    if (error) { Toastr.error(error); shipWithInput.focus(); return; }
    ShipWith.set(db, opened.id, Number(text));
    shipWithInput.value = '';
    renderJobs();
    ShipWith.toastSaved(db, opened.id, Number(text));
  }

  shipWithInput.addEventListener('input', () => shipWithInput.classList.remove('is-invalid'));
  shipWithInput.addEventListener('keydown', e => { if (e.key === 'Enter') saveShipWith(); });
  $('[data-save-ship-with]').addEventListener('click', saveShipWith);
  $('[data-remove-ship-with]').addEventListener('click', () => openModal('removeShipWith'));
  $('[data-confirm-remove-ship-with]').addEventListener('click', () => {
    ShipWith.set(db, opened.id, null);
    closeModal('removeShipWith');
    renderJobs();
    Toastr.success('Ship-with removed');
  });

  $('[data-search-all]').addEventListener('input', e => ShipToTable.search(e.target.value));
  loadJobs();
  mountSharedTable($('[data-shared-table]'));
  renderJobs();
});
