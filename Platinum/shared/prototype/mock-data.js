/* ==================================================================
   Mock data — PROTOTYPE ONLY. Stands in for Platinum's API.

   Every page reads the same CSVs in shared/prototype/data/, so a job,
   customer or contact looks the same wherever it shows up. Column
   names follow Platinum Core's domain models (libs/domain/models).
   See data/README.md for which columns are prototype-only.

   Usage:
     <script src="../../../shared/prototype/mock-data.js"></script>
     <script>
       MockData.ready.then(db => {
         const job = db.find('jobs', 118392);
         const notes = db.where('job-notes', 'jobId', 118392);
       });
     </script>

   Parsing rules (one place, so the CSVs stay plain):
     • "true" / "false"           → boolean
     • id, *Id, *Num, numbers     → number (zip codes, phone numbers
                                     and other text stay text)
     • empty cell                 → null
     • a.b column names           → nested object { a: { b } }
     • *Ids columns, "1|2|3"      → array of numbers

   Needs Live Server: fetch() doesn't work on file://.
   ================================================================== */
(function () {
  const TABLES = [
    // Lookups
    'production-types', 'job-types', 'job-note-types', 'job-contact-types',
    'customer-types', 'shipping-providers', 'departments', 'scan-locations',
    // Customers
    'customers', 'customer-contacts', 'customer-contact-methods', 'addresses',
    'customer-shipping-accounts',
    // Jobs
    'jobs', 'job-details', 'job-notes', 'job-contacts',
    'job-ship-tos', 'job-ship-to-packages', 'shipping-methods', 'shipping-carriers',
    'shipping-statuses', 'shipping-jobs', 'shipping-accounts',
    // People
    'users', 'current-user',
    // Security
    'roles', 'role-permissions', 'user-roles', 'permissions', 'user-permission-overrides',
    // Location board (prototype-only)
    'job-scans', 'job-time-entries', 'board-views',
    // Inventory
    'inventory-libraries', 'inventory-catalogs', 'inventory-stock-types',
    'inventory-items', 'inventory-item-quantities',
    'inventory-catalog-attributes', 'inventory-item-attributes',
  ];

  const dataUrl = new URL('data/', document.currentScript.src);

  /* Columns that hold text even when the value looks like a number. */
  const TEXT_COLUMNS = new Set([
    'zipCode', 'phoneNo', 'mainPhoneNo', 'mainFaxNo', 'accountNumber', 'poNumber',
    'code', 'barcodeString', 'alternateId', 'menuCode', 'trelloCardId',
    'menuMakerMenuNo', 'menuMakerOrderNo', 'contactValue', 'contactMethodVal',
    'trackingNumber', 'shippingAccountNum', 'streetAddr',
  ]);

  function parseCsv(text) {
    const rows = [];
    let row = [], cell = '', quoted = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (quoted) {
        if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
        else if (ch === '"') quoted = false;
        else cell += ch;
      } else if (ch === '"') quoted = true;
      else if (ch === ',') { row.push(cell); cell = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(cell); rows.push(row); row = []; cell = '';
      } else cell += ch;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows.filter(r => r.length > 1 || r[0] !== '');
  }

  function convert(column, raw) {
    const key = column.split('.').pop();
    if (raw === '') return null;
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    if (/Ids$/.test(key)) return raw.split('|').map(Number);
    if (!TEXT_COLUMNS.has(key) && /^-?\d+(\.\d+)?$/.test(raw) && !/^0\d/.test(raw)) return Number(raw);
    return raw;
  }

  function toObjects(rows) {
    const [header, ...body] = rows;
    return body.map(cells => {
      const obj = {};
      header.forEach((column, i) => {
        const value = convert(column, cells[i] ?? '');
        const path = column.split('.');
        let target = obj;
        path.slice(0, -1).forEach(part => { target = target[part] = target[part] || {}; });
        target[path[path.length - 1]] = value;
      });
      return obj;
    });
  }

  async function loadTable(name) {
    const res = await fetch(new URL(name + '.csv', dataUrl));
    if (!res.ok) throw new Error(`[mock-data] ${name}.csv: ${res.status}`);
    return toObjects(parseCsv(await res.text()));
  }

  const ready = Promise.all(TABLES.map(loadTable)).then(results => {
    const tables = Object.fromEntries(TABLES.map((name, i) => [name, results[i]]));
    const db = {
      tables,
      all: name => tables[name],
      find: (name, id) => tables[name].find(row => row.id === Number(id)) || null,
      where: (name, field, value) => tables[name].filter(row => row[field] === value),
      currentUser: () => db.find('users', tables['current-user'][0].userId),
    };
    return db;
  }).catch(err => {
    console.error(err, '\nOpen the page through Live Server: fetch() does not work on file://.');
    throw err;
  });

  window.MockData = { ready };
})();
