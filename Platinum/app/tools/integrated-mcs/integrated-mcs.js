/* ==================================================================
   IntegratedMcs — prototype behavior. PROTOTYPE ONLY.
   The markup lives in integrated-mcs.html; this file keeps one state
   object, writes inputs back into it, and re-renders from it.

   In Angular:
     state            → a store / signals (job + options[])
     render*()        → template bindings (@for / @if / [value])
     CoverGeometry    → CoverGeometryService (cover-geometry.js)
     CoverComponents  → inventory hardware + computed parts list (cover-components.js)
     fieldRef()       → [(ngModel)]: which value a field reads and writes
     loadLibrary()    → material API (Google Sheet / CSV here) + inventory
     handleFiles()    → artwork import service (import/*.js)
     save()           → print service (proof, construction sheet,
                        interior board sheet, production art)

   Sections: helpers · library · state · linking · Artwork Views ·
   checks · field binding · editor render · derived render · size editor ·
   decoration · outputs · artwork · save · flyout · events · embed · init
   ================================================================== */
(function () {
  'use strict';

  const G = window.CoverGeometry;
  const C = window.CoverComponents;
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

  // Shows the parts of a shared template that apply: [data-hold-for="corners tabs"]
  function showFor(root, attr, value) {
    root.querySelectorAll('[' + attr + ']').forEach(el => Proto.show(el, el.getAttribute(attr).split(' ').includes(value)));
  }

  /* ── Library: materials (Google Sheet) + hardware (inventory) ──────── */

  const lib = {
    status: 'Loading material library…',
    materials: [], detail: {}, labels: [], materialOptions: [],
  };

  // Suggestions for each combobox (data-source). Materials are grouped like
  // Bindery Proofing's: each detail list (Bookcloth, Rockboard), then the generic ones.
  const HOLD_SIZES = ['Standard', 'Large'];   // not in inventory yet (HANDOFF-DECISIONS.md #16)
  function comboOptions(el) {
    const plainList = values => values.map(value => ({ value }));
    const withStock = value => [{ value, group: 'Stock' }, ...lib.materialOptions];
    switch (el.dataset.source) {
      case 'materials': return lib.materialOptions;
      case 'holdWraps': return withStock('Regular Black');
      case 'loopMaterials': return withStock('Elastic');
      case 'holdSizes': return plainList(HOLD_SIZES);
      case 'imageLabels': return plainList(lib.labels);
      default: return [];
    }
  }

  async function loadLibrary() {
    try {
      const { source, data } = await window.loadSheetData();
      lib.materials = data.materials;
      lib.labels = data.imageLabels || [];
      Object.entries(data.detailLists).forEach(([material, names]) => {
        names.forEach(name => {
          lib.detail[name] = { material, customer: (data.customerNames[material] || {})[name] || name };
        });
      });
      const lists = [...new Set(data.materials.map(m => m.detailList).filter(l => data.detailLists[l]))];
      lib.materialOptions = [
        ...lists.flatMap(group => data.detailLists[group].map(value => ({ value, group }))),
        ...data.materials.map(m => ({ value: m.name, group: 'Materials' })),
      ];
      lib.status = source === 'live' ? 'Material library: live sheet' : 'Material library: saved copy';
    } catch (err) {
      console.warn('[integrated-mcs] material library failed', err);
      lib.status = 'Material library unavailable';
    }
    try {
      C.setInventory(await MockData.ready);
    } catch (err) {
      console.warn('[integrated-mcs] hardware list failed', err);
    }

  }

  // What a material name prints as on each output
  function resolveMaterial(name) {
    if (!name) return null;
    if (/^elastic$/i.test(name.trim())) return { material: 'Stock', internal: 'Elastic', customer: 'Elastic' };
    if (/^regular black$/i.test(name.trim())) return { material: 'Stock', internal: 'Regular Black', customer: 'Black' };
    const d = lib.detail[name];
    if (d) return { material: d.material, internal: d.material + ' — ' + name, customer: d.customer };
    const m = lib.materials.find(x => x.name.toLowerCase() === name.toLowerCase());
    if (m) return { material: m.name, internal: m.name, customer: m.name };
    return { material: null, internal: name + ' (not in library)', customer: name };
  }

  /* ── State ───────────────────────────────────────────────────────── */

  const REVEAL_MIN = 1;   // inches of sailcloth

  function newPanel(from) {
    if (from) return { ...structuredClone(from), width: '', carriers: [], features: [] };
    return {
      core: 'davey', coreLinked: true, coreMaterial: '', revealIn: REVEAL_MIN, revealLinked: true,
      width: '',        // typed panel width; blank = calculated (cover-geometry.js)
      hold: 'liner',    // what's on the panel (CoverGeometry.HOLDS)
      insert: { w: '', h: '', hOff: 0.25, vOff: 0.25, linked: { w: true, h: true, hOff: true, vOff: true } },
      carriers: [],     // [{ id, w, h, count }] corners and tabs only
      material: '',     // wrapped panel
      features: [],     // [{ id, name, material }] wrapped and Lexide panels only
    };
  }

  // Settings shared by every panel of one type (the card on Features)
  const newHold = () => ({
    holdSize: 'Standard', holdWrap: 'Regular Black', boardType: 'Black Lexide', boardWrap: '', instructions: '',   // corners, tabs
    material: '',   // slide pocket
    artwork: '',
  });

  // A binding that holds inserts for the whole cover. Fields a type doesn't use stay as they are.
  function newBinding(type) {
    const off = G.bindingType(type).offsets;
    return {
      id: newId(), type, artwork: '',
      w: '', h: '', hOff: off.h, vOff: off.v, folded: false, fold: 'Horizontal', estCount: 1,
      cordColor: '', closureType: '', closureColor: '', cordLength: '', eyeletColor: '', eyeletCount: 2,
      mechanism: false, mechanismMaterial: '', postCount: '', postColor: '', postSize: '',
      binderCount: 1, ringSize: '', ringColor: '',
      clipCount: 1, clipColor: '',
      bandCount: 2, bandWidth: '', bandColor: '',   // usually 2 per cover
      hwCatalog: '', hwItem: '', hwCount: 1, description: '', customNote: '',
    };
  }

  function newOption() {
    return {
      id: newId(), name: '', gatefold: false,
      panels: [newPanel(), newPanel()],
      height: '',   // typed height; blank = calculated
      revealEdges: [],
      // General materials (Construction tab)
      exterior: [{ id: newId(), fn: 'Full Wrap', name: '' }],
      liner: '',   // printed as Liner or Center (CoverComponents.linerLabel)
      covers: { 'cover-ext': { artwork: '' }, 'cover-int': { artwork: '' } },
      // Features
      holds: Object.fromEntries(G.HOLDS.map(h => [h.key, newHold()])),
      bindings: [], decoration: [],
      images: [], orientation: 'landscape', layout: 'row',
    };
  }

  const state = {
    job: {
      number: '', description: '', managementGroup: '', property: '',
      stage: 'Proof', nonStandard: false, notes: '', pageStyle: 'cool-light',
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


  // Gatefold: linked insert widths and H offsets keep the flaps at half
  // the center (G.GATEFOLD_WEIGHT); every other linked value is the same
  const weightOf = (option, i, key) => (option.gatefold && (key === 'w' || key === 'hOff') ? G.GATEFOLD_WEIGHT[i] : 1);
  const scaled = (value, by) => (value === '' ? '' : Number((value * by).toFixed(4)));

  // on: flap inserts halve and the center's H offset doubles; off: back again
  function scaleForGatefold(option, on) {
    const by = on ? 2 : 0.5;
    option.panels.forEach((p, i) => {
      const ins = p.insert;
      if (i === 1) { if (ins.linked.hOff) ins.hOff = scaled(ins.hOff, by); return; }
      if (ins.linked.w) ins.w = scaled(ins.w, 1 / by);
      p.carriers.forEach(c => { c.w = scaled(c.w, 1 / by); });
    });
  }

  function setGatefold(option, on) {
    if (option.gatefold === on) return;
    option.gatefold = on;
    scaleForGatefold(option, on);
  }

  function setPanelCount(option, n) {
    if (n !== 3) setGatefold(option, false);
    while (option.panels.length < n) option.panels.push(newPanel(option.panels[option.panels.length - 1]));
    option.panels.length = n;
  }

  // Interior features on panel i (only wrapped and Lexide panels take them)
  const featuresOn = panel => (G.holdType(panel.hold).features ? panel.features : []);
  // For the outputs: repeats are counted, "(2) CC Slots"
  function panelFeatures(option, i) {
    const names = featuresOn(option.panels[i]).map(f => f.name);
    return [...new Set(names)].map(name => {
      const count = names.filter(n => n === name).length;
      return count > 1 ? '(' + count + ') ' + name + 's' : name;
    });
  }

  function addFeature(panel, name) {
    panel.features.push({ id: newId(), name, material: C.FEATURES.find(f => f.name === name).material || '' });
  }

  // Puts something on a panel. A new wrapped panel starts with the other wrapped panels' material.
  function setHold(option, i, hold) {
    const p = option.panels[i];
    if (hold === 'wrapped' && !p.material) p.material = (option.panels.find(x => x.hold === 'wrapped' && x.material) || p).material;
    // Corners and tabs can't be mixed on one cover (for now), so the other
    // panels change with this one and keep the same settings
    if (G.holdType(hold).board) {
      const other = hold === 'corners' ? 'tabs' : 'corners';
      const mixed = G.panelsWith(option, other);
      if (mixed.length && !G.panelsWith(option, hold).length) option.holds[hold] = structuredClone(option.holds[other]);
      mixed.forEach(j => { option.panels[j].hold = hold; });
    }
    p.hold = hold;
  }

  // The type switch on a card: every panel in it changes. Settings come along unless the new type has its own card.
  function switchHold(option, from, to) {
    if (from === to) return;
    if (!G.panelsWith(option, to).length) option.holds[to] = { ...structuredClone(option.holds[from]) };
    G.panelsWith(option, from).forEach(i => setHold(option, i, to));
  }

  const freePanels = option => G.panelsWith(option, 'liner');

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

  // Inserts keep their link flags per field
  function setInsertField(option, i, key, value) {
    const own = option.panels[i].insert;
    own[key] = value;
    if (own.linked[key]) option.panels.forEach((p, j) => {
      if (j !== i && p.insert.linked[key]) p.insert[key] = scaled(value, weightOf(option, j, key) / weightOf(option, i, key));
    });
  }

  function toggleInsertLink(option, i, key) {
    const own = option.panels[i].insert;
    own.linked[key] = !own.linked[key];
    if (!own.linked[key]) return;
    const j = option.panels.findIndex((p, k) => k !== i && p.insert.linked[key]);
    if (j >= 0) own[key] = scaled(option.panels[j].insert[key], weightOf(option, i, key) / weightOf(option, j, key));
  }

  /* ── Artwork Views ────────────────────────────────────────────────
     Every feature belongs to one Artwork View (a label on the proof).
     Decoration has to pick; everything else gets one automatically and
     can be moved. An owner key names the feature: 'cover-ext',
     'cover-int', 'hold:corners', 'binding:id', 'decor:id'. */

  function ownerOf(option, key) {
    const [kind, id] = key.split(':');
    if (kind === 'hold') return option.holds[id];
    if (kind === 'binding') return bindingById(option, id);
    if (kind === 'decor') return option.decoration.find(d => d.id === id);
    return option.covers[key];
  }

  // Labels on the proof, plus Exterior / Interior when the proof has no label by that name
  function labelChoices(option) {
    const art = artworkChoices(option);
    const extra = ['Exterior', 'Interior'].filter(n => !art.some(a => a.name.toLowerCase() === n.toLowerCase()));
    return [...art, ...extra.map(n => ({ name: n, value: 'name:' + n }))];
  }

  function labelValue(option, key) {
    const choices = labelChoices(option);
    const picked = ownerOf(option, key).artwork;
    if (choices.some(c => c.value === picked)) return picked;
    if (key.startsWith('decor:')) return '';
    // The proof's own label first (Exterior, else Cover, else Front), then the plain name
    const names = key === 'cover-ext' ? ['exterior', 'cover', 'front'] : ['interior', 'inside'];
    const art = artworkChoices(option);
    const match = names.map(n => art.find(c => c.name.toLowerCase() === n)).find(Boolean);
    return match ? match.value : choices.find(c => c.name.toLowerCase() === names[0]).value;
  }

  const labelName = (option, key) => (labelChoices(option).find(c => c.value === labelValue(option, key)) || {}).name || '';
  const ownerKeyOf = el => el.closest('[data-owner]').dataset.owner;

  function fillLabelSelect(select, option, key) {
    fillSelect(select, [...(key.startsWith('decor:') ? [{ name: 'Pick an Artwork View', value: '' }] : []), ...labelChoices(option)], labelValue(option, key));
  }

  /* ── Components + checks ─────────────────────────────────────────── */

  const componentsOf = option => C.list(option, decorTitle);

  function ownerWarnings(option, key) {
    const out = [];
    const [kind, id] = key.split(':');
    if (kind === 'hold') {
      const t = G.holdType(id);
      const h = option.holds[id];
      if (t.insert && !G.panelsWith(option, id).every(i => G.sized(option.panels[i].insert))) out.push('Give every panel an insert size.');
      if (t.board && h.boardType === 'Wrapped Board' && !h.boardWrap) out.push('Wrapped Board needs a board wrap.');
    }
    if (kind === 'binding') {
      const b = bindingById(option, id);
      if (!G.sized(b)) out.push('Give it an insert size.');
      out.push(...C.hardwareWarnings(b));
      if (b.type === 'screwpost' && b.mechanism && !b.mechanismMaterial) out.push('Pick a material for the screwpost mechanism.');
    }
    if (kind === 'decor') {
      const d = ownerOf(option, key);
      if (!materialChoices(option, d).some(m => m.value === d.material)) out.push('Pick the material it applies to.');
      if (!labelValue(option, key)) out.push('Pick an Artwork View.');
    }
    componentsOf(option).filter(c => c.owner === key && !c.stock && c.value && !resolveMaterial(c.value).material)
      .forEach(c => out.push(c.value + ' isn’t in the material library.'));
    return [...new Set(out)];   // the same material twice warns once
  }

  // Everything still to check on an option, for the rail
  function optionChecks(option) {
    const owners = [
      ['cover-ext', 'Exterior'], ['cover-int', 'Interior'],
      ...G.HOLDS.filter(t => t.key !== 'liner' && G.panelsWith(option, t.key).length).map(t => ['hold:' + t.key, t.label]),
      ...option.bindings.map(b => ['binding:' + b.id, G.bindingType(b.type).label]),
      ...option.decoration.map(d => ['decor:' + d.id, decorTitle(option, d)]),
    ];
    return [...G.compute(option).warnings, ...owners.flatMap(([key, name]) => ownerWarnings(option, key).map(t => name + ': ' + t))];
  }

  /* ── Field binding ─────────────────────────────────────────────────
     One value can have a field in several places (the drawing, Features,
     Construction, Components). fieldRef says which value a field stands
     for, so all of them read and write the same one. */

  const FIELDS = '[data-insert-input], [data-carrier-input], [data-panel-input], [data-option-input], [data-exterior-input], [data-core-input], [data-hold-input], [data-hold-switch], [data-binding-input], [data-decor-input], [data-feature-input], [data-component-input], [data-art-input]';

  function fieldRef(el) {
    const option = current();
    const d = el.dataset;
    const near = attr => { const n = el.closest('[' + attr + ']'); return n ? n.getAttribute(attr) : null; };
    const on = (obj, key) => (obj ? { get: () => obj[key], set: v => { obj[key] = v; } } : null);
    const panel = Number(near('data-panel-index'));

    if (d.insertInput) return { get: () => option.panels[panel].insert[d.insertInput], set: v => setInsertField(option, panel, d.insertInput, v) };
    if (d.carrierInput) return on(option.panels[panel].carriers.find(c => c.id === near('data-carrier-id')), d.carrierInput);
    if (d.panelInput === 'hold') return { get: () => option.panels[panel].hold, set: v => setHold(option, panel, v) };
    if (d.panelInput) return on(option.panels[panel], d.panelInput);
    if (d.optionInput) return on(option, d.optionInput);
    if (d.exteriorInput) return on(option.exterior.find(m => m.id === near('data-exterior-id')), d.exteriorInput);
    if (d.coreInput) return { get: () => option.panels[indexOf(el)][d.coreInput], set: v => {
      const own = option.panels[indexOf(el)];
      // A woodshop component is usually one side only, so picking it leaves the link
      if (d.coreInput === 'core' && v === 'woodshop') { own.core = v; own.coreLinked = false; }
      else setLinked(option.panels, indexOf(el), d.coreInput, 'coreLinked', v);
    } };
    if (d.holdInput) return on(option.holds[near('data-hold')], d.holdInput);
    if ('holdSwitch' in d) return { get: () => near('data-hold'), set: v => switchHold(option, near('data-hold'), v) };
    if (d.bindingInput) {
      const b = bindingById(option, near('data-id'));
      return b && { get: () => b[d.bindingInput], set: v => { b[d.bindingInput] = v; if (el.tagName === 'SELECT') C.settlePicks(b); } };
    }
    if (d.decorInput) return on(option.decoration.find(x => x.id === near('data-id')), d.decorInput);
    if (d.featureInput) return on(option.panels[panel].features.find(f => f.id === near('data-feature-id')), d.featureInput);
    if ('componentInput' in d) return on(componentsOf(option).find(c => c.key === near('data-component')), 'value') && {
      get: () => (componentsOf(option).find(c => c.key === near('data-component')) || {}).value,
      set: v => componentsOf(option).find(c => c.key === near('data-component')).set(v),
    };
    if ('artInput' in d) { const key = ownerKeyOf(el); return { get: () => labelValue(option, key), set: v => { ownerOf(option, key).artwork = v; } }; }
    return null;
  }

  // Puts every field's current value in it, except the one being typed in
  function syncFields() {
    $$(FIELDS, $('[data-flyout]')).forEach(el => {
      if (el === document.activeElement) return;
      const ref = fieldRef(el);
      if (!ref) return;
      const v = ref.get();
      if (el.type === 'checkbox') el.checked = !!v;
      else el.value = v == null ? '' : v;
      // The combobox shows its whole list while the field holds a set value
      if (el.matches('.combobox__input')) el.closest('.combobox').dataset.value = el.value;
    });
  }

  /* ── Editor render (structure) ───────────────────────────────────── */

  function renderEditor() {
    const option = current();

    // Job
    const job = $('[data-job-form]');
    Proto.fillInputs(job, state);
    Proto.fillInputs($('[data-proof-settings]'), state);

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
    renderPanelEditors(option);
    renderHolds(option);
    renderBindings(option);
    renderDecoration(option);
    renderComponents(option);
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

  // Construction tab: general materials, core materials, sailcloth reveal
  function renderCore(option) {
    const labels = labelsOf(option);
    listInto($('[data-list="exterior"]'), option.exterior, (row, m) => { row.dataset.exteriorId = m.id; });
    listInto($('[data-list="coreRows"]'), option.panels.map((p, i) => ({ label: labels[i], i })), (row, item) => {
      row.dataset.index = item.i;
      Proto.show($('[data-core-input="coreMaterial"]', row).closest('.combobox'), option.panels[item.i].core === 'woodshop');
      linkButton($('[data-action="toggle-core-link"]', row), option.panels[item.i].coreLinked);
    });
    listInto($('[data-list="revealRows"]'), option.panels.map((p, i) => ({ label: labels[i], i })).filter(x => option.panels[x.i].core === 'woodshop'), (row, item) => {
      row.dataset.index = item.i;
      $('[data-reveal-input]', row).value = option.panels[item.i].revealIn;
      linkButton($('[data-action="toggle-reveal-link"]', row), option.panels[item.i].revealLinked);
    });
    $$('[data-reveal-edge]').forEach(el => { el.checked = option.revealEdges.includes(el.value); });
  }

  function renderCarriers(root, panel) {
    listInto($('[data-list="carriers"]', root), G.holdType(panel.hold).board ? panel.carriers : [], (row, c) => { row.dataset.carrierId = c.id; });
  }

  // shared/icons: the board, and its carriers (first panel, other panels)
  const INSERT_ICONS = {
    corners: { board: 'Icons 7.svg', carrier: ['Icons 4.svg', 'Icons 5.svg'] },
    tabs: { board: 'Icons 8.svg', carrier: ['Icons 3.svg', 'Icons 6.svg'] },
  };

  // Interior features on one panel; the same one can be added again (two CC slots)
  function renderFeatures(root, panel) {
    listInto($('[data-list="features"]', root), featuresOn(panel).map(f => ({ id: f.id, name: f.name, label: C.featureLabel(panel, f) })), (row, f) => {
      row.dataset.featureId = f.id;
      const input = $('[data-feature-input]', row);
      if (input) { input.setAttribute('aria-label', f.label + ' material'); input.closest('.combobox').dataset.source = C.featureSource(f.name); Proto.show(input.closest('.combobox'), C.featureHasMaterial(f.name)); }
    });
    const select = $('[data-add-feature]', root);
    if (select) fillSelect(select, [{ name: '+ Add feature', value: '' }, ...C.FEATURES.map(f => f.name)], '');
  }

  // On the drawing: what's on each panel
  function renderPanelEditors(option) {
    const labels = labelsOf(option);
    listInto($('[data-list="panelEditors"]'), option.panels, (box, p, i) => {
      box.dataset.panelIndex = i;
      $('[data-panel-input="hold"]', box).setAttribute('aria-label', labels[i] + ': what’s on it');
      showFor(box, 'data-hold-for', p.hold);
      renderCarriers(box, p);
      renderFeatures(box, p);
      // Carriers face the spine: the first panel of a set opens the other way
      const icons = INSERT_ICONS[p.hold];
      $$('[data-insert-icon]', box).forEach(img => {
        const name = icons && (img.dataset.insertIcon === 'board' ? icons.board : icons.carrier[i === 0 && option.panels.length > 1 ? 0 : 1]);
        img.hidden = !name;
        if (name) img.src = new URL('../../../shared/icons/' + name, BASE).href;
      });
    });
  }

  // One card per type in use: insert types under Binding, the rest under Interior features
  function renderHolds(option) {
    const labels = labelsOf(option);
    const free = freePanels(option).length;
    $$('[data-action="add-hold"]').forEach(btn => { 
      const hold = btn.dataset.hold;
      const mixes = G.holdType(hold).board && G.panelsWith(option, hold === 'corners' ? 'tabs' : 'corners').length;
      btn.disabled = !free || !!mixes || !!G.panelsWith(option, hold).length;
    });
    const tpl = $('#tpl-hold-card');
    [['bindingHolds', t => t.insert], ['interiorHolds', t => !t.insert && t.key !== 'liner']].forEach(([list, wanted]) => {
      const container = $('[data-list="' + list + '"]');
      container._template = tpl;
      listInto(container, G.HOLDS.filter(t => wanted(t) && G.panelsWith(option, t.key).length), (card, t) => {
        card.dataset.hold = t.key;
        card.dataset.owner = 'hold:' + t.key;
        const pocket = t.key === 'slidePocket';
        setFields(card, {
          title: t.label, holdSizeLabel: t.one + ' size', holdWrapLabel: t.one + ' wrap',
          widthLabel: pocket ? 'Folded width' : 'Insert width', heightLabel: pocket ? 'Folded height' : 'Insert height',
        });
        const panels = G.panelsWith(option, t.key).map(i => ({ i, label: labels[i] }));
        listInto($('[data-list="holdRows"]', card), t.insert ? panels : [], (group, { i }) => {
          group.dataset.panelIndex = i;
          $$('[data-action="toggle-insert-link"]', group).forEach(btn => linkButton(btn, option.panels[i].insert.linked[btn.dataset.fieldKey]));
          renderCarriers(group, option.panels[i]);
        });
        listInto($('[data-list="coveringRows"]', card), t.insert ? [] : panels, (row, { i }) => {
          row.dataset.panelIndex = i;
          renderFeatures(row, option.panels[i]);
        });
        listInto($('[data-list="freePanels"]', card), freePanels(option).map(i => ({ name: '+ ' + labels[i], i })), (btn, { i }) => { btn.dataset.panelIndex = i; });
        $('[data-hold-input="boardWrap"]', card).disabled = option.holds[t.key].boardType !== 'Wrapped Board';
        fillLabelSelect($('[data-art-input]', card), option, card.dataset.owner);
        showFor(card, 'data-hold-for', t.key);
      });
    });
  }

  function renderBindings(option) {
    $$('[data-action="add-binding"]').forEach(btn => { btn.disabled = option.bindings.some(b => b.type === btn.dataset.type); });
    listInto($('[data-list="bindings"]'), option.bindings, (card, b) => {
      card.dataset.id = b.id;
      card.dataset.owner = 'binding:' + b.id;
      const folded = G.isFolded(b);
      setFields(card, { title: G.bindingType(b.type).label, widthLabel: folded ? 'Folded insert width' : 'Insert width', heightLabel: folded ? 'Folded insert height' : 'Insert height' });
      showFor(card, 'data-binding-for', b.type);
      $$('[data-show-folded]', card).forEach(el => Proto.show(el, folded));
      $$('[data-show-mechanism]', card).forEach(el => Proto.show(el, b.type === 'screwpost' && b.mechanism));
      $$('[data-show-custom]', card).forEach(el => Proto.show(el, C.isCustom(b)));
      const parts = C.partsOf(b);
      Proto.show($('[data-show-eyelets]', card), parts.some(p => p.key === 'eyelets'));
      $$('[data-eyelet-count]', card).forEach(btn => segActive(btn, Number(btn.dataset.eyeletCount) === b.eyeletCount));
      const custom = $('[data-eyelet-custom]', card);
      const isCustomCount = b.eyeletCount !== 2 && b.eyeletCount !== 4;
      custom.value = isCustomCount ? b.eyeletCount : '';
      custom.classList.toggle('active', isCustomCount);
      fillSelect($('[data-hw-catalog]', card), [{ name: 'None', value: '' }, ...C.OTHER_CATALOGS], b.hwCatalog);
      // Each pick only lists what exists with the picks before it
      $$('[data-part]', card).forEach(select => {
        const part = parts.find(p => p.key === select.dataset.part);
        fillSelect(select, [{ name: 'Pick one', value: '' }, ...(part ? C.pickOptions(part, b, select.dataset.bindingInput) : [])], b[select.dataset.bindingInput]);
      });
      fillLabelSelect($('[data-art-input]', card), option, card.dataset.owner);
    });
  }

  // Components, grouped by Artwork View, then by feature
  function componentGroups(option) {
    const order = [...new Set(labelChoices(option).map(c => c.name)), 'No Artwork View'];
    const groups = new Map(order.map(name => [name, new Map()]));
    componentsOf(option).forEach(c => {
      const features = groups.get(labelName(option, c.owner) || 'No Artwork View');
      if (!features.has(c.owner)) features.set(c.owner, { owner: c.owner, feature: c.feature, rows: [] });
      features.get(c.owner).rows.push(c);
    });
    return [...groups].filter(([, features]) => features.size).map(([label, features]) => ({ label, features: [...features.values()] }));
  }

  function renderComponents(option) {
    listInto($('[data-list="componentGroups"]'), componentGroups(option), (group, g) => {
      listInto($('[data-list="componentFeatures"]', group), g.features, (body, f) => {
        const head = $('[data-owner]', body);
        head.dataset.owner = f.owner;
        listInto(body, f.rows.map(c => ({ ...c, where: c.where && '(' + c.where + ')' })), (row, c) => {
          row.dataset.component = c.key;
          showFor(row, 'data-component-kind', c.kind);
          $('.combobox', row).dataset.source = c.source || 'materials';
          if (c.options) fillSelect($('select', row), [...(c.kind === 'hardware' ? [{ name: 'Pick one', value: '' }] : []), ...c.options], c.value);
        });
        // After the rows: filling a list clears every generated element in it
        fillLabelSelect($('[data-art-input]', head), option, f.owner);
      });
    });
  }

  function fillDecorChoices(card, option, d) {
    fillLabelSelect($('[data-art-input]', card), option, 'decor:' + d.id);
    fillSelect($('[data-decor-input="material"]', card), [{ name: 'Pick a material', value: '' }, ...materialChoices(option, d)], d.material);
  }

  function renderDecoration(option) {
    listInto($('[data-list="decoration"]'), option.decoration, (card, d) => {
      card.dataset.id = d.id;
      card.dataset.owner = 'decor:' + d.id;
      setFields(card, { title: decorTitle(option, d), infoLabel: d.type === 'colorprint' ? 'Information' : 'Description' });
      fillDecorChoices(card, option, d);
      $$('[data-seg-decor]', card).forEach(btn => segActive(btn, d[btn.dataset.segDecor] === btn.dataset.value));
      $$('[data-decor-for]', card).forEach(el => Proto.show(el, el.dataset.decorFor.split(' ').includes(d.type)));
      // A follow-up field shows once its choice is made ("die=Existing", or just "backing")
      $$('[data-decor-when]', card).forEach(el => {
        const [key, value] = el.dataset.decorWhen.split('=');
        Proto.show(el, value ? d[key] === value : !!d[key]);
      });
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
    const flags = {
      isGatefold: option.gatefold, noBindings: !option.bindings.length && !option.panels.some(G.holdsInsert),
      noDecoration: !option.decoration.length,
      noFeaturePanels: !option.panels.some(p => G.holdType(p.hold).features),
      hasWoodshop: option.panels.some(p => p.core === 'woodshop'),
      noWoodshop: !option.panels.some(p => p.core === 'woodshop'),
    };
    $$('[data-show]').forEach(el => Proto.show(el, flags[el.dataset.show]));
    setFields($('.mcs-preview__bar'), { saveLabel: SAVE_SETS[state.job.stage].label });
    setFields($('[data-mcs-tab-panel="construction"]'), { libraryStatus: lib.status, linerLabel: C.linerLabel(option) });

    renderRail();

    // Construction panel
    renderSizeEditor(option, geo);
    listInto($('[data-list="warnings"]'), geo.warnings.map(text => ({ text })));

    renderCards(option, geo);
    syncFields();

    // Page color (on the preview)
    $('[data-page-style-current]').dataset.pageStyle = state.job.pageStyle;
    $$('[data-page-style-input]').forEach(radio => { radio.checked = radio.value === state.job.pageStyle; });

    renderPreview();
    notifyHost();
  }

  // Features cards: warnings, offsets, flat size, insert count
  function renderCards(option, geo) {
    $$('[data-mcs-tab-panel="features"] [data-owner]').forEach(card => {
      const key = card.dataset.owner;
      const warnings = $('[data-list="ownerWarnings"]', card);
      if (warnings) listInto(warnings, ownerWarnings(option, key).map(text => ({ text })));
      if ($('[data-action="toggle-offsets"]', card)) renderOffsets(card, key, option, geo);
      if (!key.startsWith('binding:')) return;
      const b = ownerOf(option, key);
      const flat = G.flatSize(b);
      $('[data-fold-flat]', card).textContent = G.sized(b) ? G.formatSize(flat.w, flat.h) + ' flat' : 'Flat size';
      $('[data-fold]', card).dataset.fold = b.fold;
      $('[data-est-count]', card).textContent = estText(b);
    });
    // Names in the decoration pickers follow what's typed elsewhere
    $$('[data-decor-card]').forEach(card => {
      if (!card.contains(document.activeElement)) fillDecorChoices(card, option, ownerOf(option, card.dataset.owner));
    });
  }

  const estText = b => (b.estCount > 30 ? '30+' : String(b.estCount));

  // Offsets show when something isn't standard, or when asked for
  const openOffsets = new Set();   // owner keys
  function renderOffsets(card, key, option, geo) {
    const [kind, id] = key.split(':');
    const own = ownerOf(option, key);
    const panels = kind === 'hold' ? G.panelsWith(option, id).map(i => geo.panels[i]) : geo.panels.filter(p => p.binding === own);
    const standard = kind === 'hold' ? null : G.bindingType(own.type).offsets;
    const isOff = panels.some(G.offsetIsOff) || (standard && (num(own.hOff) !== standard.h || num(own.vOff) !== standard.v));
    const editing = document.activeElement && card.contains(document.activeElement) && document.activeElement.closest('[data-offset]');
    const show = isOff || openOffsets.has(key) || !!editing;
    card.classList.toggle('has-offsets', show);
    $$('[data-offset]', card).forEach(el => Proto.show(el, show));
    const btn = $('[data-action="toggle-offsets"]', card);
    btn.textContent = openOffsets.has(key) ? 'Hide offsets' : 'Show offsets';
    Proto.show(btn, !isOff);
    const differs = (a, b) => Math.abs(a - b) > 1e-6;
    listInto($('[data-list="offsetNotes"]', card), panels
      .filter(p => p.hasInsert && (differs(p.offsets.h, p.setOffsets.h) || differs(p.offsets.v, p.setOffsets.v)))
      .map(p => ({ text: p.label + ': this panel size leaves offsets of ' + G.formatOffset(p.offsets.h) + ' × ' + G.formatOffset(p.offsets.v) + '.' })));
  }

  /* ── SizeEditor: the drawing with editable widths and height ─────── */

  const inchValue = n => (n ? String(Number(n.toFixed(4))) : '');

  function renderSizeEditor(option, geo) {
    const canvas = $('[data-size-drawing]');
    if (!canvas.parentElement.clientWidth) return;   // tab hidden; drawn when it shows
    const { drawing, panelWidths, gapWidth, boardHeight } = buildEditorDrawing(option, geo, canvas.parentElement.clientWidth);
    canvas.replaceChildren(drawing);

    // Panel editors sit on their panels
    const editors = $('[data-list="panelEditors"]');
    editors.style.setProperty('--gap-w', gapWidth + 'px');         // dynamic values
    editors.style.setProperty('--board-h', boardHeight + 'px');
    $$('.mcs-panel-editor', editors).forEach((box, i) => {
      const gp = geo.panels[i];
      if (!gp) return;
      box.style.setProperty('--panel-w', panelWidths[i] + 'px');
      const compact = panelWidths[i] < PANEL_EDITOR_MIN;
      box.classList.toggle('is-compact', compact);
      // The insert fields already say the size
      $('[data-panel-size]', box).textContent = gp.hasInsert && !gp.binding && !compact ? '' : panelSummary(option, gp, i, compact);
    });

    const row = $('[data-list="panelWidths"]');
    row.style.setProperty('--gap-w', gapWidth + 'px');   // dynamic value
    // Rebuild the fields only when the panel count changes, so focus survives
    if ($$('[data-size-field]', row).length !== geo.panels.length) {
      listInto(row, geo.panels, (field, gp, i) => {
        field.dataset.index = i;
        $('input', field).id = 'mcs-size-width-' + i;
        $('label', field).htmlFor = 'mcs-size-width-' + i;
      });
    }
    $$('[data-size-field]', row).forEach((field, i) => {
      const gp = geo.panels[i];
      field.style.setProperty('--panel-w', panelWidths[i] + 'px');   // dynamic value
      setFields(field, { label: gp.label });
      $('input', field).setAttribute('aria-label', gp.label + ' width');
      fillSizeField(field, { value: gp.boardW, calc: gp.calcW, typed: !!gp.typedW, invalid: gp.tooNarrow });
    });
    fillSizeField($('[data-size-field="height"]'), { value: geo.boardH, calc: geo.calcH, typed: geo.typedH, invalid: geo.tooShort });
  }

  // The text line on a panel: its size when there's no room for fields, the
  // cover's binding when that holds its insert, or its material (set below
  // the drawing or on Features)
  function panelSummary(option, gp, i, compact) {
    if (gp.binding) return G.bindingType(gp.binding.type).label + ' ' + G.formatSize(gp.insertW, gp.insertH);
    if (gp.hasInsert) return G.formatSize(gp.insertW, gp.insertH) + (gp.carriers.length ? ' + carriers' : '');
    const count = featuresOn(option.panels[i]).length;
    const extra = count && compact ? count + (count === 1 ? ' feature' : ' features') : '';
    if (gp.hold === 'wrapped' || gp.hold === 'lexide') return [gp.hold === 'wrapped' ? option.panels[i].material : '', extra].filter(Boolean).join(' + ');
    if (gp.hold === 'liner') return option.liner;
    return '';
  }

  function fillSizeField(field, { value, calc, typed, invalid }) {
    const input = $('input', field);
    if (input !== document.activeElement) input.value = inchValue(value);
    input.classList.toggle('is-invalid', invalid);
    input.setAttribute('aria-invalid', String(invalid));
    const reset = $('[data-action="reset-size"]', field);
    reset.textContent = calc ? 'Reset to ' + fmt(calc) : 'Clear';
    reset.classList.toggle('is-off', !typed);   // keeps its space, so nothing jumps
  }

  // A size field's value: panel width or option height. Blank = calculated.
  function setSize(option, field, value) {
    if (field.dataset.sizeField === 'height') option.height = value;
    else option.panels[Number(field.dataset.index)].width = value;
  }

  // One panel's inserts: "(1) 8 1/2" × 11" + (2) 8 1/2" × 11" carriers"
  function insertText(gp, format, sep) {
    const one = (count, w, h) => (count ? '(' + count + ') ' : '') + format(w, h);
    const parts = [one(gp.binding || gp.hold === 'slidePocket' ? '' : 1, gp.insertW, gp.insertH) + (gp.hold === 'slidePocket' ? ' folded' : '')];
    gp.carriers.forEach(c => parts.push(one(num(c.count), num(c.w), num(c.h)) + ' carrier' + (num(c.count) === 1 ? '' : 's')));
    return parts.join(sep || ' + ');
  }

  // A cover binding's inserts: "(25) 8 1/2" × 11" folded"
  function bindingInsertText(b, format) {
    if (!G.sized(b)) return '';
    const counted = ['screwpost', 'rings'].includes(b.type) && b.estCount > 1;
    return (counted ? '(' + estText(b) + ') ' : '') + format(num(b.w), num(b.h)) + (G.isFolded(b) ? ' folded' : '');
  }

  /* ── Decoration (as in the MCS) ──────────────────────────────────
     Types and their fields follow the MCS; each one sits on an
     Artwork View (an image on the proof). */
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

  // Every Artwork View: each image's label and its extra labels ("id" or "id:key")
  function artworkChoices(option) {
    const list = [];
    option.images.forEach(img => {
      if (!img.id) img.id = newId();
      list.push({ name: img.label || img.name, value: img.id });
      extrasOf(img).forEach(x => list.push({ name: x.label, value: img.id + ':' + x.key }));
    });
    return list;
  }

  const artworkName = (option, d) => labelName(option, 'decor:' + d.id);

  // Extra labels on one image (as in Bindery Proofing): { key, label, x 0–1 across it }
  const extrasOf = image => image.extras || (image.extras = []);
  function newExtraLabel(image) {
    const used = [image.label, ...extrasOf(image).map(x => x.label)].map(l => (l || '').toLowerCase());
    return ['Interior', ...lib.labels].find(l => !used.includes(l.toLowerCase())) || 'Label ' + (extrasOf(image).length + 2);
  }

  // One line of the type's details, for the construction sheet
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

  // What a decoration can go on: every material the option has, including a
  // laser-cut underlay or window backing from another decoration (skip: this
  // decoration's own). Foil isn't something to decorate.
  function materialChoices(option, skip) {
    return componentsOf(option)
      .filter(c => !(skip && c.owner === 'decor:' + skip.id) && !c.key.endsWith(':foilColor') && c.kind !== 'hardware' && c.value && !/^elastic$/i.test(c.value) && !(c.kind === 'select' && c.stock && c.key.startsWith('core:')))
      .map(c => ({ name: c.fn + (c.where ? ' (' + c.where + ')' : c.owner.startsWith('decor:') && / \d+$/.test(c.feature) ? ' ' + c.feature.match(/\d+$/)[0] : '') + ': ' + resolveMaterial(c.value).customer, value: c.key, side: c.side }));
  }

  // Collapsed with the sidebar: one shared setting (side-nav.js)
  function applyRailCollapsed() {
    const collapsed = !!window.SideNav && SideNav.isCollapsed();
    $('[data-workspace]').classList.toggle('is-rail-collapsed', collapsed);
    const btn = $('[data-action="toggle-rail"]');
    btn.title = collapsed ? 'Expand sidebar and options' : 'Collapse sidebar and options';
    btn.setAttribute('aria-label', btn.title);
    btn.setAttribute('aria-expanded', String(!collapsed));
  }

  function renderRail() {
    const container = $('[data-list="options"]');
    listInto(container, state.options, (item, option, i) => {
      item.dataset.index = i;
      item.classList.toggle('active', i === state.selected);
      $('[data-action="select-option"]', item).title = 'Option ' + (i + 1);
      setFields(item, {
        number: i + 1,
        title: 'Option ' + (i + 1) + (option.name ? ' · ' + option.name : ''),
        summary: option.gatefold ? '3 panel gatefold' : option.panels.length + (option.panels.length === 1 ? ' panel' : ' panels'),
      });
      const checks = optionChecks(option);
      const pill = $('[data-option-checks]', item);
      pill.textContent = checks.length ? checks.length + ' to check' : '';
      pill.title = checks.join('\n');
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
      previewNote: missing.length ? 'No ' + missing.map(o => OUTPUT_LABELS[o]).join(' or ') + ' yet' : '',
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
      if (type === 'sheet') fitSheetDrawing(page);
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

  // The construction sheet's drawing: 72 units per inch, panel sizes labelled.
  // No overall width: creative doesn't set the spine, so it may not be right.
  function buildDrawing(option) {
    const root = cloneTemplate('tpl-drawing');
    const geo = G.compute(option);
    const M = { top: 24, right: 24, bottom: 56, left: 64 };
    const W = Math.max(geo.flatW, 10) * DRAW_PX_PER_IN;
    const H = Math.max(geo.flatH, 6) * DRAW_PX_PER_IN;
    root.setAttribute('viewBox', '0 0 ' + (W + M.left + M.right) + ' ' + (H + M.top + M.bottom));
    $('[data-origin]', root).setAttribute('transform', 'translate(' + M.left + ' ' + M.top + ')');
    if (!geo.flatW || !geo.flatH) {
      $('[data-layer="labels"]', root).append(svg('text', 'cover-drawing__label', { x: 0, y: 20 }, 'No panel sizes yet.'));
      return root;
    }
    const boardH = geo.boardH * DRAW_PX_PER_IN;
    drawCover(root, option, geo, DRAW_PX_PER_IN);
    const dims = $('[data-layer="dimensions"]', root);
    geo.panels.forEach(gp => dimension(dims, 'h', gp.x * DRAW_PX_PER_IN, boardH + 18, gp.boardW * DRAW_PX_PER_IN, fmt(gp.boardW)));
    dimension(dims, 'v', -28, 0, boardH, fmt(geo.flatH));
    return root;
  }

  // The size editor's drawing: drawn at screen size so its text stays
  // readable. The width and height labels are the fields around it.
  // A panel with no size yet draws as a dashed 8.5 × 11 stand-in.
  const PANEL_EDITOR_MIN = 196;     // narrower panels show text instead of fields
  const EDITOR_MAX_HEIGHT = 300;   // .mcs-size-editor's min-height goes with this
  const EDITOR_MIN_PANEL = 104;   // room for a field under each panel; wider covers scroll
  function buildEditorDrawing(option, geo, width) {
    const root = cloneTemplate('tpl-drawing');
    const M = { top: 2, right: 2, bottom: 18, left: 20 };
    const n = geo.panels.length;
    const boardH = geo.boardH || 11;
    let x = 0;
    const panels = geo.panels.map(gp => {
      const p = { ...gp, boardW: gp.boardW || 8.5, x, unsized: !gp.boardW || !geo.boardH };
      x += p.boardW + geo.gap;
      return p;
    });
    const flatW = x - geo.gap;
    const room = Math.max(width, n * EDITOR_MIN_PANEL) - M.left - M.right;
    const perIn = Math.min(room / flatW, EDITOR_MAX_HEIGHT / boardH);
    const W = flatW * perIn, H = boardH * perIn;
    root.setAttribute('width', W + M.left + M.right);
    root.setAttribute('height', H + M.top + M.bottom);
    $('[data-origin]', root).setAttribute('transform', 'translate(' + M.left + ' ' + M.top + ')');
    drawCover(root, option, { ...geo, panels, boardH }, perIn, { text: false });
    const dims = $('[data-layer="dimensions"]', root);
    panels.forEach(p => dimension(dims, 'h', p.x * perIn, H + 10, p.boardW * perIn, ''));
    dimension(dims, 'v', -10, 0, H, '');
    return { drawing: root, panelWidths: panels.map(p => p.boardW * perIn), gapWidth: geo.gap * perIn, boardHeight: H };
  }

  // Boards, reveal, spine and what's inside each panel, at perIn units per inch
  function drawCover(root, option, geo, perIn, { text = true } = {}) {
    const P = v => v * perIn;
    const L = k => $('[data-layer="' + k + '"]', root);
    const boardH = P(geo.boardH);

    geo.panels.forEach((gp, i) => {
      const p = option.panels[i];
      const x = P(gp.x);
      const w = P(gp.boardW);
      L('boards').append(svg('rect', 'cover-drawing__board' + (gp.unsized ? ' cover-drawing__board--unsized' : ''), { x, y: 0, width: w, height: boardH }));
      if (text) L('labels').append(svg('text', 'cover-drawing__label', { x: x + w / 2, y: 16, 'text-anchor': 'middle' }, gp.label.toUpperCase()));

      // Sailcloth reveal on a woodshop board: a strip along each edge that meets a gap
      if (p.core === 'woodshop' && num(p.revealIn)) {
        const r = P(num(p.revealIn));
        if (i > 0) L('reveal').append(svg('rect', 'cover-drawing__reveal', { x, y: 0, width: r, height: boardH }));
        if (i < geo.panels.length - 1) L('reveal').append(svg('rect', 'cover-drawing__reveal', { x: x + w - r, y: 0, width: r, height: boardH }));
      }

      // What's inside: the insert, or a Lexide / wrapped panel
      const t = G.holdType(gp.hold);
      let pw, ph, name;
      if (gp.hasInsert) { pw = P(gp.insertW); ph = P(gp.insertH); name = (gp.binding ? G.bindingType(gp.binding.type).label : t.label).toUpperCase(); }
      else if (gp.hold === 'wrapped' || gp.hold === 'lexide') { pw = w - P(0.5); ph = boardH - P(0.5); name = t.label.toUpperCase(); }
      if (name) {
        const px = x + (w - pw) / 2, py = (boardH - ph) / 2;
        L('parts').append(svg('rect', 'cover-drawing__part' + (gp.hasInsert && !(t.board && !gp.binding) ? ' cover-drawing__part--insert' : '') + (pw > w + 0.01 || ph > boardH + 0.01 ? ' cover-drawing__part--over' : ''), { x: px, y: py, width: pw, height: ph }));
        if (text && pw >= 110) L('labels').append(svg('text', 'cover-drawing__label cover-drawing__label--part', { x: px + pw / 2, y: py + ph / 2, 'text-anchor': 'middle' }, name));
        if (text && gp.hasInsert && pw >= 76) L('labels').append(svg('text', 'cover-drawing__label cover-drawing__label--part', { x: px + pw / 2, y: py + ph / 2 + 14, 'text-anchor': 'middle' }, G.formatSize(gp.insertW, gp.insertH)));
        if (gp.hasInsert && t.board) drawTreatment(L('treatment'), gp.hold, px, py, pw, ph, perIn);
      }

      if (i < geo.panels.length - 1 && geo.gap) {
        L('spine').append(svg('rect', 'cover-drawing__spine', { x: x + w, y: 0, width: P(geo.gap), height: boardH }));
      }
    });
  }

  function drawTreatment(layer, heldBy, x, y, w, h, perIn) {
    const s = (heldBy === 'corners' ? 1.25 : 1) * perIn;   // carried over from the Cover Visualizer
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

  // Gradient pages go from dark to light, so each image's label and "Shown at"
  // take white or black text by where they land. --proof-ink-flip (CSS) is how
  // far down the page black starts to read better. The header and footer are
  // fixed in the CSS. Run after the images are sized.
  function inkByPosition(page) {
    const flip = parseFloat(getComputedStyle(page).getPropertyValue('--proof-ink-flip'));
    if (!flip) return;
    const pageBox = page.getBoundingClientRect();
    $$('.proof-image__label, .proof-image__scale', page).forEach(el => {
      const box = el.getBoundingClientRect();
      const down = ((box.top + box.bottom) / 2 - pageBox.top) / pageBox.height * 100;
      el.dataset.ink = down < flip ? 'light' : 'dark';
    });
  }

  // Client-facing footer: one box per side, columns by kind (Bindery Proofing's output rules)
  function footerBoxes(option) {
    const geo = G.compute(option);
    const decorText = d => {
      const art = artworkName(option, d);
      return DECOR_TYPES[d.type] + (art ? ' (' + art + ')' : '');
    };
    const mats = materialChoices(option);
    const sideOf = d => (mats.find(m => m.value === d.material) || { side: 'ext' }).side;
    const multi = option.panels.length > 1;
    const verb = holder => (/s$/i.test(holder) ? ' hold ' : ' holds ');

    // Same material in the same spot prints once ("Panel Wrap" on two panels)
    const matItems = side => [...new Set(componentsOf(option).filter(c => c.proof && c.side === side && c.value)
      .map(c => (c.proofFn || c.fn) + ': ' + resolveMaterial(c.value).customer))].map(text => ({ text }));

    const inserts = [];
    geo.panels.forEach(gp => {
      if (!gp.hasInsert || gp.binding) return;
      const t = G.holdType(gp.hold);
      const holder = (t.board && /^regular black$/i.test(option.holds[gp.hold].holdWrap.trim()) ? 'Black ' + t.label.toLowerCase() : capital(t.label.toLowerCase()));
      inserts.push({ text: (multi ? gp.label + ': ' : '') + holder + verb(holder) + insertText(gp, plainSize) });
    });
    const extras = [];
    option.bindings.forEach(b => {
      const [first, ...rest] = C.partsOf(b);
      const name = (b.type === 'other' && b.description) || (first && C.customerText(first, b)) || G.bindingType(b.type).label;
      const count = first && first.count && b.type !== 'other' && num(b[first.count]) > 1 ? '(' + b[first.count] + ') ' : '';
      const what = bindingInsertText(b, plainSize);
      inserts.push({ text: count + name + (what ? (count ? ' hold ' : / ends$/.test(name) ? ' holds ' : verb(name)) + what : '') });
      rest.forEach(p => { const text = C.customerText(p, b); if (text) extras.push({ text: (b[p.count] ? '(' + b[p.count] + ') ' : '') + text }); });
    });
    option.panels.forEach((p, i) => panelFeatures(option, i).forEach(f => extras.push({ text: f + (multi ? ' (' + geo.panels[i].label + ')' : '') })));

    const boxes = [
      { label: 'Exterior', sections: [
        { title: 'Material', items: matItems('ext') },
        { title: 'Decoration', items: option.decoration.filter(d => sideOf(d) === 'ext').map(d => ({ text: decorText(d) })) },
      ] },
      { label: 'Interior', sections: [
        { title: 'Material', items: matItems('int') },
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
    else page.dataset.pageStyle = job.pageStyle;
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
      img.width = Math.round(image.widthIn * 100);     // the ratio only, so the page lays out before the image loads
      img.height = Math.round(image.heightIn * 100);
      fig.style.setProperty('--img-src', 'url("' + image.url + '")');   // dynamic value: masks the shadow and sheen to the art
      img.alt = image.label;
      const label = $(':scope > .proof-image__label', fig);
      const first = $(':scope > .combobox [data-proof-label]', label);
      first.value = image.label;
      first.closest('.combobox').dataset.value = image.label;
      $(':scope > .proof-image__label-text', label).textContent = image.label;
      listInto($('[data-list="extraLabels"]', fig), extrasOf(image), (el, extra) => {
        el.dataset.key = extra.key;
        el.style.setProperty('--label-x', (extra.x * 100).toFixed(2) + '%');   // dynamic value
        $('[data-proof-label]', el).value = extra.label;
        $('.combobox', el).dataset.value = extra.label;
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
    const pct = fitPct(option.images, artBox(page), option.layout);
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
    inkByPosition(page);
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

  // Long component lists: shrink the drawing (3in down to 1.5in) to stay on one page
  function fitSheetDrawing(page) {
    const over = page.offsetHeight / PX_PER_IN - 11;
    if (over > 0) page.style.setProperty('--drawing-h', Math.max(1.5, 3 - over - 0.02) + 'in');   // dynamic value
  }

  function bindingDetails(b) {
    const flat = G.flatSize(b);
    return [
      b.type === 'other' ? b.description : '',
      G.isFolded(b) ? 'Folds ' + (b.fold === 'Vertical' ? 'vertically' : 'horizontally') + (G.sized(b) ? ', ' + G.formatSize(flat.w, flat.h) + ' flat' : '') : '',
      b.type === 'screwpost' && b.mechanism ? 'Screwpost mechanism' : '',
    ].filter(Boolean).join(' · ');
  }

  function buildSheetPage(option, index) {
    const page = cloneTemplate('tpl-sheet-page');
    const job = state.job;
    const geo = G.compute(option);
    page.dataset.stage = job.stage;

    setFields(page, {
      jobNumber: job.number ? 'Job ' + job.number : 'Job —',
      optionChip: state.options.length > 1 ? 'Option ' + (index + 1) : '',
      stageBanner: 'For ' + job.stage + (job.stage === 'Production' ? '' : ' only'),
      nonStandard: job.nonStandard ? 'Non-standard configuration' : '',
      managementGroup: job.managementGroup || '—',
      property: job.property || '—',
      description: job.description || '—',
      optionName: option.name || 'Option ' + (index + 1),
      construction: option.panels.length + ' panel' + (option.panels.length > 1 ? 's' : '') + (geo.gatefold ? ', gatefold' : ''),
      notesHeading: job.notes ? 'Notes' : '',
      notes: job.notes,
    });

    listInto($('[data-list="sheetPanels"]', page), geo.panels.map((gp, i) => {
      const p = option.panels[i];
      return {
        label: gp.label,
        core: G.CORES.find(c => c.key === p.core).label + (p.core === 'woodshop' ? ' · ' + fmt(num(p.revealIn)) + ' sailcloth reveal' + (option.revealEdges.length ? ' (' + option.revealEdges.join(', ') + ')' : '') : ''),
        interior: [G.holdType(gp.hold).label + (G.holdType(gp.hold).board && option.holds[gp.hold].holdSize ? ' (' + option.holds[gp.hold].holdSize.toLowerCase() + ')' : ''), ...panelFeatures(option, i)].join(' · '),
        inserts: gp.hasInsert ? insertText(gp, G.formatSize, '; ') : '—',
        offsets: gp.hasInsert ? G.formatOffset(gp.offsets.h) + ' × ' + G.formatOffset(gp.offsets.v) : '—',
        board: G.formatSize(gp.boardW, geo.boardH) + (gp.matched ? ' (matched)' : ''),
      };
    }));

    listInto($('[data-list="sheetBindings"]', page), option.bindings.map(b => ({
      type: G.bindingType(b.type).label, inserts: bindingInsertText(b, G.formatSize) || '—', details: bindingDetails(b) || '—',
    })));
    $$('[data-sheet-bindings]', page).forEach(el => Proto.show(el, option.bindings.length > 0));

    listInto($('[data-list="sheetComponents"]', page), componentGroups(option).flatMap(g => g.features.flatMap(f => f.rows.filter(c => c.value).map(c => ({
      label: g.label, feature: f.feature, count: c.count,
      fn: c.fn + (c.where ? ' (' + c.where + ')' : ''),
      internal: c.stock ? (c.options && (c.options.find(o => o.value === c.value) || {}).name || c.value) + (c.note ? ': ' + c.note : '') : resolveMaterial(c.value).internal,
    })))));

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
     from the option's Corners and Tabs cards (one sheet for each):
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

  function buildBoardSheet(option, heldBy) {
    const panels = G.panelsWith(option, heldBy).map(i => option.panels[i]);
    if (!panels.some(p => G.sized(p.insert))) return null;
    const b = option.holds[heldBy];
    const job = state.job;
    const qty = num(job.quantity);
    const page = cloneTemplate('tpl-board-sheet');
    const hold = G.holdType(heldBy).one;
    const wrapped = b.boardType === 'Wrapped Board';
    const allowance = sizeAllowance(heldBy, wrapped);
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
    listInto($('[data-list="boards"]', page), bySize(panels.map(p => ({ ...p.insert, count: 1 })).filter(G.sized)).map(([d, count], i) => ({
      type: label, size: 'SIZE ' + (i + 1) + ':', dims: d, qty: '(QTY: ' + (qty ? count * qty : '—') + ')',
    })));
    // Legacy quirk kept: no closing inch mark after the carrier height
    const carriers = panels.flatMap(p => p.carriers).filter(G.sized);
    listInto($('[data-list="carriers"]', page), bySize(carriers).map(([d, count]) => ({ dims: d.replace(/"$/, ''), qty: '(QTY: ' + (qty ? count * qty : '—') + ')' })));
    const show = { hasWrap: wrapped, davey: heldBy === 'tabs' && option.panels.length === 1, hasCarriers: !!carriers.length, hasInstructions: !!b.instructions };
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
    if (output === 'boards') return ['corners', 'tabs'].map(h => buildBoardSheet(option, h)).filter(Boolean).map(p => [p, option, 'boards']);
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
      if (type === 'sheet') fitSheetDrawing(page);
    });
    await PrintImages.prepare(root);   // print-sized copies, so the PDF can be emailed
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
     Opens over the right edge with no dimming; the workspace makes room so
     the preview stays in view. Edits write to state as
     you type, so the preview updates beside the drawer. Opening takes a
     snapshot; Cancel, the ✕ or Escape restores it. Angular: edit a copy
     of the form model and commit it on Done. */

  let editing = null;   // { kind, snapshot }
  const takeSnapshot = () => ({ job: structuredClone(state.job), options: structuredClone(state.options), selected: state.selected });

  function selectTab(tab) {
    state.tab = tab;
    $$('[data-mcs-tab]').forEach(b => b.classList.toggle('active', b.dataset.mcsTab === tab));
    $$('[data-mcs-tab-panel]').forEach(p => p.classList.toggle('active', p.dataset.mcsTabPanel === tab));
    if (tab === 'construction' && current()) renderSizeEditor(current(), G.compute(current()));
    Proto.show($('[data-jump-links]'), tab === 'features');
    const body = $('#modal-mcsEdit .aside-body');
    body.scrollTop = 0;   // each tab starts at its top
    const head = $('[data-flyout-head]');
    const hiddenPart = 20;   // the space above the tabs that scrolls away (--scale-500)
    body.style.setProperty('--flyout-head-height', head.offsetHeight - hiddenPart + 'px');   // dynamic value
    jumpedTo = null;
    markSection();
  }

  /* JumpLinks (Features): click to scroll to a section; the link for the
     section you're in is highlighted. A clicked link stays highlighted until
     you scroll yourself, since a short last section can't reach the top. */
  let jumpedTo = null;

  function jumpToSection(name) {
    jumpedTo = name;
    markSection();
    $('[data-jump-target="' + name + '"]').scrollIntoView({ block: 'start', behavior: 'smooth' });
  }

  function markSection() {
    if (state.tab !== 'features') return;
    const body = $('#modal-mcsEdit .aside-body');
    const line = $('[data-flyout-head]').getBoundingClientRect().bottom + 40;
    const targets = $$('[data-jump-target]');
    const atEnd = body.scrollTop > 0 && body.scrollTop + body.clientHeight >= body.scrollHeight - 2;
    const inView = atEnd ? targets[targets.length - 1] : targets.filter(t => t.getBoundingClientRect().top <= line).pop() || targets[0];
    const name = jumpedTo || inView.dataset.jumpTarget;
    $$('[data-action="jump-section"]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.section === name);
      if (btn.dataset.section === name) btn.setAttribute('aria-current', 'true');
      else btn.removeAttribute('aria-current');
    });
  }

  function wireJumpLinks() {
    const body = $('#modal-mcsEdit .aside-body');
    body.addEventListener('scroll', markSection, { passive: true });
    ['wheel', 'touchmove', 'pointerdown', 'keydown'].forEach(type =>
      body.addEventListener(type, () => { jumpedTo = null; }, { passive: true }));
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
    $('[data-workspace]').classList.add('is-editing');
    makeRoom();
    renderEditor();
    if (!wasOpen) {
      openModal('mcsEdit');
      $('#modal-mcsEdit .aside-body').scrollTop = 0;
    }
  }

  // The workspace can end short of the window edge (job page), so only
  // the part the flyout really covers is reserved
  function makeRoom() {
    const workspace = $('[data-workspace]');
    const flyoutLeft = window.innerWidth - $('#modal-mcsEdit .aside-panel').offsetWidth;
    const overlap = Math.max(0, workspace.getBoundingClientRect().right - flyoutLeft);
    workspace.style.setProperty('--flyout-overlap', overlap + 'px');   // dynamic value
  }

  function closeEditor(keep) {
    if (!editing) return;
    if (!keep) {
      state.job = editing.snapshot.job;
      state.options = editing.snapshot.options;
      state.selected = editing.snapshot.selected;
    }
    editing = null;
    $('[data-workspace]').classList.remove('is-editing');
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
    if (el.type === 'number' || el.type === 'range') return el.value === '' ? '' : Number(el.value);
    return el.value;
  }

  const rowById = (list, el) => list.find(r => r.id === el.closest('[data-id]').dataset.id);
  const indexOf = el => Number(el.closest('[data-index]').dataset.index);

  // Typing: update state, refresh values only (re-rendering would swallow
  // the click or Tab that ended the typing). Selects and checkboxes
  // re-render the editor on change.
  function onInput(e) {
    const el = e.target;
    if (!inTool(el)) return;
    const option = current();
    const changed = e.type === 'change';
    let structural = false;

    if (el.hasAttribute('data-page-style-input')) {
      if (!changed) return;
      state.job.pageStyle = el.value;
      renderDerived();
      return;
    }
    if (el.hasAttribute('data-proof-label')) {
      // Typed on the preview: update the state and the print copy only, so the
      // field isn't rebuilt under the cursor; the rest refreshes on change
      const fig = el.closest('.proof-image');
      const image = option.images[Number(fig.dataset.index)];
      const extraEl = el.closest('.proof-image__extra-label');
      if (extraEl) extrasOf(image).find(x => String(x.key) === extraEl.dataset.key).label = el.value;
      else image.label = el.value;
      (extraEl || $(':scope > .proof-image__label', fig)).querySelector(':scope > .proof-image__label-text').textContent = el.value;
      if (changed) renderEditor();
      return;
    }
    if (el.dataset.input) {
      setPath(state, el.dataset.input, valueOf(el));
      if (el.dataset.input === 'job.number' && changed) lookupJob();
    } else if (el.hasAttribute('data-panel-custom')) {
      // Applied on change only, so typing "12" doesn't pass through 1 panel
      if (!changed) return;
      const n = Math.round(num(el.value));
      if (n >= 1) { setGatefold(option, false); setPanelCount(option, Math.min(n, Number(el.max))); }
      structural = true;
    } else if (el.hasAttribute('data-size-input')) {
      const field = el.closest('[data-size-field]');
      const typed = num(el.value) > 0 ? Number(el.value) : '';
      setSize(option, field, typed);
      renderDerived();
      if (changed) {
        // Left blank, or typed the calculated size: back to calculated
        const geo = G.compute(option);
        const isHeight = field.dataset.sizeField === 'height';
        const gp = isHeight ? null : geo.panels[Number(field.dataset.index)];
        const calc = isHeight ? geo.calcH : gp.calcW;
        if (typed && Math.abs(typed - calc) < 1e-6) { setSize(option, field, ''); renderDerived(); }
        el.value = inchValue(isHeight ? geo.boardH : gp.boardW);
      }
      return;
    } else if (el.hasAttribute('data-reveal-input')) {
      setLinked(option.panels, indexOf(el), 'revealIn', 'revealLinked', changed ? Math.max(REVEAL_MIN, num(el.value)) : num(el.value));
      if (changed) el.value = option.panels[indexOf(el)].revealIn;
      $$('[data-reveal-input]').forEach(x => { if (x !== el) x.value = option.panels[indexOf(x)].revealIn; });
    } else if (el.hasAttribute('data-reveal-edge')) {
      option.revealEdges = $$('[data-reveal-edge]:checked').map(x => x.value); structural = true;
    } else if (el.hasAttribute('data-add-feature')) {
      if (!changed || !el.value) return;
      addFeature(option.panels[Number(el.closest('[data-panel-index]').dataset.panelIndex)], el.value);
      structural = true;
    } else if (el.hasAttribute('data-eyelet-custom')) {
      const b = bindingById(option, el.closest('[data-binding-card]').dataset.id);
      if (num(el.value) > 0) b.eyeletCount = Math.round(num(el.value));
      structural = true;
    } else if (el.matches(FIELDS)) {
      const ref = fieldRef(el);
      if (!ref) return;
      const covered = C.exteriorCover(option);
      ref.set(valueOf(el));
      // Exterior still on the default for the old core: move to the new one
      const first = option.exterior[0];
      if (first && first.fn === covered) first.fn = C.exteriorCover(option);
      // Selects and checkboxes change which fields and options show
      structural = el.tagName === 'SELECT' || el.type === 'checkbox';
    } else {
      return;
    }

    if (structural && changed) renderEditor(); else renderDerived();
  }

  // Picking a suggestion (or Enter) counts as typing it and leaving the field
  function onCombo(e) {
    const input = $('.combobox__input', e.target);
    if (!inTool(input)) return;
    Combobox.setValue(e.target, e.detail.value);
    Combobox.reset(e.target, true);
    onInput({ target: input, type: 'change' });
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
      const detail = db.where('job-details', 'jobId', id)[0];
      state.job.quantity = state.job.quantity || (detail && detail.detailGeneralData.quantity) || '';
      renderEditor();
      if (!EMBEDDED) Toastr.success('Filled from job ' + id);
    });
  }

  function onClick(e) {
    if (!e.target.closest('[data-page-style-picker]')) togglePageStyles(false);
    if (!inTool(e.target)) { closeSaveMenu(); return; }
    const btn = e.target.closest('[data-action], [data-mcs-tab], [data-mcs-preview], .seg-toggle-btn');
    if (!btn) { closeSaveMenu(); return; }
    const option = current();

    if (btn.dataset.action !== 'toggle-save-menu') closeSaveMenu();
    if (btn.dataset.mcsTab) { selectTab(btn.dataset.mcsTab); return; }
    if (btn.matches('.seg-toggle-btn:not([data-eyelet-count])')) { onSeg(btn, option); return; }

    const panelOf = el => Number(el.closest('[data-panel-index]').dataset.panelIndex);
    const holdOf = el => el.closest('[data-hold]').dataset.hold;
    let added = null;   // owner key of a new card, scrolled into view
    if (btn.dataset.eyeletCount) {
      bindingById(option, btn.closest('[data-binding-card]').dataset.id).eyeletCount = Number(btn.dataset.eyeletCount);
      renderEditor();
      return;
    }

    switch (btn.dataset.action) {
      case 'toggle-rail': SideNav.setCollapsed(!SideNav.isCollapsed()); return;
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
      case 'reset-size': setSize(option, btn.closest('[data-size-field]'), ''); break;
      case 'toggle-core-link': toggleLinked(option.panels, indexOf(btn), 'core', 'coreLinked'); break;
      case 'toggle-reveal-link': toggleLinked(option.panels, indexOf(btn), 'revealIn', 'revealLinked'); break;
      case 'add-hold': freePanels(option).forEach(i => setHold(option, i, btn.dataset.hold)); added = 'hold:' + btn.dataset.hold; break;
      case 'remove-hold': G.panelsWith(option, holdOf(btn)).forEach(i => setHold(option, i, 'liner')); break;
      case 'add-panel-hold': setHold(option, panelOf(btn), holdOf(btn)); break;
      case 'remove-panel-hold': setHold(option, panelOf(btn), 'liner'); break;
      case 'toggle-insert-link': toggleInsertLink(option, panelOf(btn), btn.dataset.fieldKey); break;
      case 'toggle-offsets': {
        const key = ownerKeyOf(btn);
        if (!openOffsets.delete(key)) openOffsets.add(key);
        renderDerived();
        return;
      }
      case 'add-carrier': {
        const p = option.panels[panelOf(btn)];
        p.carriers.push({ id: newId(), w: p.insert.w, h: p.insert.h, count: 1 });
        break;
      }
      case 'remove-carrier': {
        const p = option.panels[panelOf(btn)];
        p.carriers = p.carriers.filter(c => c.id !== btn.closest('[data-carrier-id]').dataset.carrierId);
        break;
      }
      case 'add-binding': {
        const b = newBinding(btn.dataset.type);
        C.settlePicks(b);
        option.bindings.push(b);
        added = 'binding:' + b.id;
        break;
      }
      case 'remove-binding': option.bindings = option.bindings.filter(b => b.id !== btn.closest('[data-id]').dataset.id); break;
      case 'add-exterior': option.exterior.push({ id: newId(), fn: option.exterior.length ? 'Back' : 'Full Wrap', name: '' }); break;
      case 'remove-exterior': option.exterior = option.exterior.filter(m => m.id !== btn.closest('[data-exterior-id]').dataset.exteriorId); break;
      case 'add-feature': addFeature(option.panels[panelOf(btn)], btn.dataset.feature); break;
      case 'remove-feature': {
        const p = option.panels[panelOf(btn)];
        p.features = p.features.filter(f => f.id !== btn.closest('[data-feature-id]').dataset.featureId);
        break;
      }
      case 'add-decoration': {
        const d = newDecoration(btn.dataset.type);
        d.material = (materialChoices(option).find(m => m.side === 'ext' && !m.value.startsWith('decor:')) || {}).value || '';
        added = 'decor:' + d.id;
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
        break;
      }
      case 'remove-image': option.images.splice(indexOf(btn), 1); break;
      case 'edit-option': openEditor(btn.dataset.editTab); return;
      case 'save-edit': closeEditor(true); return;
      case 'cancel-edit': closeEditor(false); return;
      case 'toggle-save-menu': toggleSaveMenu(); return;
      case 'toggle-page-style': togglePageStyles(); return;
      case 'jump-section': jumpToSection(btn.dataset.section); return;
      case 'save-default': saveDefault(); return;
      case 'save-output': saveOutput(btn.dataset.output); return;
      default: return;
    }
    renderEditor();
    if (added) $('[data-mcs-tab-panel="features"] [data-owner="' + added + '"]').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  // Segmented toggle: job stage, panel count, page, image layout, held by
  function onSeg(btn, option) {
    const v = btn.dataset.value;
    if (btn.dataset.segJob) state.job[btn.dataset.segJob] = v;
    else if (btn.dataset.segOpt === 'panelCount') {
      setPanelCount(option, v === 'gatefold' ? 3 : Number(v));
      setGatefold(option, v === 'gatefold');
    }
    else if (btn.dataset.segOpt) option[btn.dataset.segOpt] = v;
    else if (btn.dataset.segDecor) {
      const d = rowById(option.decoration, btn);
      const key = btn.dataset.segDecor;
      d[key] = d[key] === btn.dataset.value ? '' : btn.dataset.value;   // click again to clear
    }
    renderEditor();
  }

  function toggleSaveMenu(open) {
    const menu = $('[data-save-menu]');
    const show = open == null ? menu.hidden : open;
    menu.hidden = !show;
    $('[data-action="toggle-save-menu"]').setAttribute('aria-expanded', String(show));
  }
  const closeSaveMenu = () => toggleSaveMenu(false);

  // Stays open while you try colors; closes on a click outside or Escape
  function togglePageStyles(open) {
    const panel = $('[data-page-style-panel]');
    const show = open == null ? panel.hidden : open;
    panel.hidden = !show;
    $('[data-action="toggle-page-style"]').setAttribute('aria-expanded', String(show));
  }

  // Add artwork (browse) and files dropped on the preview both go to
  // handleFiles (current option)
  function wireDropzone() {
    const picker = $('[data-action="pick-art"]');
    picker.addEventListener('change', () => { handleFiles([...picker.files]); picker.value = ''; });
    wireFileDrop($('.mcs-preview'));
  }

  function wireFileDrop(zone) {
    const hasFiles = e => [...e.dataTransfer.types].includes('Files');
    zone.addEventListener('dragover', e => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      zone.classList.add('is-dragover');
    });
    // Moving between children fires dragleave on the zone; only clear when the pointer really leaves
    zone.addEventListener('dragleave', e => { if (!zone.contains(e.relatedTarget)) zone.classList.remove('is-dragover'); });
    zone.addEventListener('drop', e => {
      zone.classList.remove('is-dragover');
      if (!hasFiles(e)) return;
      e.preventDefault();
      handleFiles([...e.dataTransfer.files]);
    });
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

  document.addEventListener('DOMContentLoaded', async () => {
    state.options.push(newOption());
    // The flyout sits outside .mcs-page, so listen on the document
    document.addEventListener('input', onInput);
    document.addEventListener('change', onInput);
    document.addEventListener('click', onClick);
    Combobox.optionsFor = comboOptions;
    document.addEventListener('combobox:enter', onCombo);
    // Escape closes the open page colors or suggestion list first, not the flyout (modal-shell.js listens too)
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && !$('[data-page-style-panel]').hidden) {
        e.stopImmediatePropagation();
        togglePageStyles(false);
        $('[data-action="toggle-page-style"]').focus();
        return;
      }
      const box = e.key === 'Escape' && e.target.closest && e.target.closest('.combobox.is-open');
      if (!box || !inTool(box)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      Combobox.reset(box, true);
    }, true);
    // Fields are cloned from templates, so each combobox is set up when first used
    document.addEventListener('focusin', e => {
      const box = e.target.matches('.combobox__input') && e.target.closest('.combobox');
      if (box && !$('.combobox__listbox', box).id) Combobox.setup(box);
    }, true);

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
    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape') return;
      if (!$('[data-save-menu]').hidden) closeSaveMenu();
      else if (editing) closeEditor(false);
    });
    wireDropzone();
    wireJumpLinks();
    // Print root sits on <body> so printing can hide everything else (job page too)
    document.body.append($('[data-print-root]'));
    window.addEventListener('resize', () => { if (editing) makeRoom(); });
    window.addEventListener('sidenav:collapsed', applyRailCollapsed);
    applyRailCollapsed();
    // Any width change: window, flyout, sidebar collapse
    new ResizeObserver(scalePreview).observe($('[data-preview-stage]'));
    renderEditor();
    await loadLibrary();
    if (EMBEDDED) { state.job.number = Proto.param('jobId') || ''; lookupJob(); }
    renderEditor();
  }, { once: true });
})();
