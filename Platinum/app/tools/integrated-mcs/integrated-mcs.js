/* ==================================================================
   IntegratedMcs — prototype behavior. PROTOTYPE ONLY.
   The markup lives in integrated-mcs.html; this file keeps one state
   object, writes inputs back into it, and re-renders from it.

   In Angular:
     state            → a store / signals (job + options[])
     render*()        → template bindings (@for / @if / [value])
     CoverGeometry    → CoverGeometryService (cover-geometry.js)
     loadLibrary()    → material + hardware API (Google Sheet / CSV here)
     handleFiles()    → artwork import service (import/*.js)
     save()           → print service (proof, construction sheet,
                        interior board sheet, production art)

   Sections: helpers · library · state · linking · hardware · editor
   render · derived render · spec view · outputs · artwork · save ·
   drawer · events · embed · init
   ================================================================== */
(function () {
  'use strict';

  const G = window.CoverGeometry;
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => [...(root || document).querySelectorAll(sel)];
  const num = G.num;
  const fmt = G.formatInches;
  const PX_PER_IN = 96;      // CSS inches
  const DRAW_PX_PER_IN = 72; // drawing units
  // This tool's folder, so paths work from the job page too
  const BASE = new URL('./', document.currentScript.src);
  // Embedded: the job page's Construction tab wraps the workspace in [data-mcs-embedded]
  const EMBEDDED = !!document.querySelector('[data-mcs-embedded]');
  const inTool = el => !!(el && el.closest && el.closest('.mcs-page, #modal-mcsEdit'));

  /* ── Helpers ─────────────────────────────────────────────────────── */

  let uid = 0;
  const newId = () => 'id' + (++uid);
  const plain = n => String(Math.round(n * 1000) / 1000);
  const plainSize = (w, h) => plain(w) + ' x ' + plain(h);
  const capital = s => s.charAt(0).toUpperCase() + s.slice(1);

  // Sets text on [data-field="key"] for the keys given, and nothing else
  // (Proto.fill blanks every field it has no value for).
  function setFields(root, map) {
    Object.entries(map).forEach(([key, value]) => {
      root.querySelectorAll('[data-field="' + key + '"]').forEach(el => { el.textContent = value == null ? '' : value; });
    });
  }

  function listInto(container, items, each) {
    const template = container.querySelector(':scope > template') || container._template;
    Proto.list(container, template, items, each);
  }

  // Fills a <select> from its <template><option data-field="name"> and sets its value
  function fillSelect(select, items, value) {
    const list = items.map(it => (typeof it === 'string' ? { name: it, value: it } : it));
    listInto(select, list, (opt, item) => { opt.value = item.value; });
    select.value = value == null ? '' : String(value);
    if (select.selectedIndex === -1 && list.length) select.selectedIndex = 0;
  }

  function parseCsv(text) {
    const rows = []; let row = [], field = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"' && text[i + 1] === '"') { field += '"'; i++; } else if (c === '"') q = false; else field += c; }
      else if (c === '"') q = true;
      else if (c === ',') { row.push(field); field = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(field); rows.push(row); row = []; field = ''; }
      else field += c;
    }
    if (field || row.length) { row.push(field); rows.push(row); }
    const [head, ...body] = rows.filter(r => r.some(v => v.trim()));
    return body.map(r => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] || '').trim()])));
  }

  /* ── Library: materials (Google Sheet) + hardware (CSV) ────────────── */

  const lib = {
    status: 'Loading material library…',
    materials: [], functions: [], detail: {}, labels: [], decorations: [],
    hardware: [],   // [{ partNumber, category, spec, color, customer, capacity, fits, stocked, note, mock }]
  };

  const options = values => values.map(v => Object.assign(document.createElement('option'), { value: v }));

  async function loadLibrary() {
    try {
      const { source, data } = await window.loadSheetData();
      lib.materials = data.materials;
      lib.functions = data.functions;
      lib.labels = data.imageLabels || [];
      lib.decorations = data.features.filter(f => f.type === 'Decoration').map(f => f.name);
      Object.entries(data.detailLists).forEach(([material, names]) => {
        names.forEach(name => {
          lib.detail[name] = { material, customer: (data.customerNames[material] || {})[name] || name };
        });
      });
      lib.status = source === 'live' ? 'Material library: live sheet' : 'Material library: saved copy';
    } catch (err) {
      console.warn('[integrated-mcs] material library failed', err);
      lib.status = 'Material library unavailable';
    }
    try {
      const text = await (await fetch(new URL('data/hardware.csv', BASE))).text();
      lib.hardware = parseCsv(text).map(r => ({
        partNumber: r['Part Number'], category: r.Category, spec: r.Spec, color: r.Color,
        customer: r['Customer Facing Name'], capacity: num(r.Capacity), fits: num(r['Fits Insert']),
        stocked: r.Stocked === 'x', note: r.Note, mock: r.Mock,
      }));
    } catch (err) {
      console.warn('[integrated-mcs] hardware list failed', err);
    }

    const materialNames = [...lib.materials.map(m => m.name), ...Object.keys(lib.detail)];
    $('#mcs-material-list').replaceChildren(...options(materialNames));
    $('#mcs-location-labels').replaceChildren(...options(lib.labels));
    $('#mcs-hold-sizes').replaceChildren(...options([...new Set(hwSpecs('Corners').concat(hwSpecs('Tabs')))]));
    $('#mcs-hold-wraps').replaceChildren(...options(['Regular Black', ...materialNames]));
  }

  // What a material name prints as on each output
  function resolveMaterial(name) {
    if (!name) return null;
    const d = lib.detail[name];
    if (d) return { material: d.material, internal: d.material + ' — ' + name, customer: d.customer };
    const m = lib.materials.find(x => x.name.toLowerCase() === name.toLowerCase());
    if (m) return { material: m.name, internal: m.name, customer: m.name };
    return { material: null, internal: name + ' (not in library)', customer: name };
  }

  function functionsFor(name) {
    const r = resolveMaterial(name);
    const m = r && lib.materials.find(x => x.name === r.material);
    return m && m.functions.length ? m.functions : lib.functions;
  }

  const hwSpecs = cat => [...new Set(lib.hardware.filter(h => h.category === cat).map(h => h.spec))];
  const hwColors = (cat, spec) => lib.hardware.filter(h => h.category === cat && (!spec || h.spec === spec)).map(h => h.color);
  const hwFind = (cat, spec, color) => lib.hardware.find(h => h.category === cat && h.spec === spec && h.color === color);

  /* ── State ───────────────────────────────────────────────────────── */

  function newPanel(from) {
    return from ? structuredClone(from) : {
      core: 'davey', coreLinked: true, revealIn: 0.5, revealLinked: true,
      interior: 'liner',
    };
  }

  function newRow(type, from) {
    const off = G.bindingType(type).offsets;
    const linked = { w: true, h: true, hOff: true, vOff: true };
    if (!from) return { w: '', h: '', count: '', hOff: off.h, vOff: off.v, linked };
    const row = structuredClone(from);
    Object.keys(linked).forEach(k => { if (!from.linked[k]) row[k] = k === 'hOff' ? off.h : k === 'vOff' ? off.v : ''; });
    row.count = '';
    return row;
  }

  function newBinding(type, panelCount) {
    return {
      id: newId(), type,
      rows: Array.from({ length: panelCount }, () => newRow(type)),
      carriers: [],
      // Interior boards
      heldBy: 'corners', holdSize: 'Standard', holdWrap: 'Regular Black',
      boardType: 'Black Lexide', boardWrap: '', instructions: '',
      // Hardware picks (rings, screwposts, cord, clips, bands)
      spec: '', color: '', color2: '',
      // Other
      description: '',
    };
  }

  function newOption() {
    return {
      id: newId(), name: '', product: 'menu-cover', gatefold: false,
      panels: [newPanel(), newPanel()],
      revealEdges: [],
      features: [],
      bindings: [],
      materials: [
        { id: newId(), side: 'ext', name: '', fn: 'Full Wrap' },
        { id: newId(), side: 'int', name: '', fn: 'Panels' },
      ],
      decoration: [], images: [],
      orientation: 'landscape', layout: 'row',
    };
  }

  const state = {
    job: {
      number: '', description: '', managementGroup: '', property: '',
      stage: 'Proof', nonStandard: false, notes: '', pageColor: '#ffffff',
      detailNum: 1, quantity: '',
      // From the Platinum job (lookupJob); the interior board sheet prints them
      customerId: '', customerName: '', approvedDate: '', lastModifiedBy: '',
    },
    options: [],
    selected: 0,
    tab: 'construction',
  };

  const current = () => state.options[state.selected];
  const labelsOf = option => G.panelLabels(option.panels.length, option.gatefold);
  const bindingById = (option, id) => option.bindings.find(b => b.id === id);
  const interiorBoards = option => option.bindings.find(b => b.type === 'interiorBoards');

  function setPanelCount(option, n) {
    while (option.panels.length < n) option.panels.push(newPanel(option.panels[option.panels.length - 1]));
    option.panels.length = n;
    option.bindings.forEach(b => {
      while (b.rows.length < n) b.rows.push(newRow(b.type, b.rows[b.rows.length - 1]));
      b.rows.length = n;
      b.carriers = b.carriers.filter(c => c.panel < n);
    });
    option.features.forEach(f => { f.panels = f.panels.filter(i => i < n); });
    if (n !== 3) option.gatefold = false;
  }

  // Interior features: { id, name, panels: [panel index…] }
  const panelFeatures = (option, i) => option.features.filter(f => f.panels.includes(i)).map(f => f.name);
  const whereText = (option, f) => f.panels.length ? f.panels.map(i => labelsOf(option)[i]).join(', ') : 'Where?';
  const openWhere = new Set();   // feature ids whose Where? dropdown is open, kept across re-renders

  function applyStandardCheckPresenter(option) {
    option.product = 'check-presenter';
    setPanelCount(option, 2);
    option.panels[1].interior = 'lexide';
    option.features = [{ id: newId(), name: 'Angled pocket', panels: [1] }, { id: newId(), name: 'CC slot', panels: [1] }];
    option.bindings.forEach(b => { if (b.rows[1]) Object.assign(b.rows[1], { w: '', h: '', count: '' }, { linked: { ...b.rows[1].linked, w: false, h: false } }); });
    const has = fn => option.materials.some(m => m.side === 'int' && m.fn === fn && m.name === 'Black Lexide');
    if (!has('Panels')) option.materials.push({ id: newId(), side: 'int', name: 'Black Lexide', fn: 'Panels' });
    if (!has('Pockets')) option.materials.push({ id: newId(), side: 'int', name: 'Black Lexide', fn: 'Pockets' });
    option.materials = option.materials.filter(m => m.name || m.side === 'ext');
  }

  function isStandardCheckPresenter(option) {
    if (option.panels.length !== 2) return false;
    const back = option.panels[1];
    return back.interior === 'lexide' && panelFeatures(option, 1).includes('Angled pocket') && panelFeatures(option, 1).includes('CC slot') && !G.bindingFor(option, 1);
  }

  /* ── Linking (as in the Cover Visualizer) ─────────────────────────
     A linked value changes on every other linked panel too. Relinking
     takes the value of another linked panel. */

  function setLinked(list, i, key, linkKey, value) {
    list[i][key] = value;
    if (list[i][linkKey]) list.forEach((item, j) => { if (j !== i && item[linkKey]) item[key] = value; });
  }

  function toggleLinked(list, i, key, linkKey) {
    const item = list[i];
    item[linkKey] = !item[linkKey];
    if (item[linkKey]) {
      const other = list.find((o, j) => j !== i && o[linkKey]);
      if (other) item[key] = other[key];
    }
  }

  // Binding rows keep their link flags per field
  function setRowField(binding, i, key, value) {
    const rows = binding.rows;
    rows[i][key] = value;
    if (rows[i].linked && rows[i].linked[key]) rows.forEach((r, j) => { if (j !== i && r.linked[key]) r[key] = value; });
  }

  function toggleRowLink(binding, i, key) {
    const row = binding.rows[i];
    row.linked[key] = !row.linked[key];
    if (row.linked[key]) {
      const other = binding.rows.find((r, j) => j !== i && r.linked[key]);
      if (other) row[key] = other[key];
    }
  }

  /* ── Hardware: comes from each binding card ──────────────────────── */

  // [{ category, spec, color, part, wrap }] the card has picked
  function bindingParts(b) {
    const t = G.bindingType(b.type);
    if (b.type === 'interiorBoards') {
      const category = b.heldBy === 'corners' ? 'Corners' : 'Tabs';
      const regular = /^regular black$/i.test((b.holdWrap || '').trim());
      const color = regular ? 'Regular Black' : 'Wrapped';
      return [{ category, spec: b.holdSize, color, part: hwFind(category, b.holdSize, color), wrap: regular ? '' : b.holdWrap }];
    }
    if (!t.hardware) return [];
    const list = [];
    const spec = cat => (t.hardware.spec ? b.spec : hwSpecs(cat)[0]);
    if (b.color) list.push({ category: t.hardware.color, spec: spec(t.hardware.color), color: b.color, part: hwFind(t.hardware.color, spec(t.hardware.color), b.color) });
    if (t.hardware.color2 && b.color2) {
      const cat = t.hardware.color2;
      list.push({ category: cat, spec: hwSpecs(cat)[0], color: b.color2, part: hwFind(cat, hwSpecs(cat)[0], b.color2) });
    }
    return list;
  }

  function bindingWarnings(option, b) {
    const out = [];
    const used = b.rows.map((r, i) => ({ r, i })).filter(x => G.rowInUse(x.r));
    if (!used.length) out.push('Give at least one panel an insert size.');
    const labels = labelsOf(option);
    bindingParts(b).forEach(p => {
      if (!p.part) { if (p.spec && p.color) out.push('No part number for ' + [p.category, p.spec, p.color].join(' · ') + '.'); return; }
      if (!p.part.stocked) out.push(p.part.partNumber + ': ' + (p.part.note || 'not stocked in-house.'));
      used.forEach(({ r, i }) => {
        if (p.part.capacity && num(r.count) > p.part.capacity) out.push(labels[i] + ': ' + p.part.partNumber + ' holds about ' + p.part.capacity + ' inserts.');
        if (p.part.fits && Math.abs(p.part.fits - num(r.h)) > 0.01) out.push(labels[i] + ': ' + p.part.partNumber + ' is made for ' + plain(p.part.fits) + '" inserts.');
      });
    });
    if (b.type === 'interiorBoards' && b.boardType === 'Wrapped Board' && !b.boardWrap) out.push('Wrapped Board needs a board wrap.');
    if (b.type === 'interiorBoards' && !/^regular black$/i.test(b.holdWrap || '') && b.holdWrap && !resolveMaterial(b.holdWrap).material) {
      out.push((b.heldBy === 'corners' ? 'Corner' : 'Tab') + ' wrap isn’t in the material library.');
    }
    return out;
  }

  /* ── Editor render (structure) ───────────────────────────────────── */

  function renderEditor() {
    const option = current();

    // Job
    const job = $('[data-job-form]');
    Proto.fillInputs(job, state);

    // Option-level inputs
    $$('[data-opt-input]').forEach(el => {
      const v = option[el.dataset.optInput];
      if (el.type === 'checkbox') el.checked = !!v; else el.value = v == null ? '' : v;
    });
    // Segmented toggles (job + option level)
    $$('[data-seg-job]').forEach(btn => segActive(btn, state.job[btn.dataset.segJob] === btn.dataset.value));
    $$('[data-seg-opt]').forEach(btn => {
      const key = btn.dataset.segOpt;
      segActive(btn, key === 'panelCount' ? panelChoice(option) === btn.dataset.value : String(option[key]) === btn.dataset.value);
    });
    const custom = $('[data-panel-custom]');
    custom.value = panelChoice(option) === 'custom' ? option.panels.length : '';
    custom.classList.toggle('active', panelChoice(option) === 'custom');

    renderCore(option);
    renderPanels(option);
    renderBindings(option);
    renderMaterials(option);
    renderDecoration(option);
    renderImages(option);
    renderDerived();
  }

  // Which panel-count button is selected: '1' '2' '3' 'gatefold', or 'custom' for 4+
  function panelChoice(option) {
    const n = option.panels.length;
    if (n === 3 && option.gatefold) return 'gatefold';
    return n <= 3 ? String(n) : 'custom';
  }

  function segActive(btn, on) {
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-pressed', String(on));
  }

  function linkButton(btn, linked) {
    btn.classList.toggle('is-unlinked', !linked);
    btn.setAttribute('aria-pressed', String(linked));
    btn.title = linked ? 'Linked: changes apply to every linked panel' : 'Not linked';
    const icon = $('i', btn);
    if (icon) icon.className = linked ? 'fa-solid fa-link' : 'fa-solid fa-link-slash';
  }

  function renderCore(option) {
    const labels = labelsOf(option);
    listInto($('[data-list="coreRows"]'), option.panels.map((p, i) => ({ label: labels[i], i })), (row, item) => {
      row.dataset.index = item.i;
      $('[data-core-input]', row).value = option.panels[item.i].core;
      linkButton($('[data-action="toggle-core-link"]', row), option.panels[item.i].coreLinked);
    });
    listInto($('[data-list="revealRows"]'), option.panels.map((p, i) => ({ label: labels[i], i })).filter(x => option.panels[x.i].core === 'woodshop'), (row, item) => {
      row.dataset.index = item.i;
      $('[data-reveal-input]', row).value = option.panels[item.i].revealIn;
      linkButton($('[data-action="toggle-reveal-link"]', row), option.panels[item.i].revealLinked);
    });
    $$('[data-reveal-edge]').forEach(el => { el.checked = option.revealEdges.includes(el.value); });
  }

  function renderPanels(option) {
    renderFeatures(option);
  }

  function renderFeatures(option) {
    const labels = labelsOf(option);
    $$('[data-action="add-feature"]').forEach(btn => { btn.disabled = option.features.some(f => f.name === btn.dataset.feature); });
    listInto($('[data-list="features"]'), option.features, (row, f) => {
      row.dataset.id = f.id;
      setFields(row, { name: f.name, where: whereText(option, f) });
      const where = $('[data-where]', row);
      where.open = openWhere.has(f.id);
      listInto($('[data-list="whereOptions"]', row), labels.map((label, i) => ({ label, i })), (opt, item) => {
        const box = $('[data-feature-panel]', opt);
        box.value = item.i;
        box.checked = f.panels.includes(item.i);
        setFields(opt, { label: item.label });
      });
    });
  }

  function renderBindings(option) {
    const labels = labelsOf(option);
    $$('[data-action="add-binding"]').forEach(btn => { btn.disabled = option.bindings.some(b => b.type === btn.dataset.type); });
    listInto($('[data-list="bindings"]'), option.bindings, (card, b) => {
      card.dataset.id = b.id;
      const t = G.bindingType(b.type);
      const hw = t.hardware || {};
      const flags = {
        isBoards: b.type === 'interiorBoards', isOther: b.type === 'other', isCord: b.type === 'cord',
        hasHardware: !!t.hardware, hasSpec: !!hw.spec,
        hasParts: b.type === 'interiorBoards' || !!t.hardware,
      };
      $$('[data-show-binding]', card).forEach(el => Proto.show(el, flags[el.dataset.showBinding]));
      const hold = b.heldBy === 'corners' ? 'Corner' : 'Tab';
      setFields(card, { title: t.label, holdSizeLabel: hold + ' size', holdWrapLabel: hold + ' wrap', colorLabel: b.type === 'cord' ? 'Cord' : 'Color' });

      // One group per panel: the panel's row, then its carriers
      listInto($('[data-list="panelRows"]', card), b.rows, (group, row, i) => {
        group.dataset.index = i;
        setFields(group, { label: labels[i] });
        $$('[data-row-input]', group).forEach(el => { el.value = row[el.dataset.rowInput]; });
        $$('[data-action="toggle-row-link"]', group).forEach(btn => linkButton(btn, row.linked[btn.dataset.fieldKey]));
        Proto.show($('[data-action="add-carrier"]', group), flags.isBoards);
        listInto($('[data-list="carrierRows"]', group), b.carriers.filter(c => c.panel === i), (cr, c) => {
          cr.dataset.id = c.id;
          $$('[data-carrier-input]', cr).forEach(el => { el.value = c[el.dataset.carrierInput]; });
        });
      });

      $$('[data-seg-binding]', card).forEach(btn => segActive(btn, b[btn.dataset.segBinding] === btn.dataset.value));
      $$('input[data-binding-input], textarea[data-binding-input]', card).forEach(el => { el.value = b[el.dataset.bindingInput] || ''; });
      $('select[data-binding-input="boardType"]', card).value = b.boardType;
      $('input[data-binding-input="boardWrap"]', card).disabled = b.boardType !== 'Wrapped Board';

      if (t.hardware) {
        if (hw.spec) fillSelect($('[data-binding-input="spec"]', card), [{ name: 'Pick spec', value: '' }, ...hwSpecs(hw.spec)], b.spec);
        fillSelect($('[data-binding-input="color"]', card), [{ name: 'Pick ' + (b.type === 'cord' ? 'cord color' : 'color'), value: '' }, ...hwColors(hw.color, hw.spec ? b.spec : '')], b.color);
        if (hw.color2) fillSelect($('[data-binding-input="color2"]', card), [{ name: 'Pick eyelets', value: '' }, ...hwColors(hw.color2)], b.color2);
      }
    });
  }

  function renderMaterials(option) {
    const tpl = $('#tpl-material-row');
    ['ext', 'int'].forEach(side => {
      const body = $('[data-list="materials-' + side + '"]');
      body._template = tpl;
      const rows = option.materials.filter(m => m.side === side);
      listInto(body, rows, (tr, m, i) => {
        tr.dataset.id = m.id;
        Proto.fill(tr, { number: i + 1 });
        $('[data-material-input="name"]', tr).value = m.name;
        const fns = functionsFor(m.name);
        fillSelect($('[data-material-input="fn"]', tr), fns.includes(m.fn) || !m.fn ? fns : [m.fn, ...fns], m.fn);
      });
    });
  }

  function renderDecoration(option) {
    const mats = materialChoices(option);
    const art = artworkChoices(option);
    listInto($('[data-list="decoration"]'), option.decoration, (card, d) => {
      card.dataset.id = d.id;
      setFields(card, { title: decorTitle(option, d), infoLabel: d.type === 'colorprint' ? 'Information' : 'Description' });
      fillSelect($('[data-decor-input="artwork"]', card), [{ name: art.length ? 'Pick an artwork layer' : 'Add artwork on the Artwork tab', value: '' }, ...art], d.artwork);
      fillSelect($('[data-decor-input="material"]', card), [{ name: 'Pick a material', value: '' }, ...mats], d.material);
      $$('[data-decor-input]', card).forEach(el => { if (el.tagName !== 'SELECT' || el.dataset.decorInput === 'dieType') el.value = d[el.dataset.decorInput] || ''; });
      $$('[data-seg-decor]', card).forEach(btn => segActive(btn, d[btn.dataset.segDecor] === btn.dataset.value));
      $$('[data-decor-for]', card).forEach(el => Proto.show(el, el.dataset.decorFor.split(' ').includes(d.type)));
      // A follow-up field shows once its choice is made ("die=Existing", or just "backing")
      $$('[data-decor-when]', card).forEach(el => {
        const [key, value] = el.dataset.decorWhen.split('=');
        Proto.show(el, value ? d[key] === value : !!d[key]);
      });
    });
  }

  function renderImages(option) {
    listInto($('[data-list="images"]'), option.images, (row, img, i) => {
      row.dataset.index = i;
      $('[data-image-thumb]', row).src = img.url;
      $('[data-image-input="label"]', row).value = img.label;
    });
  }

  /* ── Derived render (values only — safe while typing) ──────────────── */

  const SAVE_SETS = {
    Proof: { label: 'Save proof', outputs: ['proof'] },
    Prototype: { label: 'Save prototype set', outputs: ['sheet', 'art'] },
    Production: { label: 'Save production set', outputs: ['sheet', 'boards', 'art'] },
  };

  function renderDerived() {
    const option = current();
    const geo = G.compute(option);
    const named = option.materials.filter(m => m.name);
    const flags = {
      'job.nonStandard': state.job.nonStandard,
      isCheckPresenter: option.product === 'check-presenter',
      hasImages: !!option.images.length, noImages: !option.images.length,
      hasNotes: !!state.job.notes, noNotes: !state.job.notes,
      hasMaterials: !!named.length, noMaterials: !named.length,
      hasBindings: !!option.bindings.length, noBindings: !option.bindings.length,
      hasDecoration: !!option.decoration.length, noDecoration: !option.decoration.length,
      hasWoodshop: option.panels.some(p => p.core === 'woodshop'),
      noWoodshop: !option.panels.some(p => p.core === 'woodshop'),
    };
    $$('[data-show]').forEach(el => Proto.show(el, flags[el.dataset.show]));
    setFields($('.mcs-header'), { libraryStatus: lib.status, saveLabel: SAVE_SETS[state.job.stage].label });

    renderView(option, geo);
    renderRail();

    // Construction panel
    setFields($('[data-mcs-tab-panel="construction"]'), {
      'geo.flat': G.formatSize(geo.flatW, geo.flatH),
    });
    $$('[data-panel-card]').forEach(card => {
      const gp = geo.panels[Number(card.dataset.index)];
      if (gp) setFields(card, { boardSize: gp.boardW ? 'Board ' + G.formatSize(gp.boardW, geo.boardH) : 'No size yet' });
    });
    listInto($('[data-list="warnings"]'), geo.warnings.map(text => ({ text })));

    // Binding cards: part numbers + checks
    $$('[data-binding-card]').forEach(card => {
      const b = bindingById(option, card.dataset.id);
      if (!b) return;
      listInto($('[data-list="parts"]', card), bindingParts(b).map(p => ({ text: p.part ? p.part.partNumber : 'No part yet' })));
      listInto($('[data-list="bindingWarnings"]', card), bindingWarnings(option, b).map(text => ({ text })));
    });

    // Artwork
    const scale = proofScale(option);
    $$('[data-list="images"] .mcs-image-row').forEach(row => {
      const img = option.images[Number(row.dataset.index)];
      setFields(row, {
        detail: img.name + ' · ' + plainSize(img.widthIn, img.heightIn) + ' in' + (scale ? ' · shown at ' + scale + '%' : ''),
        warning: (img.warnings || []).join(' '),
      });
    });
    setFields($('[data-mcs-tab-panel="artwork"]'), { scaleNote: scale ? 'All images shown at ' + scale + '%' : '' });

    const c = inkFor(state.job.pageColor);
    setFields($('[data-mcs-tab-panel="artwork"]'), {
      contrastNote: c.ratio < 7 ? 'Contrast ' + c.ratio.toFixed(1) + ':1. Footer text is small; aim for 7:1.' : 'Text prints ' + c.ink + '.',
    });

    renderPreview();
    notifyHost();
  }

  // Values typed into one linked field show in the others without a re-render
  function syncLinkedInputs(selector, valueOf) {
    $$(selector).forEach(el => { if (el !== document.activeElement) el.value = valueOf(el); });
  }

  /* ── SpecView (read-only) ─────────────────────────────────────────── */

  const PRODUCTS = { 'menu-cover': 'Menu cover', 'check-presenter': 'Check presenter', other: 'Other' };

  function insertText(gp, sep) {
    if (!gp.binding) return '—';
    const one = (count, w, h) => (count ? '(' + count + ') ' : '') + G.formatSize(w, h);
    const parts = [one(gp.count, gp.insertW, gp.insertH)];
    gp.carriers.forEach(c => parts.push(one(num(c.count), num(c.w), num(c.h)) + ' carrier' + (num(c.count) === 1 ? '' : 's')));
    return parts.join(sep || ' + ');
  }

  function renderView(option, geo) {
    const view = $('[data-spec-view]');
    const scale = proofScale(option);
    const labels = labelsOf(option);

    setFields(view, {
      'option.title': 'Option ' + (state.selected + 1) + (option.name ? ' · ' + option.name : ''),
      'option.summary': state.options.length > 1 ? (state.selected + 1) + ' of ' + state.options.length + ' options' : 'Only option',
      'c.panels': option.panels.length + (geo.gatefold ? ', gatefold' : ''),
      'c.gap': option.panels.length > 1 ? fmt(geo.gap) : '—',
      'c.flat': G.formatSize(geo.flatW, geo.flatH),
      'art.page': option.orientation === 'portrait' ? '11 × 17' : '17 × 11',
      'art.layout': (option.layout === 'column' ? 'Stacked' : 'Side by side') + (scale ? ', shown at ' + scale + '%' : ''),
    });
    listInto($('[data-list="viewWarnings"]', view), geo.warnings.map(text => ({ text })));

    listInto($('[data-list="viewPanels"]', view), geo.panels.map((gp, i) => ({ gp, p: option.panels[i], i })), (sec, { gp, p, i }) => {
      setFields(sec, { label: gp.label, board: gp.boardW ? 'Board ' + G.formatSize(gp.boardW, geo.boardH) : 'No size yet' });
      const core = (G.CORES.find(c => c.key === p.core) || {}).label;
      const boards = gp.binding && gp.binding.type === 'interiorBoards';
      const tiles = [
        { label: 'Core', value: core + (p.core === 'woodshop' ? ', ' + fmt(num(p.revealIn)) + ' reveal' : '') },
        { label: 'Interior', value: boards ? 'Interior board, ' + gp.binding.heldBy : (G.INTERIORS.find(x => x.key === p.interior) || {}).label },
        { label: 'Binding', value: gp.binding ? G.bindingType(gp.binding.type).label : 'None' },
        { label: 'Inserts', value: insertText(gp) },
      ];
      if (gp.binding) tiles.push({ label: 'Offsets H × V', value: fmt(gp.offsets.h) + ' × ' + fmt(gp.offsets.v) + (gp.gatefoldAdd ? ', +' + fmt(gp.gatefoldAdd) + ' gatefold' : '') });
      if (panelFeatures(option, i).length) tiles.push({ label: 'Features', value: panelFeatures(option, i).join(', ') });
      listInto($('[data-list="tiles"]', sec), tiles);
    });

    const rowTpl = $('#tpl-spec-row');
    const rowList = (key, items) => {
      const list = $('[data-list="' + key + '"]', view);
      list._template = rowTpl;
      listInto(list, items);
    };

    rowList('viewBindings', option.bindings.map(b => {
      const t = G.bindingType(b.type);
      const parts = bindingParts(b);
      const panels = b.rows.map((r, i) => (G.rowInUse(r) ? labels[i] : null)).filter(Boolean);
      const detail = b.type === 'interiorBoards'
        ? [capital(b.heldBy) + ': ' + (b.holdSize || '—') + ', ' + (b.holdWrap || '—'), b.boardType + (b.boardType === 'Wrapped Board' ? ' (' + (b.boardWrap || 'no wrap') + ')' : '')]
        : b.type === 'other' ? [b.description || 'No description'] : parts.map(p => [p.spec, p.color].filter(Boolean).join(', '));
      return {
        lead: parts.map(p => (p.part ? p.part.partNumber : '—')).join(' ') || '',
        main: t.label + (panels.length ? ' · ' + panels.join(', ') : ''),
        sub: detail.filter(Boolean).join(' · '),
        flag: bindingWarnings(option, b).length ? 'Check' : '',
      };
    }));

    const counts = { ext: 0, int: 0 };
    rowList('viewMaterials', option.materials.filter(m => m.name).map(m => {
      const r = resolveMaterial(m.name);
      counts[m.side]++;
      return {
        lead: (m.side === 'ext' ? 'Ext ' : 'Int ') + counts[m.side],
        main: (m.fn ? m.fn + ': ' : '') + r.customer,
        sub: 'Sheet: ' + r.internal,
        flag: r.material ? '' : 'Not in library',
      };
    }));

    const mats = materialChoices(option);
    rowList('viewDecoration', option.decoration.map(d => {
      const m = (mats.find(x => x.value === d.material) || {}).name || '';
      const art = artworkName(option, d);
      return {
        lead: m.split(' — ')[0] || '—',
        main: decorTitle(option, d) + (art ? ' (' + art + ')' : ''),
        sub: [m.split(' — ')[1], decorDetails(d)].filter(Boolean).join(' · ') || 'No details yet',
        flag: !d.material ? 'Pick a material' : !art ? 'Pick an artwork layer' : '',
      };
    }));

    listInto($('[data-list="viewImages"]', view), option.images.map(img => ({
      label: img.label, detail: plainSize(img.widthIn, img.heightIn) + ' in',
    })), (fig, item, i) => { $('[data-view-img]', fig).src = option.images[i].url; });
  }

  /* ── Decoration (as in the MCS) ──────────────────────────────────
     Types and their fields follow the MCS; each one sits on an
     artwork layer (an image on the Artwork tab). */
  const DECOR_TYPES = {
    deboss: 'Deboss', emboss: 'Emboss', diecut: 'Diecut Window',
    laser: 'Laser-Cut / Engrave', colorprint: 'Color Print', other: 'Other',
  };

  function newDecoration(type) {
    return { id: newId(), type, artwork: '', material: '', die: '', dieJob: '', finish: '', foilColor: '', dieType: '', size: '', backing: '', backingMaterial: '', process: '', underlay: '', info: '' };
  }

  // "Deboss", or "Deboss 1", "Deboss 2" when there are several
  function decorTitle(option, d) {
    const same = option.decoration.filter(x => x.type === d.type);
    return DECOR_TYPES[d.type] + (same.length > 1 ? ' ' + (same.indexOf(d) + 1) : '');
  }

  // Every artwork layer: each image's label and its extra labels ("id" or "id:key")
  function artworkChoices(option) {
    const list = [];
    option.images.forEach(img => {
      if (!img.id) img.id = newId();
      list.push({ name: img.label || img.name, value: img.id });
      extrasOf(img).forEach(x => list.push({ name: x.label, value: img.id + ':' + x.key }));
    });
    return list;
  }

  const artworkName = (option, d) => (artworkChoices(option).find(a => a.value === d.artwork) || {}).name || '';

  // Extra labels on one image (as in Bindery Proofing): { key, label, x 0–1 across it }
  const extrasOf = image => image.extras || (image.extras = []);
  function newExtraLabel(image) {
    const used = [image.label, ...extrasOf(image).map(x => x.label)].map(l => (l || '').toLowerCase());
    return ['Interior', ...lib.labels].find(l => !used.includes(l.toLowerCase())) || 'Label ' + (extrasOf(image).length + 2);
  }

  // One line of the type's details, for the spec view, proof and sheet
  function decorDetails(d) {
    const die = d.die ? d.die + ' die' + (d.die === 'Existing' && d.dieJob ? ' (job ' + d.dieJob + ')' : '') : '';
    const bits = {
      deboss: [d.finish === 'Foil' ? 'Foil' + (d.foilColor ? ' ' + d.foilColor : '') : d.finish, die, d.dieType],
      emboss: [die],
      diecut: [d.size, die, d.backing ? d.backing + (d.backingMaterial ? ': ' + d.backingMaterial : '') : ''],
      laser: [d.process, d.process === 'Laser-Cut' && d.underlay ? 'underlay ' + d.underlay : ''],
      colorprint: [d.info],
      other: [d.info],
    }[d.type] || [];
    return bits.filter(Boolean).join(' · ');
  }

  function materialChoices(option) {
    const counts = { ext: 0, int: 0 };
    return option.materials.filter(m => m.name).map(m => {
      counts[m.side]++;
      return { name: (m.side === 'ext' ? 'Ext ' : 'Int ') + counts[m.side] + ' — ' + resolveMaterial(m.name).customer, value: m.id };
    });
  }

  function renderRail() {
    const container = $('[data-list="options"]');
    listInto(container, state.options, (item, option, i) => {
      item.dataset.index = i;
      item.classList.toggle('active', i === state.selected);
      const geo = G.compute(option);
      setFields(item, {
        title: 'Option ' + (i + 1) + (option.name ? ' · ' + option.name : ''),
        summary: option.panels.length + (option.gatefold ? ' panel gatefold' : ' panel') + ' · ' + G.formatSize(geo.flatW, geo.flatH),
      });
      $('[data-option-drawing]', item).replaceChildren(buildDrawing(option));
    });
    setFields($('.mcs-rail__header'), { optionCount: state.options.length });
  }

  /* ── Outputs ─────────────────────────────────────────────────────── */

  function cloneTemplate(id) {
    return $('#' + id).content.firstElementChild.cloneNode(true);
  }

  // The preview shows the stage's save set for the selected option
  const OUTPUT_LABELS = { proof: 'client proof', sheet: 'construction sheet', boards: 'interior boards', art: 'production art' };

  function renderPreview() {
    const slot = $('[data-preview-slot]');
    const option = current();
    const outputs = SAVE_SETS[state.job.stage].outputs;
    const pages = [];
    outputs.forEach(o => pages.push(...pagesFor(o, option, state.selected)));
    const missing = outputs.filter(o => !pages.some(p => p[2] === o));
    setFields($('.mcs-preview'), {
      previewNote: outputs.map(o => OUTPUT_LABELS[o]).join(' + ') + (missing.length ? ' (no ' + missing.map(o => OUTPUT_LABELS[o]).join(' or ') + ' yet)' : ''),
    });
    if (!pages.length) {
      slot.replaceChildren(Object.assign(document.createElement('p'), { className: 'mcs-empty', textContent: 'Nothing to show for this stage yet.' }));
      scalePreview();
      return;
    }
    const stack = document.createElement('div');
    stack.className = 'mcs-preview__stack';
    stack.append(...pages.map(p => p[0]));
    slot.replaceChildren(stack);
    pages.forEach(([page, opt, type]) => {
      if (type === 'proof') fitProofImages(page, opt);
      if (type === 'art') fitProductionImages(page, opt);
    });
    scalePreview();
  }

  function scalePreview() {
    const slot = $('[data-preview-slot]');
    const content = slot.firstElementChild;
    if (!content || content.classList.contains('mcs-empty')) { slot.style.height = ''; return; }
    const stage = $('[data-preview-stage]');
    const avail = stage.clientWidth - 2 * parseFloat(getComputedStyle(stage).paddingLeft);
    const s = Math.min(1, avail / content.offsetWidth);
    slot.style.setProperty('--page-scale', s);
    slot.style.height = content.offsetHeight * s + 'px';
  }

  /* --- CoverDrawing ---------------------------------------------- */

  const SVG_NS = 'http://www.w3.org/2000/svg';
  function svg(tag, cls, attrs, text) {
    const n = document.createElementNS(SVG_NS, tag);
    if (cls) n.setAttribute('class', cls);
    Object.entries(attrs || {}).forEach(([k, v]) => n.setAttribute(k, v));
    if (text != null) n.textContent = text;
    return n;
  }

  function buildDrawing(option) {
    const root = cloneTemplate('tpl-drawing');
    const geo = G.compute(option);
    const P = v => v * DRAW_PX_PER_IN;
    const M = { top: 56, right: 24, bottom: 56, left: 64 };
    const W = Math.max(P(geo.flatW), P(10));
    const H = Math.max(P(geo.flatH), P(6));
    root.setAttribute('viewBox', '0 0 ' + (W + M.left + M.right) + ' ' + (H + M.top + M.bottom));
    $('[data-origin]', root).setAttribute('transform', 'translate(' + M.left + ' ' + M.top + ')');
    const L = k => $('[data-layer="' + k + '"]', root);
    if (!geo.flatW) {
      L('labels').append(svg('text', 'cover-drawing__label', { x: 0, y: 20 }, 'Add a binding with an insert size to draw the cover.'));
      return root;
    }
    const boardH = P(geo.boardH);

    geo.panels.forEach((gp, i) => {
      const p = option.panels[i];
      const x = P(gp.x);
      const w = P(gp.boardW);
      L('boards').append(svg('rect', 'cover-drawing__board', { x, y: 0, width: w, height: boardH }));
      L('labels').append(svg('text', 'cover-drawing__label', { x: x + w / 2, y: 16, 'text-anchor': 'middle' }, gp.label.toUpperCase()));

      // Sailcloth reveal on a woodshop board: a strip along each edge that meets a gap
      if (p.core === 'woodshop' && num(p.revealIn)) {
        const r = P(num(p.revealIn));
        if (i > 0) L('reveal').append(svg('rect', 'cover-drawing__reveal', { x, y: 0, width: r, height: boardH }));
        if (i < geo.panels.length - 1) L('reveal').append(svg('rect', 'cover-drawing__reveal', { x: x + w - r, y: 0, width: r, height: boardH }));
      }

      // What's inside: the binding's insert, or a Lexide / wrapped panel
      const isBoard = gp.binding && gp.binding.type === 'interiorBoards';
      let pw, ph, name;
      if (gp.binding) { pw = P(gp.insertW); ph = P(gp.insertH); name = isBoard ? 'INTERIOR BOARD' : G.bindingType(gp.binding.type).label.toUpperCase(); }
      else if (p.interior !== 'liner') { pw = w - P(0.5); ph = boardH - P(0.5); name = p.interior === 'lexide' ? 'LEXIDE PANEL' : 'WRAPPED PANEL'; }
      if (name) {
        const px = x + (w - pw) / 2, py = (boardH - ph) / 2;
        L('parts').append(svg('rect', 'cover-drawing__part' + (gp.binding && !isBoard ? ' cover-drawing__part--insert' : ''), { x: px, y: py, width: pw, height: ph }));
        L('labels').append(svg('text', 'cover-drawing__label cover-drawing__label--part', { x: px + pw / 2, y: py + ph / 2, 'text-anchor': 'middle' }, name));
        if (gp.binding) L('labels').append(svg('text', 'cover-drawing__label cover-drawing__label--part', { x: px + pw / 2, y: py + ph / 2 + 14, 'text-anchor': 'middle' }, G.formatSize(gp.insertW, gp.insertH)));
        if (isBoard) drawTreatment(L('treatment'), gp.binding.heldBy, px, py, pw, ph);
      }

      if (i < geo.panels.length - 1 && geo.gap) {
        L('spine').append(svg('rect', 'cover-drawing__spine', { x: x + w, y: 0, width: P(geo.gap), height: boardH }));
      }
      dimension(L('dimensions'), 'h', x, boardH + 18, w, fmt(gp.boardW));
    });

    dimension(L('dimensions'), 'h', 0, -24, P(geo.flatW), fmt(geo.flatW));
    dimension(L('dimensions'), 'v', -28, 0, P(geo.flatH), fmt(geo.flatH));
    return root;
  }

  function drawTreatment(layer, heldBy, x, y, w, h) {
    const s = (heldBy === 'corners' ? 1.25 : 1) * DRAW_PX_PER_IN;   // carried over from the Cover Visualizer
    if (heldBy === 'corners') {
      const r = x + w, b = y + h;
      [[[x, y], [x + s, y], [x, y + s]], [[r, y], [r, y + s], [r - s, y]], [[x, b], [x, b - s], [x + s, b]], [[r, b], [r - s, b], [r, b - s]]]
        .forEach(pts => layer.append(svg('polygon', 'cover-drawing__treatment', { points: pts.map(p => p.join(',')).join(' ') })));
    } else {
      [y, y + h - s].forEach(ty => layer.append(svg('rect', 'cover-drawing__treatment', { x, y: ty, width: w, height: s })));
    }
  }

  function dimension(layer, dir, x, y, len, label) {
    const g = svg('g');
    if (dir === 'h') {
      g.append(svg('line', 'cover-drawing__dim-line', { x1: x, y1: y, x2: x + len, y2: y, 'marker-start': 'url(#cd-arrow)', 'marker-end': 'url(#cd-arrow)' }));
      g.append(svg('text', 'cover-drawing__dim-text', { x: x + len / 2, y: y - 5, 'text-anchor': 'middle' }, label));
    } else {
      g.append(svg('line', 'cover-drawing__dim-line', { x1: x, y1: y, x2: x, y2: y + len, 'marker-start': 'url(#cd-arrow)', 'marker-end': 'url(#cd-arrow)' }));
      g.append(svg('text', 'cover-drawing__dim-text', { x: x - 5, y: y + len / 2, 'text-anchor': 'middle', transform: 'rotate(-90 ' + (x - 5) + ' ' + (y + len / 2) + ')' }, label));
    }
    layer.append(g);
  }

  /* --- ProofPage --------------------------------------------------- */

  function inkFor(hex) {
    const lum = h => {
      const c = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
      return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    };
    const L = lum(hex || '#ffffff');
    const black = (L + 0.05) / 0.05, white = 1.05 / (L + 0.05);
    return black >= white ? { ink: 'black', data: 'dark', ratio: black } : { ink: 'white', data: 'light', ratio: white };
  }

  // Client-facing footer: one box per side, columns by kind (Bindery Proofing's output rules)
  function footerBoxes(option) {
    const geo = G.compute(option);
    const matText = m => (m.fn ? m.fn + ': ' : '') + resolveMaterial(m.name).customer;
    const decorText = d => {
      const art = artworkName(option, d);
      return DECOR_TYPES[d.type] + (art ? ' (' + art + ')' : '');
    };
    const sideOf = d => (option.materials.find(m => m.id === d.material) || { side: 'ext' }).side;
    const multi = option.panels.length > 1;

    const inserts = [];
    geo.panels.forEach(gp => {
      if (!gp.binding) return;
      const parts = bindingParts(gp.binding);
      const holder = gp.binding.type === 'interiorBoards'
        ? (parts[0] && parts[0].part ? parts[0].part.customer : capital(gp.binding.heldBy))
        : (parts[0] && parts[0].part ? parts[0].part.customer : G.bindingType(gp.binding.type).label);
      const verb = /s$/i.test(holder) ? ' hold ' : ' holds ';
      const one = (count, w, h) => (count ? '(' + count + ') ' : '') + plainSize(w, h);
      let text = (multi ? gp.label + ': ' : '') + capital(holder) + verb + one(gp.count, gp.insertW, gp.insertH);
      gp.carriers.forEach(c => { text += ' + ' + one(num(c.count), num(c.w), num(c.h)) + ' carrier' + (num(c.count) === 1 ? '' : 's'); });
      inserts.push({ text });
    });

    const extras = [];
    option.panels.forEach((p, i) => panelFeatures(option, i).forEach(f => extras.push({ text: f + (multi ? ' (' + geo.panels[i].label + ')' : '') })));
    option.bindings.forEach(b => bindingParts(b).slice(1).forEach(p => { if (p.part) extras.push({ text: p.part.customer }); }));

    const boxes = [
      { label: 'Exterior', sections: [
        { title: 'Material', items: option.materials.filter(m => m.side === 'ext' && m.name).map(m => ({ text: matText(m) })) },
        { title: 'Decoration', items: option.decoration.filter(d => sideOf(d) === 'ext').map(d => ({ text: decorText(d) })) },
      ] },
      { label: 'Interior', sections: [
        { title: 'Material', items: option.materials.filter(m => m.side === 'int' && m.name).map(m => ({ text: matText(m) })) },
        { title: 'Inserts', items: inserts },
        { title: 'Decoration', items: option.decoration.filter(d => sideOf(d) === 'int').map(d => ({ text: decorText(d) })) },
        { title: 'Other', items: extras },
      ] },
    ];
    return boxes.map(b => ({ ...b, sections: b.sections.filter(s => s.items.length) })).filter(b => b.sections.length);
  }

  function buildProofPage(option, index, production) {
    const page = cloneTemplate('tpl-proof-page');
    const job = state.job;
    page.dataset.orientation = option.orientation;
    page.dataset.layout = option.layout;
    $$('.proof-footer__logo-img', page).forEach(img => { img.src = new URL('assets/' + img.getAttribute('src').split('/').pop(), BASE).href; });
    if (production) page.classList.add('proof-page--production');
    else {
      page.style.setProperty('--proof-bg', job.pageColor);
      page.dataset.ink = inkFor(job.pageColor).data;
    }
    Proto.fill(page, {
      headerLeft: [job.managementGroup, job.property].filter(Boolean).join(' / '),
      headerRight: [job.number, job.description].filter(Boolean).join(' '),
      optionChip: state.options.length > 1 ? 'Option ' + (index + 1) : '',
    });
    const art = $('[data-list="proofImages"]', page);
    art.dataset.axis = option.layout === 'column' ? 'y' : 'x';   // drag-to-reorder follows the stacking
    listInto(art, option.images, (fig, image, i) => {
      fig.dataset.index = i;
      const img = $('[data-proof-img]', fig);
      img.src = image.url;
      img.alt = image.label;
      const label = $(':scope > .proof-image__label', fig);
      $(':scope > [data-proof-label]', label).value = image.label;
      $(':scope > .proof-image__label-text', label).textContent = image.label;
      listInto($('[data-list="extraLabels"]', fig), extrasOf(image), (el, extra) => {
        el.dataset.key = extra.key;
        el.style.setProperty('--label-x', (extra.x * 100).toFixed(2) + '%');   // dynamic value
        $('[data-proof-label]', el).value = extra.label;
        setFields(el, { label: extra.label });
      });
    });
    if (!production) {
      listInto($('[data-list="footerBoxes"]', page), footerBoxes(option), (box, b) => {
        listInto($('[data-list="sections"]', box), b.sections, (sec, s) => {
          listInto($('[data-list="items"]', sec), s.items, (li, it) => li.classList.toggle('proof-footer__item--sub', !!it.sub));
        });
      });
    }
    return page;
  }

  // Proof: one shared scale, the largest that fits, rounded down to 5%, never above 100%
  function proofScale(option, page) {
    if (!option.images.length) return 0;
    const box = page ? artBox(page) : estimateArtBox(option);
    const pct = fitPct(option.images, box, option.layout);
    return Math.max(5, Math.floor(pct * 100 / 5) * 5);
  }

  function artBox(page) {
    const art = $('.proof-page__art', page);
    const cs = getComputedStyle(art);
    return {
      w: (art.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)) / PX_PER_IN,
      h: (art.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom)) / PX_PER_IN,
      over: IMAGE_OVERHEAD,
      gap: (parseFloat(page.dataset.layout === 'column' ? cs.rowGap : cs.columnGap) || 0) / PX_PER_IN,
    };
  }

  // Before the page exists (editor note): page minus header/footer allowance
  function estimateArtBox(option) {
    const land = option.orientation === 'landscape';
    return { w: (land ? 17 : 11) - 1, h: (land ? 11 : 17) - 3.6, gap: option.layout === 'column' ? 0.35 : 0.6, over: IMAGE_OVERHEAD };
  }

  // Height each image adds besides its art: label (14pt) + "Shown at" (11pt) + two 0.18in gaps
  const IMAGE_OVERHEAD = (14 + 11) * 1.2 / 72 + 2 * 0.18;

  function fitPct(images, box, layout) {
    const n = images.length;
    if (layout === 'column') {
      const sumH = images.reduce((s, i) => s + i.heightIn, 0);
      const maxW = Math.max(...images.map(i => i.widthIn));
      return Math.min(1, (box.h - box.gap * (n - 1) - box.over * n) / sumH, box.w / maxW);
    }
    const sumW = images.reduce((s, i) => s + i.widthIn, 0);
    const maxH = Math.max(...images.map(i => i.heightIn));
    return Math.min(1, (box.w - box.gap * (n - 1)) / sumW, (box.h - box.over) / maxH);
  }

  function fitProofImages(page, option) {
    if (!option.images.length) return;
    const pct = proofScale(option, page) / 100;
    $$('.proof-image', page).forEach(fig => {
      const img = option.images[Number(fig.dataset.index)];
      fig.style.width = (img.widthIn * pct) + 'in';   // dynamic value
      setFields(fig, { scale: 'Shown at ' + Math.round(pct * 100) + '%' });
    });
  }

  // Production art: first image at 100% (or as large as fits), the rest share what's left
  function fitProductionImages(page, option) {
    const box = artBox(page);
    const [first, ...rest] = option.images;
    const col = option.layout === 'column';
    const p1 = Math.min(1, box.w / first.widthIn, (box.h - box.over) / first.heightIn);
    let p2 = 1;
    if (rest.length) {
      const left = col ? { w: box.w, h: box.h - first.heightIn * p1 - box.over - box.gap, gap: box.gap, over: box.over } : { w: box.w - first.widthIn * p1 - box.gap, h: box.h, gap: box.gap, over: box.over };
      p2 = Math.max(0.05, fitPct(rest, left, option.layout));
    }
    $$('.proof-image', page).forEach(fig => {
      const i = Number(fig.dataset.index);
      const img = option.images[i];
      const pct = i === 0 ? p1 : p2;
      fig.style.width = (img.widthIn * pct) + 'in';   // dynamic value
      setFields(fig, { scale: 'Shown at ' + Math.floor(pct * 100) + '%' });
      $('.proof-image__scale', fig).classList.toggle('is-reduced', i === 0 && p1 < 1);
    });
  }

  /* --- ConstructionSheet ---------------------------------------------- */

  function buildSheetPage(option, index) {
    const page = cloneTemplate('tpl-sheet-page');
    const job = state.job;
    const geo = G.compute(option);
    page.dataset.stage = job.stage;
    const ccStandard = option.product === 'check-presenter' && isStandardCheckPresenter(option);

    setFields(page, {
      jobNumber: job.number ? 'Job ' + job.number : 'Job —',
      optionChip: state.options.length > 1 ? 'Option ' + (index + 1) : '',
      stageBanner: 'For ' + job.stage + (job.stage === 'Production' ? '' : ' only'),
      nonStandard: job.nonStandard || (option.product === 'check-presenter' && !ccStandard) ? 'Non-standard configuration' : '',
      managementGroup: job.managementGroup || '—',
      property: job.property || '—',
      description: job.description || '—',
      optionName: option.name || 'Option ' + (index + 1),
      coverSize: G.formatSize(geo.flatW, geo.flatH),
      gap: option.panels.length > 1 ? fmt(geo.gap) : '—',
      construction: PRODUCTS[option.product] + ' · ' + option.panels.length + ' panel' + (option.panels.length > 1 ? 's' : '') + (geo.gatefold ? ', gatefold' : '') + (ccStandard ? ' · standard CC interior' : ''),
      notesHeading: job.notes ? 'Notes' : '',
      notes: job.notes,
    });

    listInto($('[data-list="sheetPanels"]', page), geo.panels.map((gp, i) => {
      const p = option.panels[i];
      const boards = gp.binding && gp.binding.type === 'interiorBoards';
      return {
        label: gp.label,
        core: (G.CORES.find(c => c.key === p.core) || {}).label + (p.core === 'woodshop' ? ' · ' + fmt(num(p.revealIn)) + ' sailcloth reveal' + (option.revealEdges.length ? ' (' + option.revealEdges.join(', ') + ')' : '') : ''),
        interior: (boards ? 'Interior board · ' + gp.binding.heldBy + ' · ' + gp.binding.boardType : (G.INTERIORS.find(x => x.key === p.interior) || {}).label) + (panelFeatures(option, i).length ? ' · ' + panelFeatures(option, i).join(', ') : ''),
        binding: gp.binding ? G.bindingType(gp.binding.type).label : '—',
        inserts: insertText(gp, '; '),
        offsets: gp.binding ? fmt(gp.offsets.h) + ' × ' + fmt(gp.offsets.v) + (gp.gatefoldAdd ? ' +' + fmt(gp.gatefoldAdd) + ' gatefold' : '') : '—',
        board: G.formatSize(gp.boardW, geo.boardH) + (gp.matched ? ' (matched)' : ''),
      };
    }));

    const counts = { ext: 0, int: 0 };
    listInto($('[data-list="sheetMaterials"]', page), option.materials.filter(m => m.name).map(m => ({
      number: ++counts[m.side], side: m.side === 'ext' ? 'Exterior' : 'Interior',
      internal: resolveMaterial(m.name).internal, fn: m.fn,
    })));

    const labels = labelsOf(option);
    listInto($('[data-list="sheetHardware"]', page), option.bindings.flatMap(b => bindingParts(b).map(p => ({
      partNumber: p.part ? p.part.partNumber : 'TBD',
      category: p.category,
      spec: [p.spec, p.color, p.wrap ? 'wrap: ' + resolveMaterial(p.wrap).internal : ''].filter(Boolean).join(' · ') || '—',
      panels: b.rows.map((r, i) => (G.rowInUse(r) ? labels[i] : null)).filter(Boolean).join(', ') || '—',
    }))));

    const mats = materialChoices(option);
    listInto($('[data-list="sheetDecoration"]', page), option.decoration.map(d => ({
      type: decorTitle(option, d), material: (mats.find(m => m.value === d.material) || { name: '—' }).name,
      artwork: artworkName(option, d) || '—', details: decorDetails(d) || '—',
    })));

    $('[data-drawing-slot]', page).append(buildDrawing(option));
    return page;
  }

  /* --- InteriorBoardSheet ----------------------------------------------
     Same content rules as Core's BinderyInteriorBoardDocument.cs, read
     from the option's Interior Boards card:
       • board / carrier size = size + allowance: 1/8" when the board is
         wrapped, otherwise 1/16" for corners and 1/8" for tabs
       • sizes print as #.000, rounded half-to-even like the legacy XSLT
       • quantities = per-piece count × order quantity
       • tabs on a 1-panel job get the 70pt Davey board note
       • carriers have their own size here (Core reuses the board's) */

  function sizeAllowance(heldBy, wrapped) {
    if (wrapped) return 0.125;
    return heldBy === 'corners' ? 0.0625 : 0.125;
  }

  // format-number(x, '#.000') with round-half-to-even (8.5625 → 8.562)
  function legacyInches(v) {
    const scaled = v * 1000;
    const floor = Math.floor(scaled);
    const diff = scaled - floor;
    let r = diff > 0.5 + 1e-9 ? floor + 1 : diff < 0.5 - 1e-9 ? floor : (floor % 2 === 0 ? floor : floor + 1);
    const s = (r / 1000).toFixed(3);
    return s.startsWith('0') ? s.slice(1) : s;
  }

  const usDate = v => {
    if (!v) return '';
    const d = new Date(v);
    return isNaN(d) ? String(v) : String(d.getMonth() + 1).padStart(2, '0') + '/' + String(d.getDate()).padStart(2, '0') + '/' + d.getFullYear();
  };

  function buildBoardSheet(option) {
    const b = interiorBoards(option);
    if (!b || !b.rows.some(G.rowInUse)) return null;
    const job = state.job;
    const qty = num(job.quantity);
    const page = cloneTemplate('tpl-board-sheet');
    const hold = b.heldBy === 'corners' ? 'Corner' : 'Tab';
    const wrapped = b.boardType === 'Wrapped Board';
    const allowance = sizeAllowance(b.heldBy, wrapped);
    const dims = r => legacyInches(num(r.w) + allowance) + '" x ' + legacyInches(num(r.h) + allowance) + '"';
    const asMaterial = name => (name && resolveMaterial(name).material ? resolveMaterial(name).internal : name);

    setFields(page, {
      formBold: hold.toUpperCase() + ' BOARD',
      formRest: ' REQUEST FORM',
      lastModified: 'LAST MODIFIED BY ' + (job.lastModifiedBy || '').toUpperCase(),
      jobNumber: job.number || '—',
      detail: ' (Detail ' + (job.detailNum || 1) + ')',
      customer: job.customerName ? job.customerName + ' (' + job.customerId + ')' : '',
      jobName: job.description,
      approved: usDate(job.approvedDate),
      printed: usDate(new Date()),
      boardTypeHeading: wrapped ? 'BOARD TYPE & WRAP' : 'BOARD TYPE',
      boardType: b.boardType,
      boardWrap: asMaterial(b.boardWrap) || 'No board wrap picked',
      constructionHeading: hold.toUpperCase() + ' CONSTRUCTION',
      holdSizeLabel: hold + ' Size: ',
      holdSize: b.holdSize,
      holdWrapLabel: hold + ' Wrap: ',
      holdWrap: asMaterial(b.holdWrap),
      instructions: b.instructions,
      pageOf: 'Page 1 of 1',
    });
    // Panels with the same size share one line (Core's model is a list of
    // board sizes); per-piece counts add up
    const bySize = rows => {
      const map = new Map();
      rows.forEach(r => {
        const key = dims(r);
        map.set(key, (map.get(key) || 0) + num(r.count));
      });
      return [...map.entries()];
    };
    const label = wrapped ? 'DOUBLE THICK' : b.boardType.toUpperCase();
    listInto($('[data-list="boards"]', page), bySize(b.rows.filter(G.rowInUse)).map(([d, count], i) => ({
      type: label, size: 'SIZE ' + (i + 1) + ':', dims: d, qty: '(QTY: ' + count * qty + ')',
    })));
    // Legacy quirk kept: no closing inch mark after the carrier height
    const carriers = b.carriers.filter(G.rowInUse);
    listInto($('[data-list="carriers"]', page), bySize(carriers).map(([d, count]) => ({ dims: d.replace(/"$/, ''), qty: '(QTY: ' + count * qty + ')' })));
    const show = { hasWrap: wrapped, davey: b.heldBy === 'tabs' && option.panels.length === 1, hasCarriers: !!carriers.length, hasInstructions: !!b.instructions };
    $$('[data-show-sheet]', page).forEach(el => Proto.show(el, show[el.dataset.showSheet]));
    return page;
  }

  /* ── Artwork ─────────────────────────────────────────────────────── */

  function guessLabel(name) {
    const hit = lib.labels.find(l => name.toLowerCase().includes(l.toLowerCase()));
    return hit || name;
  }

  async function handleFiles(files) {
    for (const file of files) {
      try {
        if (window.OptImport.accepts(file)) {
          const result = await window.OptImport.read(file);
          const base = current();
          result.options.forEach((keys, i) => {
            const images = keys.map(k => { const e = result.images.get(k); return { ...e.image, label: e.label || e.image.name, warnings: [] }; });
            if (i === 0 && !base.images.length) base.images = images;
            else {
              const copy = structuredClone({ ...base, images: [] });
              copy.id = newId();
              copy.images = images;
              state.options.push(copy);
            }
          });
          Toastr.success(result.options.length + ' options from ' + result.source);
        } else if (window.ImageImport.accepts(file)) {
          const img = await window.ImageImport.read(file);
          current().images.push({ ...img, label: guessLabel(img.name) });
          (img.warnings || []).forEach(w => Toastr.warning(w, img.name));
        } else {
          Toastr.error(file.name + ' isn’t a PSD, PNG, JPG or .opt file.');
        }
      } catch (err) {
        Toastr.error(err.message || String(err), file.name);
      }
    }
    renderEditor();
  }

  /* ── Save (print) ──────────────────────────────────────────────────
     Each output builds its pages per option. The stage's set saves
     several outputs as one PDF, option by option. */

  const OUTPUT_NAMES = { proof: 'Rendering', sheet: 'Construction Sheet', boards: 'Interior Boards', art: 'Production Art' };

  function pagesFor(output, option, i) {
    if (output === 'proof') return [[buildProofPage(option, i), option, 'proof']];
    if (output === 'sheet') return [[buildSheetPage(option, i), option, 'sheet']];
    if (output === 'boards') { const p = buildBoardSheet(option); return p ? [[p, option, 'boards']] : []; }
    if (output === 'art') return option.images.length ? [[buildProofPage(option, i, true), option, 'art']] : [];
    return [];
  }

  async function save(outputs, name) {
    const root = $('[data-print-root]');
    const pages = [];
    state.options.forEach((option, i) => outputs.forEach(o => pages.push(...pagesFor(o, option, i))));
    if (!pages.length) { Toastr.warning('Nothing to save: ' + outputs.map(o => OUTPUT_NAMES[o].toLowerCase()).join(', ') + ' has no pages yet.'); return; }
    root.replaceChildren(...pages.map(p => p[0]));
    await Promise.all($$('img', root).map(img => img.decode().catch(() => {})));
    // Lay the pages out (off screen) so the art can be measured
    root.style.cssText = 'display:block;position:absolute;left:-100000px;top:0';
    pages.forEach(([page, option, type]) => {
      if (type === 'proof') fitProofImages(page, option);
      if (type === 'art') fitProductionImages(page, option);
    });
    root.style.cssText = '';

    const title = document.title;
    document.title = (state.job.number || 'Job') + ' ' + name;
    document.body.classList.add('mcs-printing');
    window.print();
    document.body.classList.remove('mcs-printing');
    document.title = title;
  }

  const saveDefault = () => {
    const set = SAVE_SETS[state.job.stage];
    return save(set.outputs, state.job.stage === 'Proof' ? 'Rendering' : state.job.stage + ' Set');
  };
  const saveOutput = output => save([output], OUTPUT_NAMES[output]);

  /* ── EditDrawer (pattern: Bindery Proofing) ─────────────────────────
     Takes the spec column's place, no overlay. Edits write to state as
     you type, so the preview updates beside the drawer. Opening takes a
     snapshot; Cancel, the ✕ or Escape restores it. Angular: edit a copy
     of the form model and commit it on Done. */

  let editing = null;   // { kind, snapshot }
  const takeSnapshot = () => ({ job: structuredClone(state.job), options: structuredClone(state.options), selected: state.selected });

  function selectTab(tab) {
    state.tab = tab;
    $$('[data-mcs-tab]').forEach(b => b.classList.toggle('active', b.dataset.mcsTab === tab));
    $$('[data-mcs-tab-panel]').forEach(p => p.classList.toggle('active', p.dataset.mcsTabPanel === tab));
  }

  function setDrawerTitle() {
    if (!editing) return;
    setFields($('[data-flyout]'), { flyoutTitle: 'Edit option ' + (state.selected + 1) });
  }

  // snapshot: pass one taken before a change Cancel should undo (Add option)
  function openEditor(tab, snapshot) {
    const wasOpen = !!editing;
    editing = { snapshot: snapshot || (editing ? editing.snapshot : takeSnapshot()) };
    selectTab(tab || 'construction');
    setDrawerTitle();
    renderEditor();
    if (!wasOpen) {
      openModal('mcsEdit');
      $('#modal-mcsEdit .aside-body').scrollTop = 0;
    }
  }

  function closeEditor(keep) {
    if (!editing) return;
    if (!keep) {
      state.job = editing.snapshot.job;
      state.options = editing.snapshot.options;
      state.selected = editing.snapshot.selected;
    }
    editing = null;
    closeModal('mcsEdit');
    renderEditor();
  }

  /* ── Events ──────────────────────────────────────────────────────── */

  function setPath(obj, path, value) {
    const keys = path.split('.');
    const last = keys.pop();
    keys.reduce((o, k) => o[k], obj)[last] = value;
  }

  function valueOf(el) {
    if (el.type === 'checkbox') return el.checked;
    if (el.type === 'number') return el.value === '' ? '' : Number(el.value);
    return el.value;
  }

  const rowById = (list, el) => list.find(r => r.id === el.closest('[data-id]').dataset.id);
  const indexOf = el => Number(el.closest('[data-index]').dataset.index);

  // Typing: update state, refresh values only. Selects, radios and
  // checkboxes (on change) re-render the editor.
  function onInput(e) {
    const el = e.target;
    if (!inTool(el)) return;
    const option = current();
    const changed = e.type === 'change';
    let structural = false;

    if (el.hasAttribute('data-proof-label')) {
      // Typed on the preview: update the state and the print copy only, so the
      // field isn't rebuilt under the cursor; the rest refreshes on change
      const fig = el.closest('.proof-image');
      const image = option.images[Number(fig.dataset.index)];
      const extraEl = el.closest('.proof-image__extra-label');
      if (extraEl) extrasOf(image).find(x => String(x.key) === extraEl.dataset.key).label = el.value;
      else image.label = el.value;
      el.parentElement.querySelector('.proof-image__label-text').textContent = el.value;
      if (changed) renderEditor();
      return;
    }
    if (el.dataset.input) {
      setPath(state, el.dataset.input, valueOf(el));
      if (el.dataset.input === 'job.number' && changed) lookupJob();
    } else if (el.dataset.optInput) {
      option[el.dataset.optInput] = valueOf(el);
      structural = el.tagName === 'SELECT' || el.type === 'checkbox';
    } else if (el.hasAttribute('data-panel-custom')) {
      // Applied on change only, so typing "12" doesn't pass through 1 panel
      if (!changed) return;
      const n = Math.round(num(el.value));
      if (n >= 1) { setPanelCount(option, Math.min(n, Number(el.max))); option.gatefold = false; }
      structural = true;
    } else if (el.hasAttribute('data-core-input')) {
      setLinked(option.panels, indexOf(el), 'core', 'coreLinked', el.value); structural = true;
    } else if (el.hasAttribute('data-reveal-input')) {
      setLinked(option.panels, indexOf(el), 'revealIn', 'revealLinked', num(el.value));
      syncLinkedInputs('[data-reveal-input]', x => option.panels[indexOf(x)].revealIn);
    } else if (el.hasAttribute('data-reveal-edge')) {
      option.revealEdges = $$('[data-reveal-edge]:checked').map(x => x.value); structural = true;
    } else if (el.dataset.panelInput) {
      option.panels[indexOf(el)][el.dataset.panelInput] = el.value; structural = true;
    } else if (el.hasAttribute('data-feature-panel')) {
      const row = el.closest('[data-feature-row]');
      const f = option.features.find(x => x.id === row.dataset.id);
      f.panels = $$('[data-feature-panel]:checked', row).map(x => Number(x.value));
      setFields(row, { where: whereText(option, f) });
    } else if (el.dataset.rowInput) {
      const b = bindingById(option, el.closest('[data-binding-card]').dataset.id);
      const key = el.dataset.rowInput;
      setRowField(b, indexOf(el), key, el.value === '' ? '' : Number(el.value));
      syncLinkedInputs('[data-binding-card][data-id="' + b.id + '"] [data-row-input="' + key + '"]', x => b.rows[indexOf(x)][key]);
      // A panel may have gained or lost its binding: refresh the panel cards
      // only. (Re-rendering the card here would swallow the click that
      // caused this blur.)
      if (changed && (key === 'w' || key === 'h')) renderPanels(option);
    } else if (el.dataset.carrierInput) {
      const b = bindingById(option, el.closest('[data-binding-card]').dataset.id);
      rowById(b.carriers, el)[el.dataset.carrierInput] = el.value === '' ? '' : Number(el.value);
    } else if (el.dataset.bindingInput) {
      const b = bindingById(option, el.closest('[data-binding-card]').dataset.id);
      const key = el.dataset.bindingInput;
      b[key] = el.value;
      if (key === 'spec') { const t = G.bindingType(b.type).hardware; if (!hwColors(t.color, b.spec).includes(b.color)) b.color = ''; }
      structural = el.tagName === 'SELECT';
    } else if (el.dataset.materialInput) {
      const m = rowById(option.materials, el);
      m[el.dataset.materialInput] = el.value;
      if (el.dataset.materialInput === 'name' && changed) {
        // Refresh this row's Function list only (see the binding note above)
        const fns = functionsFor(m.name);
        if (!fns.includes(m.fn)) m.fn = fns[0] || '';
        fillSelect($('[data-material-input="fn"]', el.closest('tr')), fns, m.fn);
      }
      if (el.tagName === 'SELECT') structural = true;
    } else if (el.dataset.decorInput) {
      rowById(option.decoration, el)[el.dataset.decorInput] = el.value;
    } else if (el.dataset.imageInput) {
      option.images[indexOf(el)].label = el.value;
    } else {
      return;
    }

    if (structural && changed) renderEditor(); else renderDerived();
  }

  function lookupJob() {
    const id = Number(state.job.number);
    if (!id || !window.MockData) return;
    MockData.ready.then(db => {
      const job = db.find('jobs', id);
      if (!job) return;
      const customer = db.find('customers', job.customerId);
      const group = customer && customer.managementGroupId ? db.find('customers', customer.managementGroupId) : null;
      state.job.description = state.job.description || job.jobDescription || '';
      state.job.property = state.job.property || (customer ? customer.name : '');
      state.job.managementGroup = state.job.managementGroup || (group ? group.name : '');
      state.job.customerId = customer ? customer.id : '';
      state.job.customerName = customer ? customer.name : '';
      state.job.approvedDate = job.productionApprovedDate || '';
      state.job.lastModifiedBy = job.lastModifiedBy || '';
      renderEditor();
      if (!EMBEDDED) Toastr.success('Filled from job ' + id);
    });
  }

  function onClick(e) {
    // Where? dropdowns close on any click outside them
    $$('[data-where][open]').forEach(d => { if (!d.contains(e.target)) d.open = false; });
    if (!inTool(e.target)) { closeSaveMenu(); return; }
    const btn = e.target.closest('[data-action], [data-mcs-tab], [data-mcs-preview], .seg-toggle-btn, .btn-group-option');
    if (!btn) { closeSaveMenu(); return; }
    const option = current();

    if (btn.dataset.mcsTab) { selectTab(btn.dataset.mcsTab); return; }
    if (btn.matches('.seg-toggle-btn, .btn-group-option')) { onSeg(btn, option); return; }
    if (btn.dataset.action !== 'toggle-save-menu') closeSaveMenu();

    const card = btn.closest('[data-binding-card]');
    const binding = card ? bindingById(option, card.dataset.id) : null;

    switch (btn.dataset.action) {
      case 'select-option': state.selected = indexOf(btn); setDrawerTitle(); break;
      case 'add-option': {
        const before = takeSnapshot();
        state.options.push(newOption());
        state.selected = state.options.length - 1;
        openEditor('construction', before);   // Cancel removes the new option
        return;
      }
      case 'duplicate-option': {
        const i = indexOf(btn);
        const copy = structuredClone(state.options[i]);
        copy.id = newId();
        state.options.splice(i + 1, 0, copy);
        state.selected = i + 1;
        setDrawerTitle();
        break;
      }
      case 'delete-option': {
        if (state.options.length === 1) { Toastr.warning('A job needs at least one option.'); return; }
        state.options.splice(indexOf(btn), 1);
        state.selected = Math.min(state.selected, state.options.length - 1);
        setDrawerTitle();
        break;
      }
      case 'apply-standard-cc': applyStandardCheckPresenter(option); break;
      case 'toggle-core-link': toggleLinked(option.panels, indexOf(btn), 'core', 'coreLinked'); break;
      case 'toggle-reveal-link': toggleLinked(option.panels, indexOf(btn), 'revealIn', 'revealLinked'); break;
      case 'add-binding': option.bindings.push(newBinding(btn.dataset.type, option.panels.length)); break;
      case 'add-feature': {
        const f = { id: newId(), name: btn.dataset.feature, panels: option.panels.length === 1 ? [0] : [] };
        option.features.push(f);
        if (!f.panels.length) openWhere.add(f.id);
        break;
      }
      case 'remove-feature': option.features = option.features.filter(f => f.id !== btn.closest('[data-feature-row]').dataset.id); break;
      case 'remove-binding': option.bindings = option.bindings.filter(b => b !== binding); break;
      case 'toggle-row-link': toggleRowLink(binding, indexOf(btn), btn.dataset.fieldKey); break;
      case 'add-carrier': {
        const i = indexOf(btn);
        const row = binding.rows[i];
        binding.carriers.push({ id: newId(), panel: i, w: row.w, h: row.h, count: 1, hOff: row.hOff, vOff: row.vOff });
        break;
      }
      case 'remove-carrier': binding.carriers = binding.carriers.filter(c => c.id !== btn.closest('[data-carrier-row]').dataset.id); break;
      case 'add-material': option.materials.push({ id: newId(), side: btn.dataset.side, name: '', fn: '' }); break;
      case 'remove-material': option.materials = option.materials.filter(m => m.id !== btn.closest('[data-id]').dataset.id); break;
      case 'add-decoration': {
        const d = newDecoration(btn.dataset.type);
        d.material = (option.materials.find(m => m.side === 'ext' && m.name) || {}).id || '';
        if (option.images.length === 1) d.artwork = artworkChoices(option)[0].value;
        option.decoration.push(d);
        break;
      }
      case 'remove-decoration': option.decoration = option.decoration.filter(d => d.id !== btn.closest('[data-id]').dataset.id); break;
      case 'image-add-label': {
        const image = option.images[indexOf(btn)];
        extrasOf(image).push({ key: newId(), label: newExtraLabel(image), x: 0.5 });
        break;
      }
      case 'label-remove': {
        const image = option.images[indexOf(btn)];
        const key = btn.closest('.proof-image__extra-label').dataset.key;
        image.extras = extrasOf(image).filter(x => String(x.key) !== key);
        option.decoration.forEach(d => { if (d.artwork === image.id + ':' + key) d.artwork = ''; });
        break;
      }
      case 'remove-image': option.images.splice(indexOf(btn), 1); break;
      case 'edit-option': openEditor(btn.dataset.editTab); return;
      case 'save-edit': closeEditor(true); return;
      case 'cancel-edit': closeEditor(false); return;
      case 'toggle-save-menu': toggleSaveMenu(); return;
      case 'save-default': saveDefault(); return;
      case 'save-output': saveOutput(btn.dataset.output); return;
      default: return;
    }
    renderEditor();
  }

  // Segmented toggle: job stage, panel count, page, image layout, held by
  function onSeg(btn, option) {
    const v = btn.dataset.value;
    if (btn.dataset.segJob) state.job[btn.dataset.segJob] = v;
    else if (btn.dataset.segOpt === 'panelCount') {
      setPanelCount(option, v === 'gatefold' ? 3 : Number(v));
      option.gatefold = v === 'gatefold';
    }
    else if (btn.dataset.segOpt) option[btn.dataset.segOpt] = v;
    else if (btn.dataset.segDecor) {
      const d = rowById(option.decoration, btn);
      const key = btn.dataset.segDecor;
      d[key] = d[key] === btn.dataset.value ? '' : btn.dataset.value;   // click again to clear
    }
    else if (btn.dataset.segBinding) bindingById(option, btn.closest('[data-binding-card]').dataset.id)[btn.dataset.segBinding] = v;
    renderEditor();
  }

  function toggleSaveMenu(open) {
    const menu = $('[data-save-menu]');
    const show = open == null ? menu.hidden : open;
    menu.hidden = !show;
    $('[data-action="toggle-save-menu"]').setAttribute('aria-expanded', String(show));
  }
  const closeSaveMenu = () => toggleSaveMenu(false);

  function wireDropzone() {
    const zone = $('[data-dropzone]');
    const picker = $('[data-action="pick-art"]');
    picker.addEventListener('change', () => { handleFiles([...picker.files]); picker.value = ''; });
    ['dragenter', 'dragover'].forEach(t => zone.addEventListener(t, e => { e.preventDefault(); zone.classList.add('is-dragover'); }));
    ['dragleave', 'drop'].forEach(t => zone.addEventListener(t, () => zone.classList.remove('is-dragover')));
    zone.addEventListener('drop', e => { e.preventDefault(); handleFiles([...e.dataTransfer.files]); });
  }

  /* ── Embed: the job page's Construction tab ───────────────────────
     The job page loads this page with ?embed=1&jobId=…, holds the Save
     button in its own header, and calls window.IntegratedMcs. */

  let lastNotice = '';
  function notifyHost() {
    if (!EMBEDDED) return;
    const label = SAVE_SETS[state.job.stage].label;
    if (label === lastNotice) return;
    lastNotice = label;
    window.dispatchEvent(new CustomEvent('mcs:stage', { detail: { stage: state.job.stage, label } }));
  }

  // refresh(): the job page calls it when the Construction tab is shown
  // (the preview can't measure itself while the tab is hidden)
  window.IntegratedMcs = {
    saveDefault, saveOutput,
    saveLabel: () => SAVE_SETS[state.job.stage].label,
    refresh: () => renderEditor(),
    setJob: id => { if (String(id) !== String(state.job.number)) { state.job.number = String(id); lookupJob(); } },
  };

  /* ── Init ────────────────────────────────────────────────────────── */

  function seed() {
    const o = newOption();
    state.job.quantity = 30;
    o.materials[0].name = 'Majilite Attache Copper (#50)';
    o.materials[1].name = 'Black Lexide';
    const boards = newBinding('interiorBoards', 2);
    boards.rows.forEach(r => { r.w = 8.5; r.h = 11; });
    boards.rows[0].count = 2;
    boards.rows[1].count = 1;
    o.bindings.push(boards);
    o.decoration.push({ ...newDecoration('deboss'), material: o.materials[0].id, die: 'New', finish: 'Blind' });
    state.options.push(o);
  }

  document.addEventListener('DOMContentLoaded', async () => {
    seed();
    // The flyout sits outside .mcs-page, so listen on the document
    document.addEventListener('input', onInput);
    document.addEventListener('change', onInput);
    document.addEventListener('click', onClick);

    // Reorder images by dragging their grip on the preview (sortable.js)
    document.addEventListener('sortable:change', e => {
      const art = e.target.closest('.mcs-preview .proof-page__art');
      if (!art) return;
      const option = current();
      option.images = $$('.proof-image', art).map(fig => option.images[Number(fig.dataset.index)]);
      renderEditor();
    });

    // Extra labels: drag the grip sideways (or arrow keys: 1%, Shift 10%)
    let moving = null;   // { el, extra, grab }
    const extraOf = el => {
      const image = current().images[Number(el.closest('.proof-image').dataset.index)];
      return extrasOf(image).find(x => String(x.key) === el.dataset.key);
    };
    const clampX = (el, x) => Math.max(0, Math.min(1 - el.offsetWidth / el.parentElement.offsetWidth, x));
    const placeX = (el, x) => el.style.setProperty('--label-x', (x * 100).toFixed(2) + '%');   // dynamic value
    document.addEventListener('pointerdown', e => {
      const grip = e.target.closest && e.target.closest('.mcs-preview [data-label-drag]');
      if (!grip || e.button !== 0) return;
      const el = grip.closest('.proof-image__extra-label');
      e.preventDefault();
      grip.setPointerCapture(e.pointerId);
      moving = { el, extra: extraOf(el), grab: e.clientX - el.getBoundingClientRect().left };
      el.classList.add('is-moving');
    });
    document.addEventListener('pointermove', e => {
      if (!moving) return;
      const row = moving.el.parentElement.getBoundingClientRect();   // screen px, so the preview's scale cancels out
      moving.extra.x = clampX(moving.el, (e.clientX - moving.grab - row.left) / row.width);
      placeX(moving.el, moving.extra.x);
    });
    const stopMoving = () => { if (moving) { moving.el.classList.remove('is-moving'); moving = null; } };
    document.addEventListener('pointerup', stopMoving);
    document.addEventListener('pointercancel', stopMoving);
    document.addEventListener('keydown', e => {
      const grip = e.target.closest && e.target.closest('.mcs-preview [data-label-drag]');
      if (!grip || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
      e.preventDefault();
      const el = grip.closest('.proof-image__extra-label');
      const extra = extraOf(el);
      extra.x = clampX(el, extra.x + (e.shiftKey ? 0.1 : 0.01) * (e.key === 'ArrowLeft' ? -1 : 1));
      placeX(el, extra.x);
    });
    // Remember which Where? dropdowns are open so re-renders keep them open
    document.addEventListener('toggle', e => {
      const row = e.target.matches && e.target.matches('[data-where]') && e.target.closest('[data-feature-row]');
      if (row) e.target.open ? openWhere.add(row.dataset.id) : openWhere.delete(row.dataset.id);
    }, true);
    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape') return;
      if (!$('[data-save-menu]').hidden) closeSaveMenu();
      else if (editing) closeEditor(false);
    });
    wireDropzone();
    // Print root sits on <body> so printing can hide everything else (job page too)
    document.body.append($('[data-print-root]'));
    window.addEventListener('resize', scalePreview);
    renderEditor();
    await loadLibrary();
    if (EMBEDDED) { state.job.number = Proto.param('jobId') || ''; lookupJob(); }
    renderEditor();
  }, { once: true });
})();
