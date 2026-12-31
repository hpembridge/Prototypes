/* ==================================================================
   ShipToTable — prototype behavior. PROTOTYPE ONLY.
   Angular: ShippingDistributionManagement + EditJobShipToComponent.

   Search, row selection, add, edit, delete, bulk edit, bulk delete and
   CSV export for a .ship-table, plus the ship-with field (ship-withs.js). The row markup is the page's own
   <template>; the asides are ship-to-asides.html. Saves are in memory.

   ShipToTable.mount({
     db, job, shipTos,        shipTos is edited in place
     area,                    the .ship-table-area element
     eachRow(row, shipTo),    anything the page adds to a row. Also runs for
                              ship-with rows, with the other job's ship-to
     bulkBoxes,               true shows Box Count / Count Per Box in bulk edit
     afterSave(shipTo, changes),  changes: { quantity, boxes, perBox }
     afterRender()            after any change to the rows
   })
   ================================================================== */
(function () {
  const $ = id => document.getElementById(id);
  const UPS = 1, FEDEX = 2;
  let table = null;      // one table per page
  let draft = null;      // ship-to being edited (a copy)
  let deleting = [];

  /* ── Lookups ── */
  const method = id => table.db.find('shipping-methods', id);
  const methodsOf = carrierId => table.db.where('shipping-methods', 'carrierId', carrierId);
  const accountsOf = carrierId => [
    ...table.db.where('shipping-accounts', 'carrierId', carrierId),
    ...table.db.where('customer-shipping-accounts', 'customerId', table.job.customerId)
      .filter(a => a.shippingProviderCd === { [UPS]: 'US', [FEDEX]: 'FE' }[carrierId])
      .map(a => ({ accountNumber: a.accountNumber, description: a.accountName })),
  ];
  const addressesOf = custId => table.db.where('addresses', 'custId', custId)
    .sort((a, b) => a.description.localeCompare(b.description));
  const mainAddress = custId => addressesOf(custId).find(a => a.mainAddressFlg) || addressesOf(custId)[0];

  function associatedCustomers() {
    const customer = table.db.find('customers', table.job.customerId);
    return table.db.all('customers')
      .filter(c => c.id === customer.id || (customer.managementGroupId && c.managementGroupId === customer.managementGroupId))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  function setOptions(select, items, valueKey, labelKey, value) {
    select.replaceChildren(new Option('Select...', ''));
    items.forEach(item => select.add(new Option(item[labelKey], item[valueKey])));
    select.value = value ?? '';
  }

  /* ── Table ── */
  function visible() {
    return table.shipTos.filter(s => JSON.stringify(s.address).toLowerCase().includes(table.term));
  }

  function render() {
    const list = table.area.querySelector('[data-list="shipTos"]');
    const rows = visible().map(s => {
      const m = method(s.shippingMethodId) || {};
      const carrier = table.db.find('shipping-carriers', m.carrierId) || {};
      const account = accountsOf(m.carrierId).find(a => a.accountNumber === s.shippingAccountNum) || {};
      return { ...s, source: s, method: m.description, carrier: carrier.label, account: account.description,
        cityLine: `${s.address.city}, ${s.address.stateId} ${s.address.zipCode}` };
    });
    const rendered = [];
    Proto.list(list, list.querySelector(':scope > template'), rows, (row, view) => {
      row.dataset.shipToId = view.id;
      table.eachRow?.(row, view.source);
      rendered.push([row, view.source]);
    });
    rendered.forEach(([row, shipTo]) => renderShipWithRows(row, shipTo));
    renderSelection();
    table.afterRender?.();
  }

  /* ── Ship-with: one job number, and its own row under each shared address ── */
  function renderShipWithRows(row, shipTo) {
    const id = ShipWith.get(table.db, table.job.id);
    if (!id) return;
    const template = table.area.querySelector('[data-ship-with-row]');
    ShipWith.matches(table.db, [shipTo], id).forEach(other => {
      const extra = template.content.firstElementChild.cloneNode(true);
      extra.dataset.protoClone = '';   // cleared with the other rows on the next render
      Proto.fill(extra, { ...other, jobDescription: table.db.find('jobs', id).jobDescription });
      extra.querySelector('[data-ship-with-job]').href = Proto.url('job', { jobId: id });
      row.after(extra);
      table.eachRow?.(extra, other);
    });
  }

  function saveShipWith(input) {
    const current = ShipWith.get(table.db, table.job.id);
    const text = input.value.trim();
    if (text === String(current ?? '')) { input.classList.remove('is-invalid'); return; }
    const other = text ? table.db.find('jobs', text) : null;
    const error = text && !other ? 'Not a valid job number'
      : other?.id === table.job.id ? 'A job can’t ship with itself' : '';
    input.classList.toggle('is-invalid', !!error);
    if (error) { Toastr.error(error); return; }
    ShipWith.set(table.job.id, other ? other.id : null);
    render();
    if (!other) Toastr.success('Ship-with removed');
    else if (ShipWith.matches(table.db, table.shipTos, other.id).length) Toastr.success(`Ships with ${other.id}`);
    else Toastr.warning(`Saved, but job ${other.id} has no addresses in common with this job`);
  }

  function renderSelection() {
    const { area, checked } = table;
    const shown = visible();
    const shownChecked = shown.filter(s => checked.has(s.id)).length;
    area.querySelectorAll('[data-ship-to-id]').forEach(row => {
      row.querySelector('.ship-row-check').checked = checked.has(Number(row.dataset.shipToId));
    });
    const all = area.querySelector('[data-check-all]');
    all.checked = shown.length > 0 && shownChecked === shown.length;
    all.indeterminate = shownChecked > 0 && !all.checked;
    area.querySelector('[data-count="shipTos"]').textContent = checked.size || table.shipTos.length;
    area.querySelector('.ship-footer-left').classList.toggle('multi-select', checked.size > 0);
    Proto.show(area.querySelector('.ship-selection-actions'), checked.size > 0);
  }

  function clearSelection() {
    table.checked.clear();
    renderSelection();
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

  /* ── Edit / add one ship-to ── */
  function openEdit(shipTo) {
    draft = { ...shipTo };
    const custId = shipTo.address?.custId ?? table.job.customerId;
    const carrierId = method(shipTo.shippingMethodId)?.carrierId;
    document.querySelector('[data-edit-title]').textContent = shipTo.id ? 'Edit Shipping Address' : 'Add Shipping Address';
    setOptions($('st-customer'), associatedCustomers(), 'id', 'name', custId);
    setOptions($('st-address'), addressesOf(custId), 'id', 'description', shipTo.address?.id);
    setOptions($('st-carrier'), table.db.all('shipping-carriers'), 'id', 'label', carrierId);
    setCarrier('st', carrierId, shipTo.shippingAccountNum, shipTo.shippingMethodId);
    $('st-quantity').value = shipTo.quantity;
    $('st-notes').value = shipTo.additionalNotes || '';
    $('st-attention').value = shipTo.attention || '';
    readEditForm();
    openModal('editShipTo');
  }

  function openAdd() {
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
    Object.assign(draft, {
      address: table.db.find('addresses', $('st-address').value),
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
      draft.id = Math.max(...table.db.all('job-ship-tos').map(s => s.id), ...table.shipTos.map(s => s.id)) + 1;
      table.shipTos.push(draft);
    }
    table.afterSave?.(existing || draft, { quantity });
    closeModal('editShipTo');
    render();
    Toastr.success(existing ? 'Shipping Address Updated' : 'Shipping Address Created');
  }

  /* ── Bulk edit: only filled-in fields are applied ── */
  function openBulkEdit() {
    ['sb-quantity', 'sb-boxes', 'sb-per-box', 'sb-attention', 'sb-notes'].forEach(id => { $(id).value = ''; });
    Proto.show(document.querySelector('[data-bulk-boxes]'), !!table.bulkBoxes);
    setOptions($('sb-carrier'), table.db.all('shipping-carriers'), 'id', 'label');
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
    render();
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
    render();
    Toastr.success(deleting.length > 1 ? `${deleting.length} Shipping Addresses Deleted` : 'Shipping Address Deleted');
  }

  /* ── Export: the selected rows, or all of them ── */
  function exportCsv() {
    const rows = table.checked.size ? table.shipTos.filter(s => table.checked.has(s.id)) : table.shipTos;
    const lines = [['Attention', 'Description', 'Address', 'City', 'State', 'Zip', 'Quantity', 'Notes'],
      ...rows.map(s => [s.attention, s.address.description, s.address.streetAddr, s.address.city, s.address.stateId, s.address.zipCode, s.quantity, s.additionalNotes])];
    const csv = lines.map(l => l.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    link.download = `${table.job.id}_ShippingDistributionList.csv`;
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
    table = { ...options, checked: new Set(), term: '' };
    const { area, shipTos, db, checked } = table;
    shipTos.forEach(s => { s.address = db.find('addresses', s.address.id) || s.address; });

    area.querySelector('[data-ship-search]').addEventListener('input', e => { table.term = e.target.value.toLowerCase(); render(); });
    area.addEventListener('change', e => {
      if (e.target.matches('[data-check-all]')) {
        // Only the rows the search is showing, so bulk actions never hit hidden rows
        checked.clear();
        if (e.target.checked) visible().forEach(s => checked.add(s.id));
        renderSelection();
      } else if (e.target.matches('.ship-row-check')) {
        const id = Number(e.target.closest('[data-ship-to-id]').dataset.shipToId);
        if (e.target.checked) checked.add(id); else checked.delete(id);
        renderSelection();
      }
    });
    area.addEventListener('click', e => {
      const id = Number(e.target.closest('[data-ship-to-id]')?.dataset.shipToId);
      if (e.target.closest('[data-add-ship-to]')) openAdd();
      else if (e.target.closest('[data-edit-ship-to]')) openEdit(shipTos.find(s => s.id === id));
      else if (e.target.closest('[data-delete-ship-to]')) confirmDelete([id], false);
      else if (e.target.closest('[data-bulk-edit]')) openBulkEdit();
      else if (e.target.closest('[data-bulk-delete]')) confirmDelete([...checked], true);
      else if (e.target.closest('[data-deselect-all]')) clearSelection();
      else if (e.target.closest('[data-export]')) exportCsv();
    });
    const shipWithInput = area.querySelector('[data-ship-with-input]');
    shipWithInput.value = ShipWith.get(db, table.job.id) ?? '';
    shipWithInput.addEventListener('change', () => saveShipWith(shipWithInput));
    render();
    return { render };
  }

  window.ShipToTable = { mount };
})();
