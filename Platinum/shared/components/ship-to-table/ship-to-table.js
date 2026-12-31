/* ==================================================================
   ShipToTable — prototype behavior. PROTOTYPE ONLY.
   Angular: ShippingDistributionManagement + EditJobShipToComponent.

   Search, row selection, add, edit, delete, bulk edit, bulk delete and
   CSV export for a .ship-table. The row markup is the page's own
   <template>; the asides are ship-to-asides.html. Saves are in memory.
   A page can mount several tables; a save re-renders all of them.

   ShipToTable.mount({
     db, shipTos,             shipTos is edited in place
     area,                    the .ship-table-area element
     job,                     the job new addresses are added to. Leave out
                              for a table that mixes jobs (no add button)
     rows(shipTos),           which ship-tos this table shows, in order
                              (default: all)
     searchText(shipTo),      text the search looks in (default: address)
     eachRow(row, shipTo),    anything the page adds to a row. Also runs for
                              ship-with rows, with the other job's ship-to
     deliveryOnly,            true: the asides leave out customer and address,
                              and add Box Count / Count Per Box
     afterSave(shipTo, changes),  changes: { quantity, boxes, perBox }
     afterRender(shown)       after any change to the rows; shown = ship-tos
                              on screen
   })
   ShipToTable.search(text)   searches every table on the page
   ================================================================== */
(function () {
  const $ = id => document.getElementById(id);
  const UPS = 1, FEDEX = 2;
  let db = null;
  let tables = [];
  let table = null;      // the table the open aside belongs to
  let customerIds = [];  // customers the open aside is editing for
  let draft = null;      // ship-to being edited (a copy)
  let deleting = [];

  /* ── Lookups ── */
  const jobOf = shipTo => db.find('jobs', shipTo.jobId);
  const method = id => db.find('shipping-methods', id);
  const methodsOf = carrierId => db.where('shipping-methods', 'carrierId', carrierId);
  // Company accounts, plus the customer's own when only one customer is involved
  const accountsOf = (carrierId, custIds = customerIds) => [
    ...db.where('shipping-accounts', 'carrierId', carrierId),
    ...(custIds.length === 1 ? db.where('customer-shipping-accounts', 'customerId', custIds[0]) : [])
      .filter(a => a.shippingProviderCd === { [UPS]: 'US', [FEDEX]: 'FE' }[carrierId])
      .map(a => ({ accountNumber: a.accountNumber, description: a.accountName })),
  ];
  const addressesOf = custId => db.where('addresses', 'custId', custId)
    .sort((a, b) => a.description.localeCompare(b.description));
  const mainAddress = custId => addressesOf(custId).find(a => a.mainAddressFlg) || addressesOf(custId)[0];

  function associatedCustomers(custId) {
    const customer = db.find('customers', custId);
    return db.all('customers')
      .filter(c => c.id === customer.id || (customer.managementGroupId && c.managementGroupId === customer.managementGroupId))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  function setOptions(select, items, valueKey, labelKey, value) {
    select.replaceChildren(new Option('Select...', ''));
    items.forEach(item => select.add(new Option(item[labelKey], item[valueKey])));
    select.value = value ?? '';
  }

  /* ── Table ── */
  const rowsOf = t => (t.rows ? t.rows(t.shipTos) : t.shipTos);
  const visible = t => rowsOf(t).filter(s => t.searchText(s).toLowerCase().includes(t.term));

  function render(t) {
    const list = t.area.querySelector('[data-list="shipTos"]');
    const ids = new Set(rowsOf(t).map(s => s.id));
    t.checked.forEach(id => { if (!ids.has(id)) t.checked.delete(id); });
    const shown = visible(t);
    const views = shown.map(s => {
      const job = jobOf(s);
      const m = method(s.shippingMethodId) || {};
      const carrier = db.find('shipping-carriers', m.carrierId) || {};
      const account = accountsOf(m.carrierId, [job.customerId]).find(a => a.accountNumber === s.shippingAccountNum) || {};
      return { ...s, source: s, job, method: m.description, carrier: carrier.label, account: account.description,
        cityLine: `${s.address.city}, ${s.address.stateId} ${s.address.zipCode}` };
    });
    const rendered = [];
    Proto.list(list, list.querySelector(':scope > template'), views, (row, view) => {
      row.dataset.shipToId = view.id;
      t.eachRow?.(row, view.source);
      rendered.push([row, view.source]);
    });
    rendered.forEach(([row, shipTo]) => renderShipWithRows(t, row, shipTo));
    renderSelection(t);
    t.afterRender?.(shown);
  }

  function renderAll() {
    tables = tables.filter(t => t.area.isConnected);
    tables.forEach(render);
  }

  /* ── Ship-with row under each shared address (job page only) ── */
  function renderShipWithRows(t, row, shipTo) {
    const template = t.area.querySelector('[data-ship-with-row]');
    const id = template && ShipWith.get(db, shipTo.jobId);
    if (!id) return;
    ShipWith.matches(db, [shipTo], id).forEach(other => {
      const extra = template.content.firstElementChild.cloneNode(true);
      extra.dataset.protoClone = '';   // cleared with the other rows on the next render
      Proto.fill(extra, { ...other, jobDescription: jobOf(other).jobDescription });
      extra.querySelector('[data-ship-with-job]').href = Proto.url('job', { jobId: id });
      row.after(extra);
      t.eachRow?.(extra, other);
    });
  }

  function renderSelection(t) {
    const { area, checked } = t;
    const shown = visible(t);
    const shownChecked = shown.filter(s => checked.has(s.id)).length;
    area.querySelectorAll('[data-ship-to-id]').forEach(row => {
      row.querySelector('.ship-row-check').checked = checked.has(Number(row.dataset.shipToId));
    });
    const all = area.querySelector('[data-check-all]');
    all.checked = shown.length > 0 && shownChecked === shown.length;
    all.indeterminate = shownChecked > 0 && !all.checked;
    area.querySelector('[data-count="shipTos"]').textContent = checked.size || rowsOf(t).length;
    area.querySelector('.ship-footer-left').classList.toggle('multi-select', checked.size > 0);
    Proto.show(area.querySelector('.ship-selection-actions'), checked.size > 0);
  }

  function clearSelection(t) {
    t.checked.clear();
    renderSelection(t);
  }

  /* ── Carrier → account + method (both asides; prefix is st or sb) ── */
  function setCarrier(prefix, carrierId, accountNum, methodId) {
    const usesAccount = carrierId === UPS || carrierId === FEDEX;
    Proto.show(document.querySelector(`[data-account-row="${prefix}"]`), usesAccount);
    setOptions($(prefix + '-account'), accountsOf(carrierId), 'accountNumber', 'description', accountNum);
    setOptions($(prefix + '-method'), methodsOf(carrierId), 'id', 'description', methodId);
  }

  // Core: a new carrier picks its ground method and the CMP account
  function defaultsFor(carrierId) {
    const pick = (items, word) => items.find(i => i.description.toLowerCase().includes(word)) || items[0];
    return {
      methodId: pick(methodsOf(carrierId), 'ground')?.id,
      accountNum: carrierId > FEDEX ? '' : pick(accountsOf(carrierId), 'cmp')?.accountNumber,
    };
  }

  function carrierChanged(prefix) {
    const carrierId = Number($(prefix + '-carrier').value);
    const { accountNum, methodId } = defaultsFor(carrierId);
    setCarrier(prefix, carrierId, accountNum, methodId);
  }

  // Which fields both asides show (Angular: @if on the deliveryOnly input)
  function showFields() {
    document.querySelectorAll('[data-address-field]').forEach(el => Proto.show(el, !table.deliveryOnly));
    document.querySelectorAll('[data-box-fields]').forEach(el => Proto.show(el, !!table.deliveryOnly));
  }

  /* ── Edit / add one ship-to ── */
  function showDraftBoxes() {
    $('st-boxes').value = draft.totalNumBoxes ?? 0;
    $('st-per-box').value = draft.totalShipQuantity ?? 0;
  }

  // Quantity, Box Count and Count Per Box update each other, like in the table
  function readDraftBoxes() {
    const quantity = Number($('st-quantity').value);
    const boxes = Number($('st-boxes').value);
    const perBox = Number($('st-per-box').value);
    const perBoxChanged = perBox !== draft.totalShipQuantity;
    if (quantity === draft.quantity && boxes === draft.totalNumBoxes && !perBoxChanged) return;
    draft.quantity = quantity;
    draft.totalNumBoxes = perBoxChanged && !perBox ? 0 : boxes;
    table.afterSave(draft, perBoxChanged && perBox ? { perBox } : { quantity: true });
    if (perBoxChanged) $('st-boxes').value = draft.totalNumBoxes;
    else $('st-per-box').value = draft.totalShipQuantity;
  }

  function openEdit(shipTo) {
    draft = { ...shipTo };
    customerIds = [jobOf(shipTo).customerId];
    const custId = shipTo.address?.custId ?? customerIds[0];
    const carrierId = method(shipTo.shippingMethodId)?.carrierId;
    document.querySelector('[data-edit-title]').textContent =
      table.deliveryOnly ? 'Edit Delivery Details' : shipTo.id ? 'Edit Shipping Address' : 'Add Shipping Address';
    showFields();
    setOptions($('st-customer'), associatedCustomers(customerIds[0]), 'id', 'name', custId);
    setOptions($('st-address'), addressesOf(custId), 'id', 'description', shipTo.address?.id);
    setOptions($('st-carrier'), db.all('shipping-carriers'), 'id', 'label', carrierId);
    setCarrier('st', carrierId, shipTo.shippingAccountNum, shipTo.shippingMethodId);
    $('st-quantity').value = shipTo.quantity;
    showDraftBoxes();
    $('st-notes').value = shipTo.additionalNotes || '';
    $('st-attention').value = shipTo.attention || '';
    readEditForm();
    openModal('editShipTo');
  }

  function openAdd() {
    customerIds = [table.job.customerId];
    const { accountNum, methodId } = defaultsFor(UPS);
    openEdit({ id: 0, jobId: table.job.id, quantity: 0, shippingMethodId: methodId, shippingAccountNum: accountNum,
      attention: '', additionalNotes: '', address: mainAddress(table.job.customerId) });
  }

  // Core: JobShipTo_ErrMessage (first error only)
  function errorFor(shipTo) {
    const carrierId = method(shipTo.shippingMethodId)?.carrierId;
    if ((carrierId === UPS || carrierId === FEDEX) && !shipTo.shippingAccountNum) return 'Please provide an account to ship under';
    if (!shipTo.quantity) return 'Please provide a quantity';
    if (!shipTo.address) return 'Please provide an address';
    return '';
  }

  function readEditForm() {
    if (table.deliveryOnly) readDraftBoxes();
    else draft.address = db.find('addresses', $('st-address').value);
    Object.assign(draft, {
      quantity: Number($('st-quantity').value),
      additionalNotes: $('st-notes').value,
      attention: $('st-attention').value,
      shippingMethodId: Number($('st-method').value) || null,
      shippingAccountNum: $('st-account').value,
    });
    const error = errorFor(draft);
    const pill = document.querySelector('[data-edit-error]');
    pill.textContent = error;
    Proto.show(pill, !!error);
    document.querySelector('[data-edit-submit]').disabled = !!error;
  }

  function saveEdit() {
    const existing = table.shipTos.find(s => s.id === draft.id);
    const quantity = !existing || existing.quantity !== draft.quantity;
    if (existing) Object.assign(existing, draft);
    else {
      draft.id = Math.max(...db.all('job-ship-tos').map(s => s.id), ...table.shipTos.map(s => s.id)) + 1;
      table.shipTos.push(draft);
    }
    if (!table.deliveryOnly) table.afterSave?.(existing || draft, { quantity });
    closeModal('editShipTo');
    renderAll();
    Toastr.success(table.deliveryOnly ? 'Delivery Details Updated' : existing ? 'Shipping Address Updated' : 'Shipping Address Created');
  }

  /* ── Bulk edit: only filled-in fields are applied ── */
  function openBulkEdit() {
    const selected = table.shipTos.filter(s => table.checked.has(s.id));
    customerIds = [...new Set(selected.map(s => jobOf(s).customerId))];
    ['sb-quantity', 'sb-boxes', 'sb-per-box', 'sb-attention', 'sb-notes'].forEach(id => { $(id).value = ''; });
    document.querySelector('[data-bulk-title]').textContent = table.deliveryOnly ? 'Edit Delivery Details' : 'Edit Shipping Addresses';
    showFields();
    setOptions($('sb-carrier'), db.all('shipping-carriers'), 'id', 'label');
    setCarrier('sb');
    openModal('bulkEditShipTos');
  }

  function saveBulkEdit() {
    const quantity = Number($('sb-quantity').value);
    const boxes = Number($('sb-boxes').value);
    const perBox = Number($('sb-per-box').value);
    const methodId = Number($('sb-method').value);
    const selected = table.shipTos.filter(s => table.checked.has(s.id));
    selected.forEach(s => {
      if (quantity) s.quantity = quantity;
      // Method and account move together, including the empty account Pickup uses
      if (methodId) { s.shippingMethodId = methodId; s.shippingAccountNum = $('sb-account').value; }
      if ($('sb-attention').value) s.attention = $('sb-attention').value;
      if ($('sb-notes').value) s.additionalNotes = $('sb-notes').value;
      table.afterSave?.(s, { quantity: !!quantity, boxes, perBox });
    });
    closeModal('bulkEditShipTos');
    table.checked.clear();
    renderAll();
    Toastr.success(`${selected.length} Shipping Addresses Updated`);
  }

  /* ── Delete (one or selected) ── */
  function confirmDelete(ids, bulk) {
    deleting = ids;
    document.querySelector('[data-delete-title]').textContent = bulk ? 'Delete Shipping Addresses' : 'Delete Shipping Address';
    document.querySelector('[data-delete-message]').textContent = bulk
      ? `Delete the ${ids.length} selected shipping addresses? This action cannot be undone.`
      : 'Delete this shipping address? This action cannot be undone.';
    openModal('deleteShipTos');
  }

  function deleteShipTos() {
    deleting.forEach(id => {
      table.shipTos.splice(table.shipTos.findIndex(s => s.id === id), 1);
      table.checked.delete(id);
    });
    closeModal('deleteShipTos');
    renderAll();
    Toastr.success(deleting.length > 1 ? `${deleting.length} Shipping Addresses Deleted` : 'Shipping Address Deleted');
  }

  /* ── Export: the selected rows, or all of them ── */
  function exportCsv(t) {
    const all = rowsOf(t);
    const rows = t.checked.size ? all.filter(s => t.checked.has(s.id)) : all;
    const lines = [['Attention', 'Description', 'Address', 'City', 'State', 'Zip', 'Quantity', 'Notes'],
      ...rows.map(s => [s.attention, s.address.description, s.address.streetAddr, s.address.city, s.address.stateId, s.address.zipCode, s.quantity, s.additionalNotes])];
    const csv = lines.map(l => l.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    link.download = `${t.job.id}_ShippingDistributionList.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  /* ── Aside events. On document because the asides load after this script ── */
  document.addEventListener('click', e => {
    if (e.target.closest('[data-edit-submit]')) saveEdit();
    else if (e.target.closest('[data-bulk-submit]')) saveBulkEdit();
    else if (e.target.closest('[data-delete-submit]')) deleteShipTos();
  });
  document.addEventListener('change', e => {
    if (e.target.id === 'sb-carrier') carrierChanged('sb');
    if (e.target.id === 'st-carrier') carrierChanged('st');
    if (e.target.id === 'st-customer') {
      const custId = Number(e.target.value);
      setOptions($('st-address'), addressesOf(custId), 'id', 'description', mainAddress(custId)?.id);
    }
  });
  ['change', 'input', 'valueChange'].forEach(type => document.addEventListener(type, e => {
    if (e.target.closest('#modal-editShipTo')) readEditForm();
  }));

  function mount(options) {
    db = options.db;
    const t = { searchText: s => JSON.stringify(s.address), ...options, checked: new Set(), term: '' };
    const { area, shipTos, checked } = t;
    tables.push(t);
    shipTos.forEach(s => { s.address = db.find('addresses', s.address.id) || s.address; });

    // Both are missing on a page that has one search and one ship-with for all its tables
    area.querySelector('[data-ship-search]')?.addEventListener('input', e => { t.term = e.target.value.toLowerCase(); render(t); });
    const shipWithInput = area.querySelector('[data-ship-with-input]');
    if (shipWithInput) ShipWith.mountField({ db, job: t.job, input: shipWithInput, onSave: renderAll });

    area.addEventListener('change', e => {
      if (e.target.matches('[data-check-all]')) {
        // Only the rows the search is showing, so bulk actions never hit hidden rows
        checked.clear();
        if (e.target.checked) visible(t).forEach(s => checked.add(s.id));
        renderSelection(t);
      } else if (e.target.matches('.ship-row-check')) {
        const id = Number(e.target.closest('[data-ship-to-id]').dataset.shipToId);
        if (e.target.checked) checked.add(id); else checked.delete(id);
        renderSelection(t);
      }
    });
    area.addEventListener('click', e => {
      table = t;
      const id = Number(e.target.closest('[data-ship-to-id]')?.dataset.shipToId);
      if (e.target.closest('[data-add-ship-to]')) openAdd();
      else if (e.target.closest('[data-edit-ship-to]')) openEdit(shipTos.find(s => s.id === id));
      else if (e.target.closest('[data-delete-ship-to]')) confirmDelete([id], false);
      else if (e.target.closest('[data-bulk-edit]')) openBulkEdit();
      else if (e.target.closest('[data-bulk-delete]')) confirmDelete([...checked], true);
      else if (e.target.closest('[data-deselect-all]')) clearSelection(t);
      else if (e.target.closest('[data-export]')) exportCsv(t);
    });
    render(t);
    return { render: () => render(t) };
  }

  function search(text) {
    tables.forEach(t => { t.term = text.toLowerCase(); });
    renderAll();
  }

  window.ShipToTable = { mount, search, renderAll };
})();
