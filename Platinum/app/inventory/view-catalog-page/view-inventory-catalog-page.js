/* ==================================================================
   ViewInventoryCatalogPage — prototype behavior. PROTOTYPE ONLY.
   Fills the catalog table from shared/prototype/data
   (inventory-catalogs, inventory-stock-types, inventory-items,
   inventory-item-quantities, and the two attribute tables) and filters it by the search box.
   Available = in-house − allocated, the figure Core shows.
   ================================================================== */
MockData.ready.then(db => {
  const $ = sel => document.querySelector(sel);
  const catalog = db.find('inventory-catalogs', Proto.param('catalogId')) || db.all('inventory-catalogs')[0];
  const library = db.find('inventory-libraries', catalog.libraryId);
  const stockTypes = db.where('inventory-stock-types', 'catalogId', catalog.id);
  const attributes = db.where('inventory-catalog-attributes', 'catalogId', catalog.id).sort((a, b) => a.sortOrder - b.sortOrder);
  const attributeValue = (item, attr) => (db.all('inventory-item-attributes').find(v => v.itemId === item.id && v.attributeId === attr.id) || {}).value;
  const items = db.where('inventory-items', 'catalogId', catalog.id);

  document.title = `${catalog.name} — Platinum`;
  Proto.fill(document.querySelector('.page-inner'), { catalog, library });
  $('[data-back-link]').href = Proto.url('inventory', { libraryId: library.id });

  /* Breadcrumbs: Inventory › catalog */
  $('[data-crumb="catalog"] .breadcrumb-bar__label').textContent = catalog.name;

  const headers = $('[data-list="stockTypeHeaders"]');
  const attributeHeader = headers.querySelector('[data-attribute-header]');
  Proto.list(headers, headers.querySelector(':scope > template:not([data-attribute-header])'), stockTypes);
  attributes.forEach(a => attributeHeader.before(Proto.fill(attributeHeader.content.firstElementChild.cloneNode(true), a)));

  const tbody = $('[data-list="items"]');
  const attributeCell = tbody.querySelector('[data-attribute-cell]');
  const qtyCell = tbody.querySelector('[data-qty-cell]');
  $('[data-empty-cell]').colSpan = attributes.length + stockTypes.length + 1;

  function render(term) {
    const t = (term || '').toLowerCase();
    const shown = items.filter(i => !t || i.itemName.toLowerCase().includes(t) || i.barcodeString.toLowerCase().includes(t));
    Proto.list(tbody, tbody.querySelector(':scope > template:not([data-qty-cell]):not([data-attribute-cell])'), shown, (row, item) => {
      attributes.forEach(a => row.append(Proto.fill(attributeCell.content.firstElementChild.cloneNode(true), { value: attributeValue(item, a) })));
      stockTypes.forEach(st => {
        const q = db.all('inventory-item-quantities').find(x => x.itemId === item.id && x.stockTypeId === st.id);
        const cell = qtyCell.content.firstElementChild.cloneNode(true);
        Proto.fill(cell, { available: q ? q.inHouse - q.allocated : 'N/A' });
        row.append(cell);
      });
    });
    Proto.show(tbody.querySelector('[data-empty]'), shown.length === 0);
    Proto.show($('[data-search-count]'), !!t);
    Proto.fill($('[data-search-count]'), { shown: shown.length, total: items.length });
  }
  render();
  $('#search').addEventListener('input', e => render(e.target.value));
  $('[data-clear-search]').addEventListener('click', () => { $('#search').value = ''; render(); });
});
