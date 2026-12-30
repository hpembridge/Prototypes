/* ==================================================================
   JobShippingLabelsPage — prototype behavior. PROTOTYPE ONLY.
   Reads shared/prototype/data. Table behavior (select, edit, bulk edit,
   delete) is shared/components/ship-to-table/ship-to-table.js.

   Here: loading the job (?jobId=), working out the boxes, printing
   (Core sends ZPL to a Zebra printer) and moving the job to In Progress.
   ================================================================== */
MockData.ready.then(db => {
  const $ = sel => document.querySelector(sel);

  /* ── Job header ── */
  const job = db.find('jobs', Proto.param('jobId')) || db.all('jobs')[0];
  const customer = db.find('customers', job.customerId);
  const showShippingStatus = () => {
    const status = db.find('shipping-statuses', ShippingStatus.get(db, job.id));
    $('[data-shipping-status]').textContent = status ? status.description : '—';
  };
  document.title = `Shipping Labels ${job.id} — Platinum`;
  Proto.fill($('.job-header-card'), {
    customer,
    job: { ...job, targetDate: job.targetDate || '—' },
    jobType: db.find('job-types', job.jobTypeId),
  });
  showShippingStatus();
  $('[data-customer-link]').href = Proto.url('customer', { custId: customer.id });
  $('[data-job-link]').href = Proto.url('job', { jobId: job.id });
  document.querySelectorAll('[data-job-flag]').forEach(pill => Proto.show(pill, !!job[pill.dataset.jobFlag]));
  Proto.show($('[data-avatar="sales"]'), !!customer.salesPerson);
  Proto.show($('[data-avatar="billing"]'), !!customer.billingAssociation);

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

  function showBoxes(row, s, typingIn) {
    row.querySelectorAll('[data-input]').forEach(input => {
      if (input !== typingIn) input.value = s[input.dataset.input];
    });
    const error = row.querySelector('[data-box-error]');
    error.textContent = boxError(s);
    Proto.show(error, !!error.textContent);
    row.querySelector('[data-print-label]').disabled = !hasBoxes(s);
    updatePrintAll();
  }

  /* ── Printing the first label moves the job to In Progress ── */
  function print(message) {
    Toastr.success(message);
    const status = ShippingStatus.get(db, job.id);
    if (status === ShippingStatus.IN_PROGRESS || status === ShippingStatus.SHIPPED) return;
    ShippingStatus.set(job.id, ShippingStatus.IN_PROGRESS);
    showShippingStatus();
    Toastr.success('Job moved to In Progress');
  }

  function updatePrintAll() {
    // Ship-with rows need their box values too
    const shipWith = ShipWith.get(db, job.id);
    const all = [...shipTos, ...(shipWith ? ShipWith.matches(db, shipTos, shipWith) : [])];
    const ready = shipTos.length > 0 && all.every(hasBoxes);
    $('[data-print-all]').disabled = !ready;
    $('[data-print-all]').title = ready ? '' : 'Every row needs its box values first';
  }
  $('[data-print-all]').addEventListener('click', () =>
    print(`Labels for ${shipTos.length} ${shipTos.length === 1 ? 'address' : 'addresses'} sent to printer`));

  /* ── Table ── */
  const shipTos = db.where('job-ship-tos', 'jobId', job.id);
  const blankBoxes = s => {
    s.totalNumBoxes ??= 0;
    s.totalShipQuantity ??= 0;
    s.finalBoxQuantity ??= 0;
  };
  shipTos.forEach(blankBoxes);

  ShipToTable.mount({
    db, job, shipTos,
    area: $('.ship-table-area'),
    bulkBoxes: true,
    afterRender: updatePrintAll,
    eachRow(row, shipTo) {
      blankBoxes(shipTo);
      showBoxes(row, shipTo);
      row.addEventListener('valueChange', e => {
        const field = e.target.dataset.input;
        shipTo[field] = Number(e.target.value);
        if (field === 'totalNumBoxes') splitByBoxCount(shipTo);
        if (field === 'totalShipQuantity') splitByCountPerBox(shipTo);
        showBoxes(row, shipTo, e.target);
      });
      row.querySelector('[data-print-label]').addEventListener('click', () => print('Label sent to printer'));
    },
    afterSave(shipTo, { quantity, boxes, perBox }) {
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
    },
  });
});
