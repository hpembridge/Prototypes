/* ==================================================================
   Cover components — PROTOTYPE stand-in for a Platinum service.
   Pure functions, no DOM. Two jobs:

   1. Hardware: reads the Hardware library from inventory
      (shared/prototype/data/inventory-*.csv) and works out which picks
      are possible. A pick narrows the ones after it, so only items that
      exist can be chosen.
   2. Components: list(option) walks every feature and returns each
      material and hardware item it's made of. Nothing is stored here:
      each component points at the field it was defined in, so editing it
      in Features, Construction or Components changes the same value.

   In Angular: an InventoryHardwareService plus a computed() list.
   ================================================================== */
(function () {
  'use strict';

  const G = window.CoverGeometry;
  const LIBRARY = 'Hardware';

  let inventory = [];   // [{ id, catalog, attrs: { [attribute name]: value } }]

  function setInventory(db) {
    const library = db.all('inventory-libraries').find(l => l.name === LIBRARY);
    const attributes = new Map(db.all('inventory-catalog-attributes').map(a => [a.id, a.name]));
    const values = new Map();
    db.all('inventory-item-attributes').forEach(v => {
      if (!values.has(v.itemId)) values.set(v.itemId, {});
      values.get(v.itemId)[attributes.get(v.attributeId)] = String(v.value);
    });
    inventory = db.where('inventory-catalogs', 'libraryId', library.id).flatMap(c =>
      db.where('inventory-items', 'catalogId', c.id).map(i => ({ id: i.id, catalog: c.name, attrs: values.get(i.id) || {} })));
  }

  const lower = s => (s || '').toLowerCase();

  // '8 1/2"' → 8.5
  function inches(text) {
    if (!text) return null;
    return String(text).replace('"', '').trim().split(' ').reduce((sum, part) => {
      const [a, b] = part.split('/').map(Number);
      return sum + (b ? a / b : a);
    }, 0);
  }

  /* --- Hardware parts per binding type -----------------------------
     key       the part's id inside the binding
     fn        what the Components tab calls it
     catalog   inventory catalog (or a function of the binding)
     fields    [binding field, value of an item], in the order they narrow
     applies   whether the binding uses this part (default: always)
     fits      whether an item suits the insert (default: always)
     count     the binding field with how many go on one cover
     customer  what the client proof calls it */
  const PARTS = {
    cord: [
      { key: 'cord', fn: 'Cord', catalog: 'Elastic Cords',
        fields: [['cordColor', a => a['Cord Color']], ['closureType', a => a['End Style']], ['closureColor', a => a['End Color']], ['cordLength', a => a.Length]],
        customer: a => a['Cord Color'] + ' cord with ' + lower(a['End Color'] + ' ' + a['End Style']) + ' ends' },
      { key: 'eyelets', fn: 'Eyelets', catalog: 'Eyelets', count: 'eyeletCount',
        applies: b => b.closureType === 'Barb',
        // 3/16" is the standard hole; only the other size is spelled out
        fields: [['eyeletColor', a => a.Finish + (a['Hole Size'] === '3/16"' ? '' : ', ' + a['Hole Size'])]],
        customer: a => a.Finish + ' eyelets' },
    ],
    screwpost: [
      { key: 'posts', fn: 'Screwposts', catalog: 'Screw Posts', count: 'postCount',
        fields: [['postColor', a => a.Color], ['postSize', a => a.Size]],
        customer: a => a.Color + ' screwposts' },
    ],
    rings: [
      { key: 'ring', fn: 'Ring Binder', catalog: 'Ring Binders', count: 'binderCount',
        fields: [['ringSize', a => a['Ring Type'] + ', ' + a['Ring Size']], ['ringColor', a => a.Finish]],
        // Most rings come in a short and a long version; the insert height picks it
        fits: (a, h) => (!a['Max Insert Size'] || h <= inches(a['Max Insert Size'])) && (!a['Min Insert Size'] || h > inches(a['Min Insert Size'])),
        customer: a => a.Finish + ' ' + lower(a['Ring Type']).replace(' ', '-') + ' binder' },
    ],
    clips: [
      { key: 'clip', fn: 'Clips', catalog: 'Clips', count: 'clipCount', fields: [['clipColor', a => a.Color]], customer: a => a.Color + ' clips' },
    ],
    bands: [
      { key: 'band', fn: 'Bands', catalog: 'Bands', count: 'bandCount',
        fields: [['bandWidth', a => a['Band Width']], ['bandColor', a => a.Color]],
        fits: (a, h) => (!a['Max Insert Size'] || h <= inches(a['Max Insert Size'])) && (!a['Min Insert Size'] || h >= inches(a['Min Insert Size'])),
        customer: a => (a['Band Width'] === 'Thin' ? 'Thin ' + lower(a.Color) : a.Color) + ' bands' },
    ],
    other: [
      { key: 'item', fn: 'Hardware', catalog: b => b.hwCatalog, count: 'hwCount',
        applies: b => !!b.hwCatalog,
        fields: [['hwItem', a => Object.entries(a).filter(([k]) => !/^(Note|Vendor ID|Part Number|Stocked)$/.test(k)).map(([, v]) => v).join(', ')]],
        customer: (a, b) => b.hwCatalog },
    ],
  };
  // Catalogs with no binding type of their own: offered on the Other card
  const OTHER_CATALOGS = ['Coils', 'Plastic Sleeves', 'Snaps', 'Magnets', 'Rivets', 'O-Rings', 'Custom Hardware'];

  const partsOf = b => (PARTS[b.type] || []).filter(p => !p.applies || p.applies(b));
  const itemsOf = (part, b) => {
    const catalog = typeof part.catalog === 'function' ? part.catalog(b) : part.catalog;
    return inventory.filter(i => i.catalog === catalog);
  };
  const unique = list => [...new Set(list)];

  // Values left for one field, given the picks before it
  function pickOptions(part, b, field) {
    const at = part.fields.findIndex(f => f[0] === field);
    const before = part.fields.slice(0, at).filter(f => b[f[0]]);
    return unique(itemsOf(part, b).filter(i => before.every(([k, read]) => read(i.attrs) === b[k])).map(i => part.fields[at][1](i.attrs)));
  }

  // After a pick: clear later picks that no longer exist, fill any with one choice left
  function settlePicks(b) {
    if (!inventory.length) return;
    partsOf(b).forEach(part => part.fields.forEach(([k]) => {
      const left = pickOptions(part, b, k);
      if (b[k] && !left.includes(b[k])) b[k] = '';
      if (!b[k] && left.length === 1) b[k] = left[0];
    }));
  }

  const isPicked = (part, b) => part.fields.every(([k]) => b[k]);
  const matches = (part, b) => itemsOf(part, b).filter(i => part.fields.every(([k, read]) => read(i.attrs) === b[k]));

  // The inventory item the picks lead to (null when none suits the insert)
  function pickedItem(part, b) {
    if (!isPicked(part, b)) return null;
    const h = G.num(b.h);
    return matches(part, b).find(i => !part.fits || !h || part.fits(i.attrs, h)) || null;
  }

  // One line for the whole item: "Black, Barb, Silver, 8""
  const pickText = (part, b) => (isPicked(part, b) ? part.fields.map(([k]) => b[k]).join(', ') : '');
  const allPicks = (part, b) => unique(itemsOf(part, b).map(i => part.fields.map(([, read]) => read(i.attrs)).join(', ')));
  function pickByText(part, b, text) {
    const item = itemsOf(part, b).find(i => part.fields.map(([, read]) => read(i.attrs)).join(', ') === text);
    part.fields.forEach(([k, read]) => { b[k] = item ? read(item.attrs) : ''; });
    settlePicks(b);
  }

  const isCustom = b => partsOf(b).some(p => /custom/i.test(pickText(p, b)));

  // Client proof wording, or '' when nothing is picked
  function customerText(part, b) {
    if (!isPicked(part, b)) return '';
    const item = matches(part, b)[0];
    if (!item) return '';
    return /custom/i.test(pickText(part, b)) ? (b.customNote || 'Custom ' + part.fn.toLowerCase()) : part.customer(item.attrs, b);
  }

  function hardwareWarnings(b) {
    const out = [];
    const h = G.num(b.h);
    partsOf(b).forEach(part => {
      if (!isPicked(part, b)) return;
      const item = pickedItem(part, b);
      if (!item) { out.push(pickText(part, b) + ' doesn’t come in a version for ' + G.formatInches(h) + ' inserts.'); return; }
      if (/not stocked/i.test(item.attrs.Note || '')) out.push(pickText(part, b) + ' isn’t stocked in-house.');
      const max = Number(item.attrs['Max Inserts']);
      if (max && b.estCount > max) out.push(pickText(part, b) + ' holds about ' + max + ' inserts.');
    });
    return out;
  }

  /* --- Components ----------------------------------------------------
     { key, owner, feature, fn, side, kind, value, set, options, count,
       where, stock, proof }
     owner   which feature it belongs to (its Artwork View comes from it)
     fn      the label of the field it's defined in
     side    'ext' | 'int': the client proof's box
     source  which suggestions a material field offers (default: the library)
     kind    'material' (library search) | 'select' | 'hardware' | 'fixed'
     stock   not a library material, so it isn't checked against it
     proof   prints in the client proof's Material list (as proofFn, else fn) */

  // Interior features go on a wrapped or Lexide panel. material: what a new
  // one starts with ('' = pick one; a pen loop is elastic unless changed).
  // A CC slot is cut into the panel, so it has none.
  const FEATURES = [
    { name: 'Angled Pocket', material: '' },
    { name: 'Flat Pocket', material: '' },
    { name: 'CC Pocket', material: '' },
    { name: 'CC Slot' },
    { name: 'Pen Loop', material: 'Elastic' },
  ];
  // "CC Slot", or "CC Slot 1", "CC Slot 2" when a panel has several
  function featureLabel(panel, f) {
    const same = panel.features.filter(x => x.name === f.name);
    return f.name + (same.length > 1 ? ' ' + (same.indexOf(f) + 1) : '');
  }
  const featureSource = name => (name === 'Pen Loop' ? 'loopMaterials' : 'materials');   // suggestions to offer
  const featureHasMaterial = name => FEATURES.find(f => f.name === name).material !== undefined;

  // Production calls it a liner only when a panel is lined edge to edge
  // (set to Liner in the drawing); otherwise the same material is the center
  const linerLabel = option => (G.panelsWith(option, 'liner').length ? 'Liner' : 'Center');

  // What the exterior material covers: a woodshop front leaves the sailcloth
  // and the back; woodshop on every panel leaves only the sailcloth
  function exteriorCover(option) {
    const wood = option.panels.map(p => p.core === 'woodshop');
    return wood.every(Boolean) ? 'Sailcloth' : wood[0] ? 'Sailcloth & Back' : 'Full Wrap';
  }

  function list(option, decorTitle) {
    const out = [];
    const labels = G.panelLabels(option.panels.length, option.gatefold);
    const add = c => out.push({ kind: 'material', side: 'int', count: '', where: '', proof: false, ...c });
    const field = (obj, key) => ({ value: obj[key], set: v => { obj[key] = v; } });
    const names = idx => (option.panels.length > 1 ? idx.map(i => labels[i]).join(', ') : '');

    // Cover: exterior materials, core, liner or center (Construction tab)
    option.exterior.forEach(m => add({ key: 'ext:' + m.id, owner: 'cover-ext', feature: 'General Materials', fn: m.fn, side: 'ext', proof: true, ...field(m, 'name') }));
    const linked = option.panels.map((p, i) => i).filter(i => option.panels[i].coreLinked);
    const groups = [linked, ...option.panels.map((p, i) => i).filter(i => !option.panels[i].coreLinked).map(i => [i])].filter(g => g.length);
    groups.forEach(g => {
      const p = option.panels[g[0]];
      const key = 'core:' + (p.coreLinked ? 'linked' : g[0]);
      const base = { key, owner: 'cover-ext', feature: 'General Materials', side: 'ext', where: groups.length > 1 ? names(g) : '' };
      const setAll = (k, v) => g.forEach(i => { option.panels[i][k] = v; });
      if (p.core === 'woodshop') add({ ...base, fn: 'Woodshop Component', value: p.coreMaterial, set: v => setAll('coreMaterial', v), proof: true });
      else add({ ...base, fn: 'Core Material', kind: 'select', stock: true, value: p.core, set: v => setAll('core', v), options: G.CORES.map(c => ({ name: c.label, value: c.key })) });
    });

    add({ key: 'liner', owner: 'cover-int', feature: 'General Materials', fn: linerLabel(option), proof: true, ...field(option, 'liner') });

    // What's on each panel: corners, tabs, slide pocket, wrapped, Lexide
    G.HOLDS.forEach(t => {
      const on = G.panelsWith(option, t.key);
      if (!on.length || t.key === 'liner') return;
      const h = option.holds[t.key];
      const base = { owner: 'hold:' + t.key, feature: t.label };
      const key = k => 'hold:' + t.key + ':' + k;
      if (t.board) {
        add({ ...base, key: key('holdWrap'), fn: t.one + ' Wrap', source: 'holdWraps', stock: /^regular black$/i.test(h.holdWrap.trim()), proof: !/^regular black$/i.test(h.holdWrap.trim()), ...field(h, 'holdWrap') });
        add({ ...base, key: key('boardType'), fn: 'Board Type', kind: 'select', stock: true, options: G.BOARD_TYPES.map(v => ({ name: v, value: v })), ...field(h, 'boardType') });
        if (h.boardType === 'Wrapped Board') add({ ...base, key: key('boardWrap'), fn: 'Board Wrap', ...field(h, 'boardWrap') });
      } else if (t.key === 'slidePocket') {
        add({ ...base, key: key('material'), fn: 'Pocket Material', proof: true, ...field(h, 'material') });
      } else if (t.key === 'wrapped') {
        on.forEach(i => add({ ...base, key: 'panel:' + i, fn: 'Panel Wrap', where: names([i]), proof: true, ...field(option.panels[i], 'material') }));
      } else if (t.key === 'lexide') {
        add({ ...base, key: key('panel'), fn: 'Lexide Panel', kind: 'fixed', stock: true, value: 'Black Lexide', where: names(on), proof: true });
      }
      // Interior features sitting on these panels
      if (t.features) on.forEach(i => option.panels[i].features.filter(f => featureHasMaterial(f.name)).forEach(f => {
        const elastic = /^elastic$/i.test(f.material.trim());
        add({ ...base, key: 'feature:' + f.id, fn: featureLabel(option.panels[i], f), proofFn: f.name, source: featureSource(f.name), where: names([i]), stock: elastic, proof: !elastic, ...field(f, 'material') });
      }));
    });

    // Bindings that hold inserts for the whole cover
    option.bindings.forEach(b => {
      const t = G.bindingType(b.type);
      partsOf(b).forEach(part => add({
        key: 'binding:' + b.id + ':' + part.key, owner: 'binding:' + b.id, feature: t.label, fn: part.fn, kind: 'hardware', stock: true,
        value: pickText(part, b), set: v => pickByText(part, b, v), options: allPicks(part, b).map(v => ({ name: v, value: v })),
        count: part.count ? b[part.count] : 1, note: isCustom(b) ? b.customNote : '',
      }));
      if (b.type === 'screwpost' && b.mechanism) add({ key: 'binding:' + b.id + ':mechanism', owner: 'binding:' + b.id, feature: t.label, fn: 'Mechanism Material', proof: true, ...field(b, 'mechanismMaterial') });
    });

    // Decoration: only what it adds; the material it goes on is listed above
    option.decoration.forEach(d => {
      const base = { owner: 'decor:' + d.id, feature: decorTitle(option, d), side: 'ext' };
      if (d.type === 'deboss' && d.finish === 'Foil') add({ ...base, key: base.owner + ':foilColor', fn: 'Foil Color', stock: true, ...field(d, 'foilColor') });
      if (d.type === 'diecut' && d.backing) add({ ...base, key: base.owner + ':backingMaterial', fn: d.backing, ...field(d, 'backingMaterial') });
      if (d.type === 'laser' && d.process === 'Laser-Cut') add({ ...base, key: base.owner + ':underlay', fn: 'Underlay', ...field(d, 'underlay') });
    });
    return out;
  }

  window.CoverComponents = {
    setInventory, OTHER_CATALOGS, FEATURES, featureHasMaterial, featureLabel, featureSource, partsOf, pickOptions, settlePicks, pickText, isCustom,
    customerText, hardwareWarnings, linerLabel, exteriorCover, list,
  };
})();
