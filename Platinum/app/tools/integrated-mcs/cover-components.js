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
  let specNames = {};   // catalog → its attribute names, in inventory's order

  function setInventory(db) {
    const library = db.all('inventory-libraries').find(l => l.name === LIBRARY);
    const attributes = new Map(db.all('inventory-catalog-attributes').map(a => [a.id, a.name]));
    const values = new Map();
    db.all('inventory-item-attributes').forEach(v => {
      if (!values.has(v.itemId)) values.set(v.itemId, {});
      values.get(v.itemId)[attributes.get(v.attributeId)] = String(v.value);
    });
    const catalogs = db.where('inventory-catalogs', 'libraryId', library.id);
    specNames = Object.fromEntries(catalogs.map(c => [c.name, db.where('inventory-catalog-attributes', 'catalogId', c.id)
      .sort((a, b) => a.sortOrder - b.sortOrder).map(a => a.name)]));
    inventory = catalogs.flatMap(c =>
      db.where('inventory-items', 'catalogId', c.id).map(i => ({ id: i.id, catalog: c.name, attrs: values.get(i.id) || {} })));
  }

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
     specs     the picks are kept in b.specs, not on b itself */
  const PARTS = {
    cord: [
      { key: 'cord', fn: 'Cord', catalog: 'Elastic Cords',
        fields: [['cordColor', a => a['Cord Color']], ['closureType', a => a['End Style']], ['closureColor', a => a['End Color']], ['cordLength', a => a.Length]] },
      { key: 'eyelets', fn: 'Eyelets', catalog: 'Eyelets', count: 'eyeletCount',
        applies: b => b.closureType === 'Barb',
        // 3/16" is the standard hole; only the other size is spelled out
        fields: [['eyeletColor', a => a.Finish + (a['Hole Size'] === '3/16"' ? '' : ', ' + a['Hole Size'])]] },
    ],
    screwpost: [
      { key: 'posts', fn: 'Screwposts', catalog: 'Screw Posts', count: 'postCount',
        fields: [['postColor', a => a.Color], ['postSize', a => a.Size]] },
    ],
    rings: [
      { key: 'ring', fn: 'Ring Binder', catalog: 'Ring Binders', count: 'binderCount',
        fields: [['ringType', a => a['Ring Type']], ['ringSize', a => a['Ring Size']], ['ringColor', a => a.Finish]],
        // Most rings come in a short and a long version; the insert height picks it
        fits: (a, h) => (!a['Max Insert Size'] || h <= inches(a['Max Insert Size'])) && (!a['Min Insert Size'] || h > inches(a['Min Insert Size'])) },
    ],
    clips: [
      { key: 'clip', fn: 'Clips', catalog: 'Clips', count: 'clipCount', fields: [['clipColor', a => a.Color]] },
    ],
    bands: [
      { key: 'band', fn: 'Bands', catalog: 'Bands', count: 'bandCount',
        fields: [['bandWidth', a => a['Band Width']], ['bandColor', a => a.Color]],
        fits: (a, h) => (!a['Max Insert Size'] || h <= inches(a['Max Insert Size'])) && (!a['Min Insert Size'] || h >= inches(a['Min Insert Size'])) },
    ],
    other: [catalogPart],
  };

  /* Any inventory catalog, for loose hardware and an Other binding:
     { type: 'other', hwCatalog, specs: { [spec]: pick }, hwCount }.
     Its fields are the catalog's own attributes, so a new catalog or
     attribute in inventory shows up here without a code change. */
  const NOT_SPECS = ['Vendor ID', 'Part Number', 'Note', 'Stocked', 'Max Inserts'];
  const NOT_LISTED = 'Not listed';   // this item has no value for the spec
  const INSERT_SPEC = 'Insert height';

  // Two attributes, one spec: 'Up to 5.5"', 'From 8.5"', '8 1/2" to 11"'
  function insertRange(a) {
    const inch = v => (/"$/.test(v) ? v : v + '"');
    const min = a['Min Insert Size'], max = a['Max Insert Size'];
    if (min && max) return inch(min) + ' to ' + inch(max);
    return max ? 'Up to ' + inch(max) : min ? 'From ' + inch(min) : NOT_LISTED;
  }

  function catalogPart(b) {
    if (!b.hwCatalog) return null;
    const names = [...new Set((specNames[b.hwCatalog] || []).filter(n => !NOT_SPECS.includes(n))
      .map(n => (/^(Min|Max) Insert Size$/.test(n) ? INSERT_SPEC : n)))];
    return {
      key: 'item', fn: b.hwCatalog, catalog: b.hwCatalog, count: 'hwCount', specs: true,
      fields: names.map(n => [n, n === INSERT_SPEC ? insertRange : a => a[n] || NOT_LISTED]),
    };
  }

  // The specs to show for it, each with the values left: [{ name, options }]
  function specFields(b) {
    const part = catalogPart(b);
    if (!part || b.hwCatalog === CUSTOM_CATALOG) return [];   // nothing to pick: it's described instead
    return part.fields.map(([name], i) => {
      const options = pickOptions(part, b, name);
      // "Not listed" is only a choice once everything before it is picked
      const ready = part.fields.slice(0, i).every(([k]) => b.specs[k]);
      return { name, options: ready ? options : options.filter(v => v !== NOT_LISTED) };
    }).filter(f => f.options.some(v => v !== NOT_LISTED));
  }

  // Catalogs with no binding type of their own: offered on the Other card
  const OTHER_CATALOGS = ['Coils', 'Plastic Sleeves', 'Snaps', 'Magnets', 'Rivets', 'O-Rings', 'Custom Hardware'];

  const CUSTOM_CATALOG = 'Custom Hardware';
  // Loose hardware: every catalog that isn't already a binding, in this order. A new
  // catalog in inventory goes after these; the catch-all is last
  const LOOSE_ORDER = ['Plastic Sleeves', 'Coils', 'Rivets', 'Eyelets', 'Magnets', 'Snaps', 'O-Rings'];
  const BINDING_CATALOGS = ['Elastic Cords', 'Screw Posts', 'Ring Binders', 'Clips', 'Bands'];
  const hardwareCatalogs = () => {
    const names = Object.keys(specNames).filter(n => n !== CUSTOM_CATALOG && !BINDING_CATALOGS.includes(n));
    return [...LOOSE_ORDER.filter(n => names.includes(n)), ...names.filter(n => !LOOSE_ORDER.includes(n)), ...(CUSTOM_CATALOG in specNames ? [CUSTOM_CATALOG] : [])];
  };

  const partsOf = b => (PARTS[b.type] || []).map(p => (typeof p === 'function' ? p(b) : p)).filter(p => p && (!p.applies || p.applies(b)));
  const itemsOf = part => inventory.filter(i => i.catalog === part.catalog);
  const picksOf = (part, b) => (part.specs ? b.specs : b);
  const unique = list => [...new Set(list)];

  // Values left for one field, given the picks before it
  function pickOptions(part, b, field) {
    const at = part.fields.findIndex(f => f[0] === field);
    const picks = picksOf(part, b);
    const before = part.fields.slice(0, at).filter(f => picks[f[0]]);
    return unique(itemsOf(part).filter(i => before.every(([k, read]) => read(i.attrs) === picks[k])).map(i => part.fields[at][1](i.attrs)));
  }

  // After a pick: clear later picks that no longer exist, fill any with one choice left
  function settlePicks(b) {
    if (!inventory.length) return;
    partsOf(b).forEach(part => part.fields.forEach(([k]) => {
      const left = pickOptions(part, b, k), picks = picksOf(part, b);
      if (picks[k] && !left.includes(picks[k])) picks[k] = '';
      if (!picks[k] && left.length === 1) picks[k] = left[0];
    }));
  }

  const isPicked = (part, b) => part.fields.every(([k]) => picksOf(part, b)[k]);
  const matches = (part, b) => itemsOf(part).filter(i => part.fields.every(([k, read]) => read(i.attrs) === picksOf(part, b)[k]));

  // The inventory item the picks lead to (null when none suits the insert)
  function pickedItem(part, b) {
    if (!isPicked(part, b)) return null;
    const h = G.num(b.h);
    return matches(part, b).find(i => !part.fits || !h || part.fits(i.attrs, h)) || null;
  }

  // One line for the whole item: "Black, Barb, Silver, 8""
  const joinPicks = values => values.filter(v => v !== NOT_LISTED).join(', ');
  const itemText = (part, item) => joinPicks(part.fields.map(([, read]) => read(item.attrs)));
  const pickText = (part, b) => (isPicked(part, b) ? joinPicks(part.fields.map(([k]) => picksOf(part, b)[k])) : '');
  const allPicks = part => unique(itemsOf(part).map(i => itemText(part, i)));
  function pickByText(part, b, text) {
    const item = itemsOf(part).find(i => itemText(part, i) === text);
    part.fields.forEach(([k, read]) => { picksOf(part, b)[k] = item ? read(item.attrs) : ''; });
    settlePicks(b);
  }

  // A Custom Hardware card: its own name, and ordering info in customNote
  const isCustomCard = b => b.hwCatalog === CUSTOM_CATALOG && 'name' in b;
  const isCustom = b => partsOf(b).some(p => /custom/i.test(pickText(p, b)));

  // What the client proof calls a piece of hardware: just what it is. Its specs
  // are for the construction sheet
  const proofName = h => (isCustomCard(h) ? h.name || 'Custom hardware' : h.hwCatalog);

  function hardwareWarnings(b) {
    const out = [];
    const h = G.num(b.h);
    partsOf(b).forEach(part => {
      if (!isPicked(part, b)) return;
      const item = pickedItem(part, b);
      if (!item) { out.push(pickText(part, b) + ' doesn’t come in a version for ' + G.formatInches(h) + ' inserts.'); return; }
      if (/not stocked/i.test(item.attrs.Note || '')) out.push(pickText(part, b) + ' isn’t stocked in-house.');
    });
    return out;
  }

  // How screwposts go on. A mechanism or bracket is made from a material and
  // holds the posts. label: what the outputs call it
  const POST_STYLES = {
    floating: { label: 'Floating screwposts' },
    mechanism: { label: 'Screwpost mechanism', fn: 'Mechanism Material' },
    bracket: { label: 'Screwpost bracket', fn: 'Bracket Material' },
  };
  const madeOfMaterial = b => b.type === 'screwpost' && !!(POST_STYLES[b.postStyle] || {}).fn;

  /* --- Components ----------------------------------------------------
     { key, owner, feature, fn, side, kind, value, set, options, count,
       where, stock, proof }
     owner   which feature it belongs to (its Artwork View comes from it)
     fn      the label of the field it's defined in
     side    'ext' | 'int': the client proof's box
     source  which suggestions a material field offers (default: the library)
     kind    'material' (library search) | 'select' | 'hardware' | 'fixed'
     stock   not a library material, so it isn't checked against it
     proof   prints in the client proof's Material list (as proofFn, else fn)
     woodFinish a wood component's stain, paint or lacquer, printed after its material
     surface    false: not something a decoration can go on */

  // Interior features go on a wrapped or Lexide panel. material: what a new
  // one starts with ('' = pick one; a pen loop is elastic unless changed).
  // A CC slit is cut into the panel, so it has none. shape: how it's drawn and
  // which fields it has (CoverGeometry.featureBox)
  const FEATURES = [
    { name: 'Angled Pocket', shape: 'angled', material: '' },
    { name: 'Flat Pocket', shape: 'flat', material: '' },
    { name: 'CC Pocket', shape: 'ccPocket', material: '' },
    { name: 'CC Slit', shape: 'slit' },
    { name: 'Pen Loop', shape: 'loop', material: 'Elastic' },
  ];
  const featureShape = f => FEATURES.find(x => x.name === f.name).shape;
  // "CC Slit", or "CC Slit 1", "CC Slit 2" when a panel has several
  function featureLabel(panel, f) {
    const same = panel.features.filter(x => x.name === f.name);
    return f.name + (same.length > 1 ? ' ' + (same.indexOf(f) + 1) : '');
  }
  const featureSource = name => (name === 'Pen Loop' ? 'loopMaterials' : 'holdWraps');   // suggestions to offer
  const featureHasMaterial = name => FEATURES.find(f => f.name === name).material !== undefined;

  // What production calls the inside material: Center, Liner, both when a
  // cover has one of each, or '' when nothing on it needs one. One material
  // unless the center is given its own (option.center).
  const linerLabel = option => [...new Set(G.linerPieces(option).map(p => p.name))].sort().join(' & ');

  const needsBoth = option => linerLabel(option) === 'Center & Liner';
  const hasOwnCenter = option => needsBoth(option) && !!option.center;

  // "Left & Right", "Left, Center & Right"
  const joinNames = names => (names.length > 1 ? names.slice(0, -1).join(', ') + ' & ' + names[names.length - 1] : names[0] || '');

  // What the exterior material covers: the sailcloth and any panel that isn't a
  // woodshop component ("Sailcloth & Back", "Sailcloth & Center")
  function exteriorCover(option) {
    const wood = option.panels.map(p => p.core === 'woodshop');
    if (wood.length === 1 || !wood.some(Boolean)) return 'Full Wrap';   // one panel has no spine, so no sailcloth
    const labels = G.panelLabels(option.panels.length, option.gatefold);
    return joinNames(['Sailcloth', ...labels.filter((l, i) => !wood[i])]);
  }

  /* Corners and tabs: size and wrap (group 'hold'), and board type and wrap
     (group 'board'). Linked, the card has one set for every panel (option.holds).
     Unlinked, each panel has its own (side.spec), and so does each carrier's
     corners (carrier.spec). → [{ spec, i, carrier }], i being the side */
  function holdSpecs(option, key, group) {
    const h = option.holds[key], on = G.panelsWith(option, key), sides = G.sidesOf(option);
    if (h.links[group]) return [{ spec: h, i: on[0], linked: true }];
    return on.flatMap(i => [{ spec: sides[i].spec, i }, ...(group === 'hold' ? sides[i].carriers.map(carrier => ({ spec: carrier.spec, i, carrier })) : [])]);
  }
  const holdSpec = (option, i, group) => { const s = G.sidesOf(option)[i], h = option.holds[s.hold]; return h.links[group] ? h : s.spec; };

  const isLitho = name => /^4c litho$/i.test(String(name || '').trim());

  // isWood: whether a material name is a wood (only wood gets a finish)
  function list(option, decorTitle, isWood) {
    const out = [];
    const n = option.panels.length;
    const sides = G.sidesOf(option);
    const labels = G.sideLabels(option);
    const add = c => out.push({ kind: 'material', side: 'int', count: '', where: '', proof: false, ...c });
    const field = (obj, key) => ({ value: obj[key], set: v => { obj[key] = v; } });
    const names = idx => (n > 1 || idx.some(i => i > 0) ? idx.map(i => labels[i]).join(', ') : '');
    const boxOf = idx => (n > 1 && idx.every(i => i >= n) ? 'ext' : 'int');   // the exterior of a cover that opens

    // Cover: exterior materials, core, liner or center (Construction tab)
    option.exterior.forEach(m => add({ key: 'ext:' + m.id, owner: 'cover-ext', feature: 'General Materials', fn: m.fn, side: 'ext', proof: true, ...field(m, 'name') }));
    option.panels.forEach((p, i) => {
      const base = { key: 'core:' + i, owner: 'cover-ext', feature: 'General Materials', side: 'ext', where: names([i]) };
      if (p.core === 'woodshop') {
        add({ ...base, fn: 'Woodshop Component', source: 'woodshop', woodFinish: isWood(p.coreMaterial) ? p.woodFinish : '', proof: true, ...field(p, 'coreMaterial') });
        if (isWood(p.coreMaterial)) add({ ...base, key: base.key + ':finish', fn: 'Wood Finish', source: 'woodFinish', stock: true, surface: false, ...field(p, 'woodFinish') });
      } else add({ ...base, fn: 'Core Material', kind: 'select', stock: true, options: G.CORES.map(c => ({ name: c.label, value: c.key })), ...field(p, 'core') });
    });

    if (linerLabel(option)) add({ key: 'liner', owner: 'cover-int', feature: 'General Materials', fn: hasOwnCenter(option) ? 'Liner' : linerLabel(option), proof: true, ...field(option, 'liner') });
    if (hasOwnCenter(option)) add({ key: 'center', owner: 'cover-int', feature: 'General Materials', fn: 'Center', proof: true, ...field(option, 'center') });

    // What's on each panel: corners, tabs, slide pocket, wrapped, Lexide
    G.HOLDS.forEach(t => {
      const on = G.panelsWith(option, t.key);
      if (!on.length || t.key === 'liner' || t.key === 'none') return;
      const h = option.holds[t.key];
      const base = { owner: 'hold:' + t.key, feature: t.label, side: boxOf(on) };
      const key = k => 'hold:' + t.key + ':' + k;
      if (t.board) {
        // Unlinked, one row per panel (and carrier), keyed by it
        const at = r => (r.linked ? {} : { side: boxOf([r.i]), where: labels[r.i] + (r.carrier ? ' carrier' : '') });
        const keyOf = (k, r) => key(k) + (r.linked ? '' : ':' + (r.carrier ? r.carrier.id : r.i));
        holdSpecs(option, t.key, 'hold').forEach(r => add({ ...base, ...at(r), key: keyOf('holdWrap', r), fn: t.one + ' Wrap', source: 'holdWraps', stock: /^regular black$/i.test(r.spec.holdWrap.trim()), proof: true, proofFn: t.label, ...field(r.spec, 'holdWrap') }));
        holdSpecs(option, t.key, 'board').forEach(r => {
          const wrapped = r.spec.boardType === 'Wrapped Board';
          add({ ...base, ...at(r), key: keyOf('boardType', r), fn: 'Board Type', kind: 'select', stock: true, options: G.BOARD_TYPES.map(v => ({ name: v, value: v })), proof: !wrapped, proofFn: 'Panels', ...field(r.spec, 'boardType') });
          if (wrapped) add({ ...base, ...at(r), key: keyOf('boardWrap', r), fn: 'Board Wrap', proof: true, proofFn: 'Panels', ...field(r.spec, 'boardWrap') });
        });
      } else if (t.key === 'slidePocket') {
        add({ ...base, key: key('material'), fn: 'Pocket Material', source: 'holdWraps', proof: true, proofFn: 'Pockets', ...field(h, 'material') });
      } else if (t.key === 'wrapped') {
        on.forEach(i => add({ ...base, key: i < n ? 'panel:' + i : 'back:' + (i - n), fn: 'Panel Wrap', where: names([i]), side: boxOf([i]), proof: true, proofFn: 'Panels', ...field(sides[i], 'material') }));
      } else if (t.key === 'lexide') {
        add({ ...base, key: key('panel'), fn: 'Lexide Panel', kind: 'fixed', stock: true, value: 'Black Lexide', where: names(on), proof: true, proofFn: 'Panels' });
      }
      // Interior features sitting on these panels
      if (t.features) on.forEach(i => sides[i].features.filter(f => featureHasMaterial(f.name)).forEach(f => {
        const elastic = /^elastic$/i.test(f.material.trim());
        add({ ...base, key: 'feature:' + f.id, side: boxOf([i]), fn: featureLabel(sides[i], f), proofFn: f.name, source: featureSource(f.name), where: names([i]), stock: elastic, proof: !elastic, ...field(f, 'material') });
      }));
    });

    // Bindings that hold inserts for the whole cover
    option.bindings.forEach(b => {
      const t = G.bindingType(b.type);
      partsOf(b).forEach(part => add({
        key: 'binding:' + b.id + ':' + part.key, owner: 'binding:' + b.id, feature: t.label, fn: part.fn, kind: 'hardware', stock: true,
        value: pickText(part, b), set: v => pickByText(part, b, v), options: allPicks(part).map(v => ({ name: v, value: v })),
        count: part.count ? b[part.count] : 1, note: isCustom(b) ? b.customNote : '',
      }));
      if (madeOfMaterial(b)) add({ key: 'binding:' + b.id + ':mechanism', owner: 'binding:' + b.id, feature: t.label, fn: POST_STYLES[b.postStyle].fn, proof: true, ...field(b, 'mechanismMaterial') });
    });

    // Decoration: only what it adds; the material it goes on is listed above
    option.decoration.forEach(d => {
      const base = { owner: 'decor:' + d.id, feature: decorTitle(option, d), side: 'ext' };
      if (d.type === 'deboss' && d.finish === 'Foil') add({ ...base, key: base.owner + ':foilColor', fn: 'Foil Color', stock: true, ...field(d, 'foilColor') });
      if (d.type === 'sewing') add({ ...base, key: base.owner + ':threadColor', fn: 'Thread Color', stock: true, surface: false, ...field(d, 'threadColor') });
      if (d.type === 'diecut' && d.backing) add({ ...base, key: base.owner + ':backingMaterial', fn: d.backing, ...field(d, 'backingMaterial') });
      if (d.type === 'laser' && d.process === 'Laser-Cut') add({ ...base, key: base.owner + ':underlay', fn: 'Underlay', ...field(d, 'underlay') });
    });
    // Hardware that isn't part of a binding
    option.hardware.forEach(h => partsOf(h).forEach(part => add({
      key: 'hw:' + h.id + ':item', owner: 'hw:' + h.id, feature: 'Hardware', fn: part.fn, kind: 'hardware', stock: true,
      value: pickText(part, h), set: v => pickByText(part, h, v), options: allPicks(part).map(v => ({ name: v, value: v })),
      count: h.hwCount, note: isCustom(h) ? [h.name, h.customNote].filter(Boolean).join(', ') : '',
    })));
    // 4C Litho is a print, so it needs the material it's printed on (one per cover)
    if (out.some(c => isLitho(c.value))) add({ key: 'lithoOn', owner: 'cover-ext', feature: 'General Materials', fn: '4C Litho Printed On', side: 'ext', stock: true, surface: false, ...field(option, 'lithoOn') });
    return out;
  }

  // Why an option is non-standard; an empty list means it's standard.
  // PROPOSED conditions, still to be settled (HANDOFF-DECISIONS.md).
  // crossesSpine: whether a decoration does (the drawing knows where each one is)
  function nonStandard(option, geo, crossesSpine) {
    const custom = b => isCustom(b) || b.hwCatalog === CUSTOM_CATALOG;
    return [
      option.panels.some(p => p.core === 'davey' && p.diecut) && 'Diecut panel',
      geo.sides.some(G.offsetIsShort) && 'Under the minimum space',
      option.bindings.some(b => b.type === 'other') && 'Custom binding',
      [...option.bindings, ...option.hardware].some(custom) && 'Custom hardware',
      crossesSpine && 'Decoration crosses the spine',
    ].filter(Boolean);
  }

  window.CoverComponents = {
    setInventory, OTHER_CATALOGS, CUSTOM_CATALOG, hardwareCatalogs, specFields, isPicked, nonStandard, FEATURES, featureShape, featureHasMaterial, featureLabel, featureSource, partsOf, pickOptions, settlePicks, pickText, isCustom,
    POST_STYLES, madeOfMaterial, holdSpecs, holdSpec,
    proofName, hardwareWarnings, linerLabel, needsBoth, exteriorCover, joinNames, list,
  };
})();
