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

   Sections: helpers · library · state · Artwork Views ·
   checks · field binding · editor render · derived render · size editor ·
   decoration · outputs · artwork · save · edit panel · events · embed · init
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
  // Embedded: the job page's Construction aside wraps the workspace in [data-mcs-embedded]
  const EMBEDDED = !!document.querySelector('[data-mcs-embedded]');
  const inTool = el => !!(el && el.closest && el.closest('.mcs-page, #modal-copy-options'));

  /* ── Helpers ─────────────────────────────────────────────────────── */

  let uid = 0;
  const newId = () => 'id' + (++uid);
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
    materials: [], detail: {}, labels: [], materialOptions: [], woodshopOptions: [], finishOptions: [], finishCustomer: {},
  };

  // Suggestions for each combobox (data-source). Materials are grouped like
  // Bindery Proofing's: each detail list (Bookcloth, Rockboard), then the generic ones.
  const HOLD_SIZES = ['Standard', 'Large'];   // not in inventory yet (HANDOFF-DECISIONS.md #16)
  function comboOptions(el) {
    const plainList = values => values.map(value => ({ value }));
    const withStock = value => [{ value, group: 'Stock' }, ...lib.materialOptions];
    switch (el.dataset.source) {
      case 'materials': return lib.materialOptions;
      case 'woodshop': return lib.woodshopOptions;   // the sheet's Woodshop Component column
      case 'woodFinish': return lib.finishOptions;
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
      // 4C Litho (offset print) isn't in the sheet yet (HANDOFF-DECISIONS.md #63)
      if (!lib.materials.some(m => /^4c litho$/i.test(m.name))) lib.materials.push({ name: '4C Litho' });
      const lists = [...new Set(data.materials.map(m => m.detailList).filter(l => data.detailLists[l]))];
      lib.materialOptions = [
        ...lists.flatMap(group => data.detailLists[group].map(value => ({ value, group }))),
        ...data.materials.map(m => ({ value: m.name, group: 'Materials' })),
      ];
      const inWoodshop = data.materials.filter(m => m.woodshop);
      lib.woodshopOptions = inWoodshop.length ? [
        ...[...new Set(inWoodshop.map(m => m.detailList).filter(l => data.detailLists[l]))].flatMap(group => data.detailLists[group].map(value => ({ value, group }))),
        ...inWoodshop.map(m => ({ value: m.name, group: 'Materials' })),
      ] : lib.materialOptions;
      // Name, then type: "Dark Walnut stain"
      lib.finishOptions = data.woodFinishes.map(f => ({ value: (f.name + ' ' + f.type.toLowerCase()).trim(), group: f.type }));
      lib.finishCustomer = Object.fromEntries(data.woodFinishes.map((f, i) => [lib.finishOptions[i].value, f.customer || lib.finishOptions[i].value]));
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

  // Only wood is stained, painted or lacquered: the Wood tab's names, or just "Wood"
  const isWood = name => (resolveMaterial(name) || {}).material === 'Wood';

  // What a material name prints as on each output
  function resolveMaterial(name) {
    if (!name) return null;
    if (/^elastic$/i.test(name.trim())) return { material: 'Stock', internal: 'Elastic', customer: 'Elastic' };
    if (/^regular black$/i.test(name.trim())) return { material: 'Stock', internal: 'Regular Black', customer: 'Regular Black' };
    const d = lib.detail[name];
    if (d) return { material: d.material, internal: d.material + ' — ' + name, customer: d.customer };
    const m = lib.materials.find(x => x.name.toLowerCase() === name.toLowerCase());
    if (m) return { material: m.name, internal: m.name, customer: m.name };
    return { material: null, internal: name + ' (not in library)', customer: name };
  }

  /* ── State ───────────────────────────────────────────────────────── */

  const REVEAL_MIN = 1;   // inches of sailcloth

  function newPanel(from) {
    if (from) return { ...structuredClone(from), width: '', size: { w: '', h: '' }, carriers: [], features: [], back: newBack(from.insert, from.spec) };
    return {
      core: 'davey', diecut: false, coreMaterial: '', woodFinish: '', revealIn: REVEAL_MIN,
      width: '',        // typed panel width; blank = calculated (cover-geometry.js)
      hold: 'liner',    // what's on the panel (CoverGeometry.HOLDS)
      insert: { w: '', h: '', hOff: 0.25, vOff: 0.25 },
      carriers: [],     // [{ id, w, h, count, spec }] corners and tabs only. count: inserts, 2 to a carrier
      spec: newSpec(),  // corners and tabs: this panel's own, used while the card's are unlinked
      material: '',     // wrapped panel
      size: { w: '', h: '' },   // wrapped and Lexide panels: typed size; blank = fills the board
      features: [],     // [{ id, name, material }] wrapped and Lexide panels only
      back: newBack(),  // the other side: a single panel's back, or the exterior
    };
  }

  // A panel's back side: the same fields as its interior, starting empty
  function newBack(insert, spec) {
    return {
      spec: spec ? { ...spec } : newSpec(),
      hold: 'none',
      insert: insert ? structuredClone(insert) : { w: '', h: '', hOff: 0.25, vOff: 0.25 },
      carriers: [], material: '', size: { w: '', h: '' }, features: [],
    };
  }

  // Corners and tabs: their size and wrap, and the board's type and wrap
  const newSpec = () => ({ holdSize: 'Standard', holdWrap: 'Regular Black', boardType: 'Black Lexide', boardWrap: '' });

  // Every card can have notes and an Artwork View. Both stay out of the way until
  // they're added: notes: { proof, sheet, boards }, viewOn: whether its fields show
  const newExtras = () => ({ artwork: '', viewOn: false, notes: {} });

  // Settings shared by every panel of one type (its card). links: what's set
  // for every panel at once; unlinked, each panel has its own
  const newHold = () => ({
    ...newSpec(),   // corners, tabs (C.holdSpecs)
    links: { insert: true, carriers: true, hold: true, board: true },
    material: '',   // slide pocket
    ...newExtras(),
  });

  // A binding that holds inserts for the whole cover. Fields a type doesn't use stay as they are.
  function newBinding(type) {
    const off = G.bindingType(type).offsets;
    return {
      id: newId(), type, ...newExtras(),
      w: '', h: '', hOff: off.h, vOff: off.v, folded: false, fold: 'Horizontal',
      customFlat: false, flatW: '', flatH: '',   // folded inserts that don't fold in half
      cordColor: '', closureType: '', closureColor: '', cordLength: '', eyeletColor: '', eyeletCount: 2,
      postStyle: '', mechanismMaterial: '', postCount: '', postColor: '', postSize: '',
      binderCount: 1, ringType: '3 Ring', ringSize: '', ringColor: '',
      clipCount: 1, clipColor: '',
      bandCount: 2, bandWidth: '', bandColor: '',   // usually 2 per cover
      description: '', hwOn: false, hwCatalog: '', specs: {}, hwCount: 1, customNote: '',   // Other: its name, and any catalog, picked by its specs
    };
  }

  function newOption() {
    return {
      id: newId(), name: '', gatefold: false,
      panels: [newPanel(), newPanel()],
      height: '',   // typed height; blank = calculated
      coverFold: 'Horizontal', coverFlat: false, coverFlatW: '', coverFlatH: '',   // for the construction sheet; the drawing always opens sideways
      links: { core: true, general: true, reveal: true },   // one row for every panel's core; one for the exterior and its center or liner; one for every sailcloth reveal
      panelOffH: G.PLAIN_OFFSET, panelOffV: G.PLAIN_OFFSET,   // around wrapped / Lexide panels and the center or liner
      revealEdge: '',   // Exposed | Closed | Flush
      // General materials (Construction tab)
      exterior: [{ id: newId(), fn: 'Full Wrap', name: '' }],
      liner: '',    // printed as Liner or Center (CoverComponents.linerLabel)
      center: '',   // only on a cover with both; blank = same as the liner
      lithoOn: '',  // what any 4C Litho on the cover is printed on
      covers: { 'cover-ext': newExtras(), 'cover-int': newExtras() },
      // Features
      holds: Object.fromEntries(G.HOLDS.map(h => [h.key, newHold()])),
      bindings: [], decoration: [], hardware: [],
      images: [], orientation: 'landscape', layout: 'row',
    };
  }

  const state = {
    job: {
      number: '', description: '', managementGroup: '', property: '',
      stage: 'Proof', notes: '', pageStyle: 'cool-light',
      details: [],                      // the Platinum job's details (lookupJob)
      detailNum: '', quantity: '',      // the one picked, and its quantity
      // From the Platinum job (lookupJob); the interior board sheet prints them
      customerId: '', customerName: '', approvedDate: '', lastModifiedBy: '',
    },
    options: [],
    selected: 0,
    tab: 'construction',
    proofView: 'proof',   // what the Proof stage shows: 'mechanical' | 'proof'
    view: 'interior',   // which side the drawing shows: 'interior' | 'exterior' (a single panel's front | back) | 'front' | 'back' (folded)
    openView: 'interior',   // the side to go back to from a folded view
  };

  // The drawing's decoration boxes, while you work on them (not saved)
  const SNAP = 0.125, BOX_MIN = 0.25;   // inches
  const HANDLE = 10;                    // px
  let placing = null;        // about to draw one: { type, option, id of a decoration that exists }
  let draft = null;          // the box being drawn
  let dragging = null;       // the box being drawn, moved or resized
  let selectedBox = '';      // a decoration's or feature's id; its corner handles stay on
  let drawingFrame = null;   // where the panels are on screen (buildEditorDrawing)

  const current = () => state.options[state.selected];
  const labelsOf = option => G.panelLabels(option.panels.length, option.gatefold);
  // Sides are numbered as in G.sidesOf: interiors first, then exteriors
  const sideOf = (option, i) => G.sidesOf(option)[i];
  // A side with nothing on it: insides are lined, outsides show the exterior.
  // A single panel's wrap turns over to one side, so one of the two is lined.
  const emptyHold = (option, i) => (option.panels.length === 1
    ? (sideOf(option, 1 - i).hold === 'none' ? 'liner' : 'none')
    : i < option.panels.length ? 'liner' : 'none');
  const bindingById = (option, id) => option.bindings.find(b => b.id === id);


  const scaled = (value, by) => (value === '' ? '' : Number((value * by).toFixed(4)));

  // Once, when gatefold is switched on: flap inserts halve and the center's H
  // offset doubles (G.GATEFOLD_WEIGHT). Off: back again
  function scaleForGatefold(option, on) {
    const by = on ? 2 : 0.5;
    G.sidesOf(option).forEach((p, i) => {
      const ins = p.insert;
      if (i % 3 === 1) { ins.hOff = scaled(ins.hOff, by); return; }
      ins.w = scaled(ins.w, 1 / by);
      p.carriers.forEach(c => { c.w = scaled(c.w, 1 / by); });
    });
  }

  function setGatefold(option, on) {
    if (option.gatefold === on) return;
    const covered = C.exteriorCover(option);   // the panels' names change
    const width = typedCoverWidth(option);
    option.gatefold = on;
    scaleForGatefold(option, on);
    if (width) setCoverSize(option, 'w', width);
    followCover(option, covered);
  }

  function setPanelCount(option, n) {
    if (n !== 3) setGatefold(option, false);
    const covered = C.exteriorCover(option);
    const before = option.panels.length, width = typedCoverWidth(option);
    const contents = ({ hold, insert, carriers, spec, material, size, features }) => structuredClone({ hold, insert, carriers, spec, material, size, features });
    // Between one panel and several, the single panel's back is the second panel
    const back = before === 1 && n > 1 && G.holdsSomething(option.panels[0].back) ? contents(option.panels[0].back) : null;
    const second = before > 1 && n === 1 && G.holdType(option.panels[1].hold).board ? contents(option.panels[1]) : null;
    const firstHold = option.panels[0].hold;
    if (before === 1 && n > 1) {
      if (option.panels[0].hold === 'none') option.panels[0].hold = 'liner';
      option.panels[0].back.hold = 'none';
    }
    const wasWrap = before === 1 && firstHold === 'none';
    while (option.panels.length < n) option.panels.push(newPanel(option.panels[option.panels.length - 1]));
    option.panels.length = n;
    if (width) setCoverSize(option, 'w', width);   // the folded cover stays the size it was
    if (back) { Object.assign(option.panels[1], back); option.panels[0].back = newBack(option.panels[0].insert); }
    if (second) option.panels[0].back = second;
    else if (before > 1 && n === 1 && option.panels[0].hold === 'liner') Object.assign(option.panels[0], { hold: 'none' }).back.hold = 'liner';
    followCover(option, covered);
    // Decorations stay with what they were on, or have to be placed again
    const nowWrap = n === 1 && option.panels[0].hold === 'none';
    const moved = before === n ? {}
      : before === 1 ? { p0: wasWrap ? 'b0' : 'p0', b0: back ? 'p1' : wasWrap ? 'p0' : 'b0' }
      : n === 1 ? { p0: nowWrap ? 'b0' : 'p0', b0: nowWrap ? 'p0' : 'b0', p1: second ? 'b0' : '' } : {};
    option.decoration.forEach(d => {
      d.side = moved[d.side] !== undefined ? moved[d.side] : d.side;
      if (!placeOf(option, d.side)) d.side = '';
      keepView(option, d);
    });
  }

  // The exterior material still on the old default moves to the new one
  function followCover(option, before) {
    const first = option.exterior[0];
    if (first && first.fn === before) first.fn = C.exteriorCover(option);
  }

  /* ── Copy to other options ────────────────────────────────────────
     Copies sections of one option over the same sections of others. Nothing
     stays linked afterwards. keep: each option's own colors and materials
     stay, and the source's only fill in where it has none. */

  const BINDING_HOLDS = ['corners', 'tabs', 'slidePocket'], INTERIOR_HOLDS = ['wrapped', 'lexide'];
  const NEEDS_PANELS = ['binding', 'decoration', 'interior'];   // placed on panels, so the panels have to match
  const samePanels = (a, b) => a.panels.length === b.panels.length && a.gatefold === b.gatefold;
  const canCopy = (from, to, sections) => sections.includes('panels') || samePanels(from, to) || !sections.some(s => NEEDS_PANELS.includes(s));

  function copySections(from, to, sections, keep) {
    const src = structuredClone(from), was = structuredClone(to);
    const has = name => sections.includes(name);
    const own = (mine, theirs) => (keep && mine ? mine : theirs);
    // The same Artwork View, by name: every option has its own images
    const viewFor = value => {
      const view = labelChoices(from).find(c => c.value === value);
      const match = view && labelChoices(to).find(c => c.name.toLowerCase() === view.name.toLowerCase());
      return match ? match.value : '';
    };
    // The nth of its kind on the other option: "the second deboss"
    const twin = (list, item, i, kind) => list.filter(x => kind(x) === kind(item))[src[list === was.decoration ? 'decoration' : list === was.hardware ? 'hardware' : 'bindings'].slice(0, i).filter(x => kind(x) === kind(item)).length];
    const colorsOf = (item, mine) => {
      if (!keep || !mine) return;
      Object.keys(item).filter(k => /Color$/.test(k) || ['mechanismMaterial', 'backingMaterial', 'underlay'].includes(k)).forEach(k => { item[k] = own(mine[k], item[k]); });
      Object.keys(item.specs || {}).filter(k => /color|finish/i.test(k)).forEach(k => { item.specs[k] = own((mine.specs || {})[k], item.specs[k]); });
    };

    if (has('panels')) {
      const covered = C.exteriorCover(to);
      setPanelCount(to, src.panels.length);
      to.gatefold = src.gatefold;
      if (!samePanels(from, was)) to.panels.forEach((p, i) => { p.insert = structuredClone(src.panels[i].insert); });   // sized for that many panels
      to.panels.forEach((p, i) => {
        const q = src.panels[i], mine = was.panels[i] && was.panels[i].core === 'woodshop' ? was.panels[i] : {};
        ['core', 'diecut', 'revealIn', 'width'].forEach(k => { p[k] = q[k]; });
        p.coreMaterial = own(mine.coreMaterial, q.coreMaterial);
        p.woodFinish = own(mine.woodFinish, q.woodFinish);
      });
      ['height', 'coverFold', 'coverFlat', 'coverFlatW', 'coverFlatH'].forEach(k => { to[k] = src[k]; });
      to.links.core = src.links.core;
      to.links.reveal = src.links.reveal;
      to.revealEdge = src.revealEdge;
      followCover(to, covered);
    }
    if (has('general')) {
      Object.assign(to, { exterior: src.exterior, liner: src.liner, center: src.center, lithoOn: src.lithoOn });
      to.links.general = src.links.general;
      followCover(to, C.exteriorCover(from));
    }
    if (has('binding') || has('interior')) {
      const moving = [...(has('binding') ? BINDING_HOLDS : []), ...(has('interior') ? INTERIOR_HOLDS : [])];
      moving.forEach(key => {
        if (!G.panelsWith(from, key).length) return;
        const h = src.holds[key], mine = G.panelsWith(was, key).length ? was.holds[key] : {};
        to.holds[key] = { ...h, holdWrap: own(mine.holdWrap, h.holdWrap), boardWrap: own(mine.boardWrap, h.boardWrap), material: own(mine.material, h.material), artwork: viewFor(h.artwork) };
      });
      const sides = G.sidesOf(to), emptied = [];
      G.sidesOf(src).forEach((q, i) => {
        const p = sides[i], mine = G.sidesOf(was)[i] || {};
        if (moving.includes(q.hold)) {
          Object.assign(p, { hold: q.hold, insert: q.insert, carriers: q.carriers, spec: q.spec, size: q.size });
          p.material = own(mine.hold === 'wrapped' && mine.material, q.material);
          p.features = q.features.map((f, k) => {
            const same = (mine.features || []).filter(x => x.name === f.name)[q.features.slice(0, k).filter(x => x.name === f.name).length];
            return { ...f, material: own(same && same.material, f.material) };
          });
        } else if (moving.includes(p.hold)) emptied.push([i, q.hold]);
      });
      // Taken off here too. What's left empty follows the source when it's empty there
      emptied.forEach(([i, hold]) => { sides[i].hold = G.holdsSomething({ hold }) ? emptyHold(to, i) : hold; });
      if (has('interior')) Object.assign(to, { panelOffH: src.panelOffH, panelOffV: src.panelOffV });
    }
    if (has('binding')) {
      to.bindings = src.bindings.map((b, i) => { colorsOf(b, twin(was.bindings, b, i, x => x.type)); return { ...b, artwork: viewFor(b.artwork) }; });
      to.bindings.forEach(b => C.settlePicks(b));
    }
    if (has('decoration')) {
      to.decoration = src.decoration.map((d, i) => { colorsOf(d, twin(was.decoration, d, i, x => x.type)); return { ...d, artwork: viewFor(d.artwork) }; });
      to.decoration.forEach(d => { keepView(to, d); settleMaterial(to, d); });
    }
    if (has('hardware')) {
      to.hardware = src.hardware.map((h, i) => { colorsOf(h, twin(was.hardware, h, i, x => x.hwCatalog)); return { ...h, artwork: viewFor(h.artwork) }; });
      to.hardware.forEach(h => C.settlePicks(h));
    }
  }

  const copyBox = () => $('#modal-copy-options');
  const copySectionsPicked = () => $$('[data-copy-section]:checked', copyBox()).map(el => el.value);

  function openCopy(section) {
    setFields(copyBox(), { copyTitle: 'Copy from Option ' + (state.selected + 1) });
    $$('[data-copy-section]', copyBox()).forEach(el => { el.checked = el.value === section; });
    $('[data-copy-keep]', copyBox()).checked = true;
    listInto($('[data-list="copyTargets"]', copyBox()), state.options.map((o, i) => ({ i, title: 'Option ' + (i + 1) })).filter(o => o.i !== state.selected), (row, o) => {
      Object.assign($('[data-copy-target]', row), { value: o.i, checked: true });
    });
    renderCopy();
    window.openModal('copy-options');
  }

  // Which options can take what's checked
  function renderCopy() {
    const sections = copySectionsPicked();
    $$('[data-copy-target]', copyBox()).forEach(el => {
      const ok = canCopy(current(), state.options[Number(el.value)], sections);
      el.disabled = !ok;
      setFields(el.closest('.check-option'), { note: ok ? '' : 'Has different panels. Check Panels and core materials to copy here.' });
    });
    $('[data-copy-confirm]', copyBox()).disabled = !sections.length || !$$('[data-copy-target]:checked:not(:disabled)', copyBox()).length;
  }

  function confirmCopy() {
    const targets = $$('[data-copy-target]:checked:not(:disabled)', copyBox()).map(el => state.options[Number(el.value)]);
    targets.forEach(to => copySections(current(), to, copySectionsPicked(), $('[data-copy-keep]', copyBox()).checked));
    window.closeModal('copy-options');
    Toastr.success('Copied to ' + targets.length + (targets.length === 1 ? ' option.' : ' options.'));
  }

  // For the construction sheet: "Flat Pocket, 4" high", "CC Slit, 1/4" from right, 1/4" from top"
  function featureText(option, i, gp, f) {
    const shape = C.featureShape(f), name = C.featureLabel(sideOf(option, i), f);
    if (shape === 'loop') return name + ', ' + (f.edge || G.outerEdge(option, i)) + ' edge, ' + (f.top === '' ? 'centered top to bottom' : G.formatOffset(num(f.top)) + ' from top');
    if (shape === 'angled' || shape === 'flat') {
      if (!gp.panelW) return name;
      const box = G.featureBox(shape, f, { w: gp.panelW, h: gp.panelH }, G.outerEdge(option, i));
      return name + ', ' + fmt(box.high) + (shape === 'flat' ? ' high' : ' high on the ' + box.highSide + ', ' + G.formatOffset(box.low) + ' on the ' + (box.highSide === 'left' ? 'right' : 'left'));
    }
    return name + ', ' + (f.right === '' ? 'centered left to right' : G.formatOffset(num(f.right)) + ' from right') + ', '
      + (f.top === '' ? 'centered top to bottom' : G.formatOffset(num(f.top)) + ' from top') + (num(f.rot) ? ', turned ' + num(f.rot) + '°' : '');
  }

  // Interior features on panel i (only wrapped and Lexide panels take them)
  const featuresOn = panel => (G.holdType(panel.hold).features ? panel.features : []);
  // For the outputs: repeats are counted, "(2) CC Slits"
  function panelFeatures(option, i) {
    const names = featuresOn(sideOf(option, i)).map(f => f.name);
    return [...new Set(names)].map(name => {
      const count = names.filter(n => n === name).length;
      return count > 1 ? '(' + count + ') ' + name + 's' : name;
    });
  }

  function addFeature(panel, name) {
    const f = {
      id: newId(), name, material: C.FEATURES.find(x => x.name === name).material || '',
      h: '', low: '',                   // pockets (CoverGeometry.featureBox)
      edge: '',                         // angled pocket's high side, pen loop; blank = outer edge
      right: '', top: '', rot: 0,       // CC slit and CC pocket; a pen loop has top
    };
    if (['slit', 'ccPocket'].includes(C.featureShape(f))) {
      // Top right, each new one left of the last
      const taken = panel.features.filter(x => ['slit', 'ccPocket'].includes(C.featureShape(x)))
        .reduce((sum, x) => sum + (C.featureShape(x) === 'slit' ? 0.25 : 1.625) + G.FEATURE_OFFSET, 0);
      Object.assign(f, { right: G.FEATURE_OFFSET + taken, top: G.FEATURE_OFFSET });
    }
    // A second pen loop goes on the other edge
    const loop = C.featureShape(f) === 'loop' && panel.features.find(x => C.featureShape(x) === 'loop');
    if (loop) f.edge = (loop.edge || G.outerEdge(current(), G.sidesOf(current()).indexOf(panel))) === 'left' ? 'right' : 'left';
    panel.features.push(f);
    return f;
  }

  /* Panel sizes first, then a binding: its insert fills in from the panel, less
     the offsets. insert: the fields to fill; board: the panel it goes on. */
  function fillInsert(insert, board, boardH, offH, replace) {
    const fit = (size, off) => (size - 2 * off > 0 ? Number((size - 2 * off).toFixed(4)) : '');
    const w = fit(board.boardW, offH), h = fit(boardH, num(insert.vOff));
    if (w && (!num(insert.w) || (replace && board.typedW))) insert.w = w;
    if (h && (!num(insert.h) || (replace && num(replace.height)))) insert.h = h;
  }

  // A binding that holds inserts for the whole cover: sized for the narrowest
  // panel, or a gatefold's center. Not when the panels hold their own.
  function fillBinding(option, b) {
    if (G.sidesOf(option).some(s => G.holdsInsert(s) && G.sized(s.insert)) || option.bindings.some(x => x !== b && G.sized(x))) return;
    const geo = G.compute(option);
    const board = geo.gatefold ? geo.panels[1] : geo.panels.reduce((a, p) => (p.boardW < a.boardW ? p : a));
    fillInsert(b, board, geo.boardH, num(b.hOff) * (geo.gatefold ? 2 : 1));
  }

  // Puts something on a panel. A new wrapped panel starts with the other wrapped panels' material.
  function setHold(option, i, hold) {
    const p = sideOf(option, i);
    // A linked card: a panel it's added to follows the ones it's already on
    const first = G.panelsWith(option, hold).filter(j => j !== i).map(j => sideOf(option, j))[0];
    if (first && G.holdType(hold).insert) {
      if (isLinked(option, hold, 'insert')) Object.assign(p.insert, { w: first.insert.w, h: first.insert.h });
      p.spec = { ...first.spec };
    }
    // A size left from something taken off earlier gives way to a typed panel size.
    // The typed size stays: the insert only has to fit it
    if (G.holdType(hold).insert) fillInsert(p.insert, G.compute(option).sides[i], G.compute(option).boardH, num(p.insert.hOff), !G.holdsInsert(p) && option);
    if (hold === 'wrapped' && !p.material) p.material = (G.sidesOf(option).find(x => x.hold === 'wrapped' && x.material) || p).material;
    // Corners and tabs can't be mixed on one cover (for now), so the other
    // panels change with this one and keep the same settings
    if (G.holdType(hold).board) {
      const other = hold === 'corners' ? 'tabs' : 'corners';
      const mixed = G.panelsWith(option, other);
      if (mixed.length && !G.panelsWith(option, hold).length) option.holds[hold] = structuredClone(option.holds[other]);
      mixed.forEach(j => { sideOf(option, j).hold = hold; });
    }
    p.hold = hold;
    // A single panel shows its exterior on one side, never on both or neither
    if (option.panels.length === 1 && !G.holdsSomething(p)) {
      const other = sideOf(option, 1 - i);
      if (!G.holdsSomething(other)) other.hold = hold === 'none' ? 'liner' : 'none';
    }
  }

  /* ── Linked fields ────────────────────────────────────────────────
     A linked row sets several places at once. The first place holds the value
     and followLinks() copies it to the rest, so everything else reads each
     panel as usual. Unlinking leaves the values where they are. */

  // A gatefold's flaps hold half-size inserts, so those are never linked
  const canLink = (option, group) => !(option.gatefold && ['insert', 'carriers'].includes(group));
  const isLinked = (option, hold, group) => canLink(option, group) && option.holds[hold].links[group];
  // The exterior and its center or liner, while there's one exterior material
  const generalLinked = option => option.links.general && option.exterior.length === 1 && !!C.linerLabel(option);
  const CORE_KEYS = ['core', 'diecut', 'coreMaterial', 'woodFinish'];
  const copyKeys = (from, to, keys) => keys.forEach(k => { to[k] = from[k]; });
  const carriersOf = (option, hold) => G.panelsWith(option, hold).flatMap(i => sideOf(option, i).carriers);

  function followLinks(option) {
    const [first, ...others] = option.panels;
    if (option.links.core) others.forEach(p => copyKeys(first, p, CORE_KEYS));
    const [reveal, ...reveals] = option.panels.filter(p => p.core === 'woodshop');
    if (reveal && option.links.reveal) reveals.forEach(p => copyKeys(reveal, p, ['revealIn']));
    if (generalLinked(option)) Object.assign(option, { liner: option.exterior[0].name, center: '' });
    ['corners', 'tabs', 'slidePocket'].forEach(hold => {
      const [lead, ...rest] = G.panelsWith(option, hold).map(i => sideOf(option, i));
      if (lead && isLinked(option, hold, 'insert')) rest.forEach(p => copyKeys(lead.insert, p.insert, ['w', 'h']));
      const [carrier, ...more] = carriersOf(option, hold);
      if (carrier && isLinked(option, hold, 'carriers')) more.forEach(c => copyKeys(carrier, c, ['w', 'h', 'count']));
    });
  }

  function toggleLink(option, group, hold) {
    if (['core', 'general', 'reveal'].includes(group)) { option.links[group] = !option.links[group]; return; }
    const h = option.holds[hold], keys = { hold: ['holdSize', 'holdWrap'], board: ['boardType', 'boardWrap'] }[group];
    // Size, wrap and type are kept on the card while they're linked: hand them
    // out to each panel, or take the first panel's back
    if (keys && h.links[group]) {
      G.panelsWith(option, hold).map(i => sideOf(option, i)).forEach(p => {
        copyKeys(h, p.spec, keys);
        if (group === 'hold') p.carriers.forEach(c => copyKeys(h, c.spec, keys));
      });
    } else if (keys) copyKeys(sideOf(option, G.panelsWith(option, hold)[0]).spec, h, keys);
    h.links[group] = !h.links[group];
  }

  // A linked value edited where it isn't first (Components lists every panel):
  // the first one takes it, and followLinks passes it on
  function leadWith(option, key, value) {
    if (option.links.core && key.startsWith('core:')) copyKeys(option.panels[Number(key.split(':')[1])], option.panels[0], CORE_KEYS);
    if (generalLinked(option) && ['liner', 'center'].includes(key)) option.exterior[0].name = value;
  }

  // "Interior Front", "Exterior Back"; a single panel's are just Front and Back
  const rowName = (option, i) => (option.panels.length === 1 ? G.sideLabels(option)[i]
    : (i < option.panels.length ? 'Interior ' : 'Exterior ') + labelsOf(option)[i % option.panels.length]);

  // One entry per panel; its insert count says how many carriers that is
  function addCarrier(option, i) {
    const p = sideOf(option, i);
    if (p.carriers.length) return;
    p.carriers.push({ id: newId(), w: p.insert.w, h: p.insert.h, count: INSERTS_PER_CARRIER, spec: { ...(option.holds[p.hold].links.hold ? newSpec() : p.spec) } });
  }

  // The folded width someone typed, or '' when the panels are calculated or differ
  const typedCoverWidth = option => (option.gatefold ? option.panels[1].width
    : option.panels.every(p => p.width === option.panels[0].width) ? option.panels[0].width : '');

  // The folded cover's width is every panel's (a gatefold's flaps follow its center)
  function setCoverSize(option, key, value) {
    if (key === 'h') option.height = value;
    else option.panels.forEach((p, i) => { p.width = option.gatefold && i !== 1 ? '' : value; });
  }

  // The type switch on a card: every panel in it changes. Settings come along unless the new type has its own card.
  function switchHold(option, from, to) {
    if (from === to) return;
    if (!G.panelsWith(option, to).length) option.holds[to] = { ...structuredClone(option.holds[from]) };
    G.panelsWith(option, from).forEach(i => setHold(option, i, to));
  }

  // Sides the Add buttons can use: interiors, plus a single panel's back.
  // The exterior of a cover that opens is set by flipping the drawing.
  const freePanels = option => G.sidesOf(option).map((s, i) => i).filter(i => !G.holdsSomething(sideOf(option, i)) && (i < option.panels.length || option.panels.length === 1));

  /* ── Artwork Views ────────────────────────────────────────────────
     Every feature belongs to one Artwork View (a label on the proof).
     Decoration has to pick; everything else gets one automatically and
     can be moved. An owner key names the feature: 'cover-ext',
     'cover-int', 'hold:corners', 'binding:id', 'decor:id', 'hw:id'. */

  function ownerOf(option, key) {
    const [kind, id] = key.split(':');
    if (kind === 'hold') return option.holds[id];
    if (kind === 'binding') return bindingById(option, id);
    if (kind === 'decor') return option.decoration.find(d => d.id === id);
    if (kind === 'hw') return option.hardware.find(h => h.id === id);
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
    if (key.startsWith('decor:')) return viewAt(option, ownerOf(option, key).side);
    // The proof's own label first (Exterior, else Cover, else Front), then the plain name
    const names = key === 'cover-ext' ? ['exterior', 'cover', 'front'] : ['interior', 'inside'];
    const art = artworkChoices(option);
    const match = names.map(n => art.find(c => c.name.toLowerCase() === n)).find(Boolean);
    return match ? match.value : choices.find(c => c.name.toLowerCase() === names[0]).value;
  }

  const labelName = (option, key) => (labelChoices(option).find(c => c.value === labelValue(option, key)) || {}).name || '';
  const ownerKeyOf = el => el.closest('[data-owner]').dataset.owner;

  function fillLabelSelect(select, option, key) {
    let choices = labelChoices(option);
    if (key.startsWith('decor:')) {   // Exterior, the catch-all, goes first
      const isExterior = c => c.name.toLowerCase() === 'exterior';
      choices = [{ name: 'Pick a view', value: '' }, ...choices.filter(isExterior), ...choices.filter(c => !isExterior(c))];
    }
    fillSelect(select, choices, labelValue(option, key));
  }

  /* A decoration is placed on an Artwork View. The drawing still needs the
     exact panel or spine (d.side), so a view stands for the places it shows.
     d.artwork is blank until a view is picked: then it follows d.side. */

  // Place keys a view shows, or null when its label doesn't name a side
  function viewPlaces(option, name) {
    const has = words => new RegExp('\\b(' + words + ')\\b', 'i').test(name);
    const n = option.panels.length;
    const inside = has('interior|inside'), front = has('front'), back = has('back');
    if (n === 1) {   // the side the cover material shows on is the exterior
      const bare = ['p0', 'b0'].filter((k, i) => sideOf(option, i).hold === 'none');
      if (inside) return bare.length === 1 ? ['p0', 'b0'].filter(k => k !== bare[0]) : ['b0'];
      if (front || back) return [...(front ? ['p0'] : []), ...(back ? ['b0'] : [])];
      return has('exterior|cover|outside') ? (bare.length ? bare : ['p0']) : null;
    }
    const keys = exterior => placesOf(option).filter(p => p.exterior === exterior).map(p => p.key);
    if (inside) return keys(false);
    if (front || back) return [...(front ? (option.gatefold ? ['b0', 'b2'] : ['b0']) : []), ...(back ? ['b1'] : [])];
    return has('exterior|cover|outside') ? keys(true) : null;
  }

  // The view that shows a place most closely: Front, before Exterior
  function viewAt(option, key) {
    const views = labelChoices(option).map(c => ({ value: c.value, places: viewPlaces(option, c.name) }))
      .filter(v => v.places && v.places.includes(key));
    return views.length ? views.reduce((a, b) => (b.places.length < a.places.length ? b : a)).value : '';
  }

  // Lets go of a picked view that doesn't show where the decoration is now
  function keepView(option, d) {
    const view = labelChoices(option).find(c => c.value === d.artwork);
    const places = view && viewPlaces(option, view.name);
    if (!view || !d.side || (places && !places.includes(d.side))) d.artwork = '';
  }

  // Placed on: stays put when the view shows where it already is, otherwise
  // goes on the view's first panel
  function placeOnView(option, d, value) {
    const view = labelChoices(option).find(c => c.value === value);
    if (!view) { d.artwork = d.side = ''; return; }
    d.artwork = value;
    const places = viewPlaces(option, view.name);
    if (placeOf(option, d.side) && (!places || places.includes(d.side))) return;
    putDecoration(option, d, (places || viewPlaces(option, 'Exterior'))[0]);
  }

  /* ── Components + checks ─────────────────────────────────────────── */

  const componentsOf = option => C.list(option, decorTitle, isWood);

  // blanks: also what's still empty. The cards leave those out (an empty field
  // says it), the options rail counts them.
  function ownerWarnings(option, key, blanks = true) {
    const out = [];
    const blank = text => { if (blanks) out.push(text); };
    const [kind, id] = key.split(':');
    if (kind === 'hold') {
      const t = G.holdType(id);
      if (t.insert && !G.panelsWith(option, id).every(i => G.sized(sideOf(option, i).insert))) blank('Give every panel an insert size.');
      if (t.board && C.holdSpecs(option, id, 'board').some(({ spec }) => spec.boardType === 'Wrapped Board' && !spec.boardWrap)) blank('Wrapped Board needs a board wrap.');
      if (t.features) {
        const geo = G.compute(option);
        G.panelsWith(option, id).forEach(i => featuresOn(sideOf(option, i)).forEach(f => {
          const panel = { w: geo.sides[i].panelW, h: geo.sides[i].panelH };
          const box = panel.w && panel.h && G.featureBox(C.featureShape(f), f, panel, 'right');
          if (box && !G.featureFits(box, panel)) out.push(geo.sides[i].label + ': ' + C.featureLabel(sideOf(option, i), f) + ' goes past the edge of its panel.');
        }));
      }
    }
    if (kind === 'binding') {
      const b = bindingById(option, id);
      if (!G.sized(b)) blank('Give it an insert size.');
      out.push(...C.hardwareWarnings(b));
      if (C.madeOfMaterial(b) && !b.mechanismMaterial) blank('Pick a material for the ' + C.POST_STYLES[b.postStyle].label.toLowerCase() + '.');
    }
    if (kind === 'hw') {
      const h = ownerOf(option, key);
      if (C.partsOf(h).every(p => C.isPicked(p, h))) out.push(...C.hardwareWarnings(h));
      else blank('Pick the rest of its specs.');
    }
    if (key === 'cover-ext' && componentsOf(option).some(c => c.key === 'lithoOn') && !option.lithoOn) out.push('Pick what the 4C Litho is printed on.');
    if (kind === 'decor') {
      const d = ownerOf(option, key);
      const spot = decorSpot(option, d);
      if (!placeOf(option, d.side)) blank('Pick where it goes.');
      else if (spot && !spot.fits) out.push('Goes past the edge of the ' + (/^(cover panel|spine)$/.test(spot.frame.name) ? 'cover' : spot.frame.name) + '.');
      if (placeOf(option, d.side) && !materialChoices(option, d).some(m => m.value === d.material)) {
        const on = componentsOf(option).find(c => c.key === d.material);
        blank(on ? 'Pick a material for the ' + on.fn + '.' : 'Pick the material it applies to, under Artwork View.');
      }
    }
    componentsOf(option).filter(c => c.owner === key && !c.stock && c.value && !resolveMaterial(c.value).material)
      .forEach(c => out.push(c.value + ' isn’t in the material library.'));
    return [...new Set(out)];   // the same material twice warns once
  }

  // Everything still to check on an option, for the rail
  function optionChecks(option) {
    const owners = [
      ['cover-ext', 'Exterior'], ['cover-int', 'Interior'],
      ...G.HOLDS.filter(t => !['liner', 'none'].includes(t.key) && G.panelsWith(option, t.key).length).map(t => ['hold:' + t.key, t.label]),
      ...option.bindings.map(b => ['binding:' + b.id, G.bindingType(b.type).label]),
      ...option.decoration.map(d => ['decor:' + d.id, decorTitle(option, d)]),
      ...option.hardware.map(h => ['hw:' + h.id, hardwareTitle(option, h)]),
    ];
    return [...G.compute(option).warnings, ...owners.flatMap(([key, name]) => ownerWarnings(option, key).map(t => name + ': ' + t))];
  }

  /* ── Field binding ─────────────────────────────────────────────────
     One value can have a field in several places (the drawing, Features,
     Construction, Components). fieldRef says which value a field stands
     for, so all of them read and write the same one. */

  const FIELDS = '[data-insert-input], [data-carrier-input], [data-panel-input], [data-option-input], [data-exterior-input], [data-core-input], [data-hold-input], [data-hold-spec], [data-note-input], [data-hold-switch], [data-binding-input], [data-decor-input], [data-hardware-input], [data-spec-input], [data-feature-input], [data-component-input], [data-art-input]';

  function fieldRef(el) {
    const option = current();
    const d = el.dataset;
    const near = attr => { const n = el.closest('[' + attr + ']'); return n ? n.getAttribute(attr) : null; };
    const on = (obj, key) => (obj ? { get: () => obj[key], set: v => { obj[key] = v; } } : null);
    const panel = Number(near('data-panel-index'));

    if (d.insertInput) return on(sideOf(option, panel).insert, d.insertInput);
    if (d.carrierInput) return on(sideOf(option, panel).carriers.find(c => c.id === near('data-carrier-id')), d.carrierInput);
    if (d.panelInput === 'hold') return { get: () => sideOf(option, panel).hold, set: v => setHold(option, panel, v) };
    if (d.panelInput) return on(sideOf(option, panel), d.panelInput);
    if (d.optionInput) return on(option, d.optionInput);
    if (d.exteriorInput) return on(option.exterior.find(m => m.id === near('data-exterior-id')), d.exteriorInput);
    if (d.coreInput) return on(option.panels[indexOf(el)], d.coreInput);
    if (d.holdInput) return on(option.holds[near('data-hold')], d.holdInput);
    if (d.holdSpec) {   // the card's own while it's linked, else this panel's or carrier's
      const hold = near('data-hold'), group = /^board/.test(d.holdSpec) ? 'board' : 'hold', id = near('data-carrier-id');
      if (option.holds[hold].links[group]) return on(option.holds[hold], d.holdSpec);
      const p = sideOf(option, panel);
      return on(id ? (p.carriers.find(c => c.id === id) || {}).spec : p.spec, d.holdSpec);
    }
    if ('noteInput' in d) return on(ownerOf(option, ownerKeyOf(el)).notes, near('data-note'));
    if ('holdSwitch' in d) return { get: () => near('data-hold'), set: v => switchHold(option, near('data-hold'), v) };
    if (d.bindingInput) {
      const b = bindingById(option, near('data-id'));
      return b && { get: () => b[d.bindingInput], set: v => { b[d.bindingInput] = v; if (d.bindingInput === 'hwCatalog') b.specs = {}; if (el.tagName === 'SELECT') C.settlePicks(b); } };
    }
    if (d.hardwareInput) return on(option.hardware.find(x => x.id === near('data-id')), d.hardwareInput);
    if (d.specInput) {   // on a hardware card, or an Other binding's
      const h = [...option.hardware, ...option.bindings].find(x => x.id === near('data-id'));
      return h && { get: () => h.specs[d.specInput], set: v => { h.specs[d.specInput] = v; C.settlePicks(h); } };
    }
    if (d.decorInput === 'material') {
      const own = option.decoration.find(x => x.id === near('data-id'));
      return own && { get: () => own.material, set: v => {
        own.material = v;
        own.materialPicked = !!v && v !== showingAt(option, own);
      } };
    }
    if (d.decorInput) return on(option.decoration.find(x => x.id === near('data-id')), d.decorInput);
    if (d.featureInput === 'rot') {
      const f = sideOf(option, panel).features.find(x => x.id === near('data-feature-id'));
      return f && { get: () => f.rot, set: v => { const s = G.compute(option).sides[panel]; turnSlit(f, num(v), { w: s.panelW, h: s.panelH }); } };
    }
    if (d.featureInput) return on(sideOf(option, panel).features.find(f => f.id === near('data-feature-id')), d.featureInput);
    if ('componentInput' in d) return on(componentsOf(option).find(c => c.key === near('data-component')), 'value') && {
      get: () => (componentsOf(option).find(c => c.key === near('data-component')) || {}).value,
      set: v => { componentsOf(option).find(c => c.key === near('data-component')).set(v); leadWith(option, near('data-component'), v); },
    };
    if ('artInput' in d) { const key = ownerKeyOf(el); return { get: () => labelValue(option, key), set: v => { const own = ownerOf(option, key); own.viewOn = true; if (key.startsWith('decor:')) placeOnView(option, own, v); else own.artwork = v; } }; }
    return null;
  }

  // Puts every field's current value in it, except the one being typed in
  function syncFields() {
    [...$$(FIELDS, $('[data-editor]')), ...$$(FIELDS, $('[data-mechanical]'))].forEach(el => {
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
    followLinks(option);
    option.decoration.forEach(d => settleMaterial(option, d));
    if (placing && (!showsMechanical() || FOLDED.includes(state.view) || placing.option !== option.id)) stopPlacing();

    // Job
    const { details } = state.job, detail = detailOf(state.job);
    fillSelect($('[data-job-detail]'), [{ name: details.length ? 'Pick a detail' : 'Enter a job number first', value: '' },
      ...details.map(d => ({ name: d.num + ' · ' + d.description, value: d.num }))], state.job.detailNum);
    $('[data-job-detail]').disabled = !details.length;
    $('#job-qty').readOnly = !!(detail && detail.quantity);
    Proto.fillInputs($('[data-editor]'), state);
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
    if (!viewsOf(option).includes(state.view)) state.view = 'interior';
    $$('[data-seg-proof-view]').forEach(btn => segActive(btn, state.proofView === btn.dataset.value));
    const folded = FOLDED.includes(state.view), single = option.panels.length === 1;
    setFields($('[data-mechanical-controls]'), {
      viewName: { interior: single ? 'Front' : 'Interior', exterior: single ? 'Back' : 'Exterior', front: 'Folded front', back: 'Folded back' }[state.view],
      foldLabel: folded ? 'Unfold' : 'Fold',
    });
    Proto.show($('[data-action="fold-view"]'), viewsOf(option).includes('front'));
    renderPanelEditors(option);
    renderHolds(option);
    renderBindings(option);
    renderDecoration(option);
    renderHardware(option);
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

  // Construction tab: general materials, core materials, sailcloth reveal
  function renderCore(option) {
    const labels = labelsOf(option), n = option.panels.length;
    const linked = option.links.core && n > 1, joined = generalLinked(option);
    // Linked: one row for the lot. Unlinked: one each, with the button on the first
    const linkButton = (row, on, shown) => { const btn = $('[data-action="toggle-link"]', row); fillLink(btn, on); Proto.show(btn, shown); };
    listInto($('[data-list="coreRows"]'), linked ? [{ label: C.joinNames(labels), i: 0 }] : option.panels.map((p, i) => ({ label: labels[i], i })), (row, item) => {
      row.dataset.index = item.i;
      row.dataset.panels = linked ? labels.map((l, i) => i).join(' ') : item.i;
      showFor(row, 'data-core-for', option.panels[item.i].core);
      linkButton(row, linked, n > 1 && item.i === 0);
    });
    listInto($('[data-list="exterior"]'), option.exterior.map(m => ({ ...m, label: joined ? C.joinNames([m.fn, C.linerLabel(option)].flatMap(t => t.split(/, | & /))) : m.fn })), (row, m) => {
      row.dataset.exteriorId = m.id;
      const several = option.exterior.length > 1;
      Proto.show($('[data-exterior-label]', row), !several);
      Proto.show($('[data-exterior-input="fn"]', row), several);
      Proto.show($('[data-action="remove-exterior"]', row), several);
      linkButton(row, joined, !several && !!C.linerLabel(option));
      // What it covers now, when that isn't one of the usual choices ("Sailcloth & Center")
      const where = $('[data-exterior-input="fn"]', row);
      if (![...where.options].some(o => o.value === m.fn)) where.append(new Option(m.fn, m.fn));
      // A single panel has no sailcloth to cover
      if (n === 1) $$('option', row).forEach(o => { if (/^Sailcloth/.test(o.value) && o.value !== m.fn) o.remove(); });
    });
    const reveals = option.panels.map((p, i) => ({ label: labels[i], i })).filter(x => option.panels[x.i].core === 'woodshop');
    const oneReveal = option.links.reveal && reveals.length > 1;
    listInto($('[data-list="revealRows"]'), oneReveal ? [{ label: C.joinNames(reveals.map(x => x.label)), i: reveals[0].i }] : reveals, (row, item) => {
      row.dataset.index = item.i;
      row.dataset.panels = (oneReveal ? reveals : [item]).map(x => x.i).join(' ');
      linkButton(row, oneReveal, reveals.length > 1 && item.i === reveals[0].i);
      $('[data-reveal-input]', row).value = option.panels[item.i].revealIn;
    });
  }

  // LinkButton: pressed while its row sets everything it names
  function fillLink(btn, on) {
    btn.setAttribute('aria-pressed', String(on));
    btn.title = on ? 'Linked. Click to set each one on its own' : 'Click to set them all together';
    btn.setAttribute('aria-label', btn.title);
  }

  // Artwork placement (file, size and place) isn't needed for a proof, so it's only
  // there when it's asked for. From the Prototype stage on it always shows.
  const showsPlacement = d => state.job.stage !== 'Proof' || d.placementOn;

  // CardActions + CardExtras: the note and Artwork View buttons, and the fields they add
  const NOTES = { proof: 'Proof Note', sheet: 'Construction Sheet Note', boards: 'Interior Board Sheet Note' };
  const cloneInto = (container, tpl) => { container._template = $(tpl); listInto(container, [{}]); };
  function renderCardExtras(card, option) {
    const key = card.dataset.owner, own = ownerOf(option, key), actions = $('[data-list="cardActions"]', card), extras = $('[data-list="cardExtras"]', card);
    cloneInto(actions, '#tpl-card-actions');
    cloneInto(extras, '#tpl-card-extras');
    const keys = Object.keys(NOTES).filter(k => k in own.notes), remove = $('[data-card-remove]', actions), view = $('[data-action="toggle-view"]', actions);
    remove.dataset.action = actions.dataset.removeAction;
    remove.title = actions.dataset.removeTitle;
    remove.setAttribute('aria-label', remove.title);
    $('[data-action="toggle-note-menu"]', actions).classList.toggle('active', keys.length > 0);
    view.setAttribute('aria-pressed', String(own.viewOn));
    // What's held on the panels is always inside, so its card has no Artwork View
    const hasView = !/^hold:(corners|tabs|slidePocket)$/.test(key);
    Proto.show(view, hasView);
    Proto.show($('[data-card-notes]', extras), keys.length > 0);
    Proto.show($('[data-card-view]', extras), hasView && own.viewOn);
    listInto($('[data-list="notes"]', extras), keys.map(k => ({ k, label: NOTES[k] })), (row, note) => {
      row.dataset.note = note.k;
      $('textarea', row).setAttribute('aria-label', note.label);
      const btn = $('[data-action="remove-note"]', row);
      btn.title = 'Remove ' + note.label.toLowerCase();
      btn.setAttribute('aria-label', btn.title);
    });
    const place = $('[data-action="toggle-placement"]', actions);
    Proto.show(place, key.startsWith('decor:') && state.job.stage === 'Proof');
    place.setAttribute('aria-pressed', String(!!own.placementOn));
    Proto.show($('[data-decor-applies]', extras), key.startsWith('decor:'));
    if (key.startsWith('decor:')) fillDecorChoices(card, option, own);
    else fillLabelSelect($('[data-art-input]', extras), option, key);
  }

  function closeNoteMenus(except) {
    $$('[data-note-menu]').filter(menu => menu !== except).forEach(menu => {
      $('.mcs-note-menu__panel', menu).hidden = true;
      $('[data-action="toggle-note-menu"]', menu).setAttribute('aria-expanded', 'false');
    });
  }

  // Interior features on one panel; the same one can be added again (two CC slots)
  function renderFeatures(root, panel) {
    listInto($('[data-list="features"]', root), featuresOn(panel).map(f => ({ id: f.id, name: f.name, label: C.featureLabel(panel, f) })), (row, f) => {
      row.dataset.featureId = f.id;
      const input = $('[data-feature-input]', row);
      if (input) { input.setAttribute('aria-label', f.label + ' material'); input.closest('.combobox').dataset.source = C.featureSource(f.name); Proto.show($('[data-feature-material]', row), C.featureHasMaterial(f.name)); }
      showFor(row, 'data-shape-for', C.featureShape(f));
      const own = panel.features.find(x => x.id === f.id);
      const outer = G.outerEdge(current(), G.sidesOf(current()).indexOf(panel));
      $$('[data-seg-feature]', row).forEach(btn => segActive(btn, (own.edge || outer) === btn.dataset.value));
    });
  }

  // Over the drawing: what's on each panel, and what to add to it
  function renderPanelEditors(option) {
    const labels = G.sideLabels(option);
    const n = option.panels.length;
    const folded = FOLDED.includes(state.view);   // folded views are only for looking
    Proto.show($('[data-list="panelEditors"]'), !folded);
    listInto($('[data-list="panelEditors"]'), viewOrder(option), (box, side, i) => {
      const p = sideOf(option, side);
      box.dataset.panelIndex = side;
      const select = $('[data-panel-input="hold"]', box);
      select.setAttribute('aria-label', labels[side] + ': what’s on it');
      // The empty choice says what shows with nothing on the panel; picking it
      // takes off whatever is there. A single wrapped panel can swap its sides.
      const bare = option.panels[side % n].core === 'woodshop';
      const swaps = n === 1 && !bare;
      const empty = G.holdsSomething(p) ? emptyHold(option, side) : p.hold;
      ['liner', 'none'].forEach(k => {
        const choice = $('[value="' + k + '"]', select);
        if (k !== empty && !swaps) choice.remove();
        else choice.textContent = n > 1 && k === 'none' ? '+ Add to exterior' : bare ? 'Bare' : k === 'liner' ? 'Liner' : 'Exterior wrap';
      });
      select.classList.toggle('is-quiet', n > 1 && side >= n && !G.holdsSomething(p));
      const add = $('[data-add-to-panel]', box);
      add.setAttribute('aria-label', labels[side] + ': add a decoration' + (G.holdType(p.hold).features ? ' or feature' : ''));
      if (G.holdType(p.hold).features) add.options[0].textContent = '+ Add decoration or feature';
      else $('[data-add-features]', add).remove();
    });
  }

  // One card per type in use: insert types under Binding, the rest under Interior features
  function renderHolds(option) {
    const labels = G.sideLabels(option);
    const free = freePanels(option).length;
    $$('[data-action="add-hold"]').forEach(btn => { 
      const hold = btn.dataset.hold;
      const mixes = G.holdType(hold).board && G.panelsWith(option, hold === 'corners' ? 'tabs' : 'corners').length;
      btn.disabled = !free || !!mixes || !!G.panelsWith(option, hold).length;
    });
    const tpl = $('#tpl-hold-card');
    [['bindingHolds', t => t.insert], ['interiorHolds', t => !!t.features]].forEach(([list, wanted]) => {
      const container = $('[data-list="' + list + '"]');
      container._template = tpl;
      listInto(container, G.HOLDS.filter(t => wanted(t) && G.panelsWith(option, t.key).length), (card, t) => {
        card.dataset.hold = t.key;
        card.dataset.owner = 'hold:' + t.key;
        const pocket = t.key === 'slidePocket';
        setFields(card, { title: t.label, widthLabel: pocket ? 'Folded width' : 'Width', heightLabel: pocket ? 'Folded height' : 'Height' });
        const panels = G.panelsWith(option, t.key).map(i => ({ i, label: labels[i] }));
        listInto($('[data-list="coveringRows"]', card), t.insert ? [] : panels, (row, { i }) => {
          row.dataset.panelIndex = i;
          renderFeatures(row, sideOf(option, i));
        });
        listInto($('[data-list="freePanels"]', card), freePanels(option).map(i => ({ name: '+ ' + labels[i], i })), (btn, { i }) => { btn.dataset.panelIndex = i; });
        showFor(card, 'data-hold-for', t.key);
        if (t.insert) renderLinkGroups(card, option, t);
        renderCardExtras(card, option);
      });
    });
  }

  function rowWithCarriers(option, i) {
    const n = sideOf(option, i).carriers.reduce((sum, c) => sum + Math.ceil(num(c.count) / INSERTS_PER_CARRIER), 0);
    return rowName(option, i) + (n ? ' & ' + n + (n === 1 ? ' carrier' : ' carriers') : '');
  }

  // Corners, tabs and slide pockets. rows: [{ names, i, carrier }], one while a group is linked
  function renderLinkGroups(card, option, t) {
    const on = G.panelsWith(option, t.key), h = option.holds[t.key];
    const carriers = on.flatMap(i => sideOf(option, i).carriers.map(carrier => ({ i, carrier })));
    const group = (name, list, each, singles, linkedNames) => {
      const box = $('[data-link-group="' + name + '"]', card), linked = isLinked(option, t.key, name);
      const rows = linked && singles.length ? [{ ...singles[0], names: linkedNames }] : singles;
      const head = $('.mcs-link-row--head [data-action="toggle-link"]', box);
      fillLink(head, linked);
      head.classList.toggle('is-off', linked || !canLink(option, name));   // keeps its space
      listInto($('[data-list="' + list + '"]', box), rows, (row, item) => {
        row.dataset.panelIndex = item.i;
        row.dataset.sides = (linked ? singles : [item]).map(x => x.i).join(' ');
        if (item.carrier) row.dataset.carrierId = item.carrier.id;
        const names = $('[data-list="names"]', row);
        names.classList.toggle('is-list', item.names.length > 1);
        listInto(names, item.names.map(label => ({ name: label })));
        const link = $('[data-action="toggle-link"]', row);
        fillLink(link, true);
        Proto.show(link, linked);
        if (each) each(row, item, linked);
      });
    };
    const removable = action => (row, item, linked) => Proto.show($('[data-action="' + action + '"]', row), !linked);
    const panelRows = on.map(i => ({ i, names: [rowName(option, i)] }));
    const panelNames = panelRows.map(r => r.names[0]);

    group('insert', 'insertRows', (row, item, linked) => {
      removable('remove-panel-hold')(row, item, linked);
      Proto.show($('[data-row-add-carrier]', row), t.board && !linked && !sideOf(option, item.i).carriers.length);
    }, panelRows, panelNames);
    const insertLinked = isLinked(option, t.key, 'insert');
    // Linked: adds one to every panel without one
    Proto.show($('[data-add-carriers]', card), t.board && insertLinked && (!carriers.length || (!isLinked(option, t.key, 'carriers') && carriers.length < on.length)));
    listInto($('[data-list="unusedPanels"]', card), insertLinked ? [] : freePanels(option).map(i => ({ name: '+ ' + rowName(option, i), i })), (btn, { i }) => { btn.dataset.panelIndex = i; });
    Proto.show($('[data-link-group="carriers"]', card), t.board && carriers.length > 0);
    if (!t.board) return;

    const carrierRows = carriers.map(c => ({ ...c, names: [rowName(option, c.i)] }));
    group('carriers', 'carrierRows', removable('remove-carrier'), carrierRows, [...new Set(carrierRows.map(c => c.names[0]))]);

    // Corners and tabs are on the carriers too: "Interior Back & 1 carrier"
    group('hold', 'holdSpecRows', null,
      on.flatMap(i => [{ i, names: [rowName(option, i)] }, ...sideOf(option, i).carriers.map(carrier => ({ i, carrier, names: [rowName(option, i) + ' carrier'] }))]),
      on.map(i => rowWithCarriers(option, i)));
    group('board', 'boardSpecRows', (row, item, linked) => {
      $('[data-hold-spec="boardWrap"]', row).disabled = (linked ? h : sideOf(option, item.i).spec).boardType !== 'Wrapped Board';
    }, panelRows, panelNames);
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
      $$('[data-show-mechanism]', card).forEach(el => Proto.show(el, C.madeOfMaterial(b)));
      if (C.madeOfMaterial(b)) setFields(card, { mechanismLabel: b.postStyle === 'bracket' ? 'Bracket material' : 'Mechanism material' });
      $$('[data-seg-binding]', card).forEach(btn => segActive(btn, b[btn.dataset.segBinding] === btn.dataset.value));
      $$('[data-show-flat]', card).forEach(el => Proto.show(el, folded && b.customFlat));
      setFields(card, { flatText: flatText(b.customFlat) });
      $('[data-fold-select]', card).dataset.foldSelect = b.fold;
      $$('[data-show-hardware]', card).forEach(el => Proto.show(el, b.type === 'other' && b.hwOn));
      $$('[data-show-add-hardware]', card).forEach(el => Proto.show(el, b.type === 'other' && !b.hwOn));
      $$('[data-show-custom]', card).forEach(el => Proto.show(el, C.isCustom(b)));
      const parts = C.partsOf(b);
      Proto.show($('[data-show-eyelets]', card), parts.some(p => p.key === 'eyelets'));
      $$('[data-eyelet-count]', card).forEach(btn => segActive(btn, Number(btn.dataset.eyeletCount) === b.eyeletCount));
      const custom = $('[data-eyelet-custom]', card);
      const isCustomCount = b.eyeletCount !== 2 && b.eyeletCount !== 4;
      custom.value = isCustomCount ? b.eyeletCount : '';
      custom.classList.toggle('active', isCustomCount);
      fillSelect($('[data-hw-catalog]', card), [{ name: 'None', value: '' }, ...C.OTHER_CATALOGS], b.hwCatalog);
      renderSpecs(card, b);
      // Each pick only lists what exists with the picks before it
      $$('[data-part]', card).forEach(select => {
        const part = parts.find(p => p.key === select.dataset.part);
        const field = select.dataset.bindingInput, options = part ? C.pickOptions(part, b, field) : [];
        fillSelect(select, field === 'ringType' ? options.map(v => ({ name: v.replace(' ', '-'), value: v })) : [{ name: 'Pick one', value: '' }, ...options], b[field]);
      });
      renderCardExtras(card, option);
    });
  }
  const flatText = on => (on ? 'Remove Custom Flat Size' : '+ Add Custom Flat Size');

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
        listInto(body, f.rows.map(c => ({ ...c, where: c.where && '(' + c.where + ')', countText: c.count ? '× ' + c.count : '' })), (row, c) => {
          row.dataset.component = c.key;
          showFor(row, 'data-component-kind', c.kind);
          $$('[data-component-input]', row).forEach(el => el.setAttribute('aria-label', c.fn + (c.where ? ' ' + c.where : '')));
          $('.combobox', row).dataset.source = c.source || 'materials';
          if (c.options) fillSelect($('select', row), [...(c.kind === 'hardware' ? [{ name: 'Not set', value: '' }] : []), ...c.options], c.value);
        });
        // After the rows: filling a list clears every generated element in it
        fillLabelSelect($('[data-art-input]', head), option, f.owner);
      });
    });
  }

  function fillDecorChoices(card, option, d) {
    fillLabelSelect($('[data-art-input]', card), option, 'decor:' + d.id);
    // Placed on a panel whose material isn't filled in yet: still say which one
    const choices = materialChoices(option, d);
    const unnamed = !choices.some(c => c.value === d.material) && componentsOf(option).find(c => c.key === d.material);
    if (unnamed) choices.unshift({ name: unnamed.fn + ': no material yet', value: unnamed.key });
    fillSelect($('[data-decor-input="material"]', card), [{ name: 'Pick a material', value: '' }, ...choices], d.material);
  }

  function renderDecoration(option) {
    listInto($('[data-list="decoration"]'), option.decoration, (card, d) => {
      card.dataset.id = d.id;
      card.dataset.owner = 'decor:' + d.id;
      setFields(card, { title: decorTitle(option, d) });
      renderCardExtras(card, option);
      Proto.show($('[data-artwork-placement]', card), showsPlacement(d));
      renderArtFile(card, option, d);
      $$('[data-seg-decor]', card).forEach(btn => segActive(btn, d[btn.dataset.segDecor] === btn.dataset.value));
      $$('[data-decor-for]', card).forEach(el => Proto.show(el, el.dataset.decorFor.split(' ').includes(d.type)));
      // A follow-up field shows once its choice is made ("die=Existing", or just "backing")
      $$('[data-decor-when]', card).forEach(el => {
        const [key, value] = el.dataset.decorWhen.split('=');
        Proto.show(el, value ? d[key] === value : !!d[key]);
      });
    });
  }

  // One select per spec. Each only lists what exists with the picks before it.
  function renderSpecs(card, h) {
    listInto($('[data-list="specs"]', card), C.specFields(h).map(f => ({ ...f, label: capital(f.name.toLowerCase()) })), (group, f, i) => {
      const select = $('select', group);
      select.dataset.specInput = f.name;
      select.id = 'mcs-spec-' + h.id + '-' + i;
      $('label', group).htmlFor = select.id;
      fillSelect(select, [{ name: 'Pick one', value: '' }, ...f.options], h.specs[f.name]);
    });
  }

  const hardwareTitle = (option, h) => {
    if (h.name) return h.name;
    const same = option.hardware.filter(x => x.hwCatalog === h.hwCatalog);
    return h.hwCatalog + (same.length > 1 ? ' ' + (same.indexOf(h) + 1) : '');
  };

  // Hardware that isn't part of a binding: a button and a card per catalog
  function renderHardware(option) {
    listInto($('[data-list="hardwareTypes"]'), C.hardwareCatalogs().map(type => ({ type, label: '+ ' + (type === C.CUSTOM_CATALOG ? 'Custom' : type) })), (btn, t) => { btn.dataset.type = t.type; });
    listInto($('[data-list="hardware"]'), option.hardware, (card, h) => {
      card.dataset.id = h.id;
      card.dataset.owner = 'hw:' + h.id;
      setFields(card, { title: hardwareTitle(option, h) });
      renderSpecs(card, h);
      const custom = h.hwCatalog === C.CUSTOM_CATALOG;
      showFor(card, 'data-hardware-for', custom ? 'custom' : 'catalog');
      Proto.show($('[data-show-custom]', card), !custom && C.isCustom(h));
      renderCardExtras(card, option);
    });
  }

  /* ── Derived render (values only — safe while typing) ──────────────── */

  const SAVE_SETS = {
    Proof: { label: 'Save proof', outputs: ['proof'] },
    Prototype: { label: 'Save prototype set', outputs: ['sheet', 'art'] },
    Production: { label: 'Save production set', outputs: ['sheet', 'boards', 'art'] },
  };

  const showsMechanical = () => state.job.stage === 'Proof' && state.proofView === 'mechanical';

  function renderDerived() {
    const option = current();
    followLinks(option);
    $$('[data-list="coreRows"] > [data-index]').forEach(row => {
      const p = option.panels[Number(row.dataset.index)];
      Proto.show($('[data-core-input="woodFinish"]', row).closest('.combobox'), !!p && p.core === 'woodshop' && isWood(p.coreMaterial));
    });
    option.decoration.forEach(d => {
      settleMaterial(option, d);
      // A file added before the panels had sizes is placed once its artboard matches
      if (d.art && d.art.waiting && (hasPlace(d) || artSpot(option, d))) {
        if (!hasPlace(d)) useArt(option, d);
        d.art.waiting = false;
      }
    });
    const geo = G.compute(option);
    const reasons = nonStandardReasons(option, geo);
    const flags = {
      isNonStandard: reasons.length > 0, isStandard: !reasons.length,
      hasReveal: option.panels.length > 1 && option.panels.some(p => p.core === 'woodshop'),
      placing: !!placing, notPlacing: !placing,
      proofStage: state.job.stage === 'Proof', mechanical: showsMechanical(), pages: !showsMechanical(),
      ownLiner: !!C.linerLabel(option) && !generalLinked(option), ownCenter: C.needsBoth(option) && !generalLinked(option),
      folds: option.panels.length > 1, coverFlat: option.panels.length > 1 && option.coverFlat,
      hasOptions: state.options.length > 1,
      hasLitho: componentsOf(option).some(c => c.key === 'lithoOn'),
    };
    $$('[data-show]').forEach(el => Proto.show(el, flags[el.dataset.show]));
    setFields($('.mcs-bar'), { saveLabel: SAVE_SETS[state.job.stage].label });
    setFields(document, { libraryStatus: /loading|live/i.test(lib.status) ? '' : lib.status, configurationReasons: reasons.join(', '), linerLabel: C.needsBoth(option) ? 'Liner' : C.linerLabel(option), deleteLabel: 'Delete option ' + (state.selected + 1) });

    renderTier(option);
    renderRail();

    renderCoverSize(option, geo);

    // Mechanical
    renderSizeEditor(option, geo);
    listInto($('[data-list="warnings"]'), geo.warnings.map(text => ({ text })));

    renderCards(option, geo);
    syncFields();
    fillPanelSizes(geo);
    const cord = geo.panels.map(p => p.binding).find(Boolean);
    setFields(document, {
      sizesFrom: cord ? 'Boards are sized for the ' + G.bindingType(cord.type).label.toLowerCase() + '’s ' + G.formatSize(num(cord.w), num(cord.h)) + (G.isFolded(cord) ? ' folded' : '') + ' insert until you type your own.'
        : 'Sizes come from what’s on the panels until you type your own.',
      placingHelp: placing ? 'Drag on the cover to draw the ' + DECOR_TYPES[placing.type].toLowerCase() + '.' : '',
    });

    // Page color (on the preview)
    $('[data-page-style-current]').dataset.pageStyle = state.job.pageStyle;
    $$('[data-page-style-input]').forEach(radio => { radio.checked = radio.value === state.job.pageStyle; });

    renderPreview();
  }

  // CoverSize: shows the calculated size until one is typed, like the drawing's fields
  function renderCoverSize(option, geo) {
    const size = G.foldedSize(geo), folds = option.panels.length > 1;
    $$('[data-cover-input]').forEach(input => {
      if (input !== document.activeElement) input.value = inchValue(size[input.dataset.coverInput]);
      const invalid = input.dataset.coverInput === 'h' ? geo.tooShort : geo.panels.some(p => p.tooNarrow);
      input.classList.toggle('is-invalid', invalid);
      input.setAttribute('aria-invalid', String(invalid));
    });
    $('#mcs-cover-fold').closest('[data-fold-select]').dataset.foldSelect = option.coverFold;
    setFields($('[data-editor]'), {
      coverWidthLabel: folds ? 'Folded Cover Width' : 'Cover Width', coverHeightLabel: folds ? 'Folded Cover Height' : 'Cover Height',
      coverFlatText: flatText(option.coverFlat),
    });
  }

  /* Lead time tier: what this tool knows for the lead time calculator's rules */
  function tierFacts(option) {
    const materialOf = name => (name ? (resolveMaterial(name) || {}).material : '');
    const list = componentsOf(option).filter(c => c.kind === 'material' && c.value);
    const metal = list.filter(c => materialOf(c.value) === 'Metal');
    const isTipIn = c => c.key.endsWith(':backingMaterial') && c.fn === 'Tip-In';
    const decorated = (...types) => option.decoration.filter(d => types.includes(d.type));
    const typesOf = decor => [...new Set(decor.map(d => DECOR_TYPES[d.type]))];
    // Standard is Regular Black, at the Standard size (pockets have no size to pick)
    const isBlack = name => /^(regular black)?$/i.test((name || '').trim());
    const panelsOf = sides => new Set(sides.map(i => i % option.panels.length)).size;
    const holds = G.HOLDS.filter(t => t.board && G.panelsWith(option, t.key).length).map(t => {
      return { label: t.label, panels: panelsOf(G.panelsWith(option, t.key)), standard: C.holdSpecs(option, t.key, 'hold').every(({ spec }) => isBlack(spec.holdWrap) && /^(standard)?$/i.test(spec.holdSize.trim())) };
    });
    const pockets = [
      ...(G.panelsWith(option, 'slidePocket').length ? [option.holds.slidePocket.material] : []),
      ...G.sidesOf(option).flatMap(featuresOn).filter(f => / Pocket$/.test(f.name)).map(f => f.material),
    ];
    if (pockets.length) holds.push({ label: 'Pockets', panels: 0, standard: pockets.every(isBlack) });
    return {
      quantity: num(state.job.quantity),
      woodshop: [
        // A metal component goes to the Metal Shop instead
        ...(option.panels.some(p => p.core === 'woodshop' && materialOf(p.coreMaterial) !== 'Metal') ? ['Woodshop component'] : []),
        ...typesOf(decorated('laser')),
      ],
      metal: [...(metal.some(c => !isTipIn(c)) ? ['Metal material'] : []), ...typesOf(decorated('emboss'))],
      tipIn: metal.some(isTipIn),
      flatbed: typesOf(decorated('colorprint')),
      offset: list.some(c => /^4c litho$/i.test(c.value.trim())),
      sewing: decorated('sewing').length > 0,
      printed: [...new Set(list.filter(c => materialOf(c.value) === 'Printed').map(c => 'Printed ' + c.fn.toLowerCase()))],
      holds,
    };
  }

  const TIER_PILLS = { 1: 'pill-success', 2: 'pill-info', 3: 'pill-warning', 4: 'pill-error' };
  function renderTier(option) {
    const facts = tierFacts(option);
    const result = window.LeadTimeTier.estimate(facts);
    const known = facts.quantity > 0;   // most of the tier is the quantity
    $$('[data-tier-pill]').forEach(pill => Object.entries(TIER_PILLS).forEach(([tier, cls]) => pill.classList.toggle(cls, known && Number(tier) === result.tier)));
    setFields($('.mcs-workspace'), {
      tierLabel: known ? result.label + ' · ' + result.name : 'Tier: needs a quantity',
      tierDays: !known ? '' : result.days ? result.days + ' work days' : 'Work days to be determined',
    });
    listInto($('[data-list="tierReasons"]'), (result.reasons.length || !known ? result.reasons : ['Nothing here raises it above Tier 1']).map(text => ({ text })));
    listInto($('[data-list="tierQuestions"]'), result.questions.map(text => ({ text })));
  }

  // Wrapped and Lexide panels: their size. Calculated from the board until it's typed.
  function fillPanelSizes(geo) {
    $$('[data-covering-input]').forEach(el => {
      const gp = geo.sides[Number(el.closest('[data-panel-index]').dataset.panelIndex)];
      if (!gp || !gp.covering) return;
      const isWidth = el.dataset.coveringInput === 'w';
      if (el !== document.activeElement) el.value = inchValue(isWidth ? gp.panelW : gp.panelH);
    });
    // A pocket's height until one is typed
    $$('[data-feature-input="h"], [data-feature-input="low"]').forEach(el => {
      const side = Number(el.closest('[data-panel-index]').dataset.panelIndex), gp = geo.sides[side];
      const f = sideOf(current(), side).features.find(x => x.id === el.closest('[data-feature-id]').dataset.featureId);
      const box = f && gp.panelW && G.featureBox(C.featureShape(f), f, { w: gp.panelW, h: gp.panelH }, 'right');
      el.placeholder = box && box.high ? inchValue(el.dataset.featureInput === 'h' ? box.high : box.low) : '';
    });
    $$('[data-action="reset-panel-size"]').forEach(btn => {
      const gp = geo.sides[Number(btn.closest('[data-panel-index]').dataset.panelIndex)];
      Proto.show(btn, !!gp && !!(gp.sizeW || gp.sizeH));
    });
  }

  // Cards: warnings, and names that follow what's typed elsewhere
  function renderCards(option, geo) {
    $$('[data-mcs-tab-panel="construction"] [data-owner]').forEach(card => {
      const key = card.dataset.owner;
      const warnings = $('[data-list="ownerWarnings"]', card);
      if (warnings) listInto(warnings, ownerWarnings(option, key, false).map(text => ({ text })));
      const hold = key.startsWith('hold:') && key.split(':')[1];
      if (hold && G.holdType(hold).board && isLinked(option, hold, 'hold')) {   // its carrier count follows the inserts
        const on = G.panelsWith(option, hold);
        $$('[data-list="holdSpecRows"] .mcs-panel-row__label', card).forEach((el, k) => { el.textContent = rowWithCarriers(option, on[k]); });
      }
    });
    // Names in the decoration pickers follow what's typed elsewhere
    $$('[data-decor-card]').forEach(card => {
      const d = ownerOf(option, card.dataset.owner);
      if (!card.contains(document.activeElement)) fillDecorChoices(card, option, d);
      renderArtFile(card, option, d);
      // Color Print and custom decorations can have nothing else to fill in
      const body = $('.mcs-binding-card__body', card);
      body.hidden = [...body.children].every(el => el.hidden || (el.matches('.mcs-card-extras') && [...el.children].every(x => x.hidden)) || (el.matches('.mcs-warning-list') && !$('li', el)));
      setFields(card, { sideLabel: 'From ' + edgeAt(option, placeOf(option, d.side)) });
    });
  }

  // "front panel" rather than "cover panel": Placed on may only say Exterior or Interior
  function frameName(option, d, frame) {
    const n = option.panels.length, side = placeOf(option, d.side).side;
    if (frame.name !== 'cover panel' || n === 1) return frame.name;
    const name = labelsOf(option)[side % n].toLowerCase();
    return name + (/flap|panel/.test(name) ? '' : ' panel');
  }

  /* ── SizeEditor: the drawing with editable widths and height ─────── */

  // A decoration keeps its side by name, 'p1' (interior) or 'b1' (exterior), since
  // side numbers move when the panel count changes
  const sideKey = (option, i) => (i < option.panels.length ? 'p' + i : 'b' + (i - option.panels.length));

  // Everywhere a decoration can go: { key, label, exterior, side | spine }. Spines
  // are keyed by the panel before them, 'ps0' (interior) or 'bs0' (exterior).
  function placesOf(option) {
    const n = option.panels.length, names = labelsOf(option).map(l => l.toLowerCase());
    const spines = exterior => names.slice(1).map((name, i) => ({
      key: (exterior ? 'bs' : 'ps') + i, spine: i, exterior,
      label: 'Spine' + (n > 2 ? ', ' + names[i] + ' to ' + name : '') + (exterior ? ' (exterior)' : ''),
    }));
    return [...G.sideLabels(option).map((label, side) => ({ key: sideKey(option, side), side, exterior: side >= n, label })), ...spines(false), ...spines(true)];
  }
  // Decorations are measured in from the edge away from the spine, where a ruler
  // reaches: the right on a front cover, the left on its back. On a spine it's the cover's
  // right edge (beyond: how far the spine is from it).
  const edgeAt = (option, place) => (!place || place.side === undefined ? 'right' : G.outerEdge(option, place.side));
  // How far in from that edge something is; x and w in inches on the whole cover
  const inFrom = (frame, x, w) => (frame.edge === 'left' ? x - frame.x : frame.x + frame.w + (frame.beyond || 0) - x - w);

  const placeOf = (option, key) => placesOf(option).find(p => p.key === key);

  // What shows on a spine: the exterior's own row for it, or the center or liner
  const spineRow = option => option.exterior.find(m => !['Front', 'Back', 'Front & Back'].includes(m.fn)) || option.exterior[0];
  function materialOnSpine(option, place) {
    if (place.exterior) { const own = spineRow(option); return own ? 'ext:' + own.id : ''; }
    const piece = G.linerPieces(option).find(p => p.from <= place.spine && p.to > place.spine);
    return piece && piece.name === 'Center' && option.center ? 'center' : 'liner';
  }

  /* The drawing's areas, in inches, as one view shows them: each panel and each
     spine. on: the wrapped or Lexide panel on it, which what's placed there
     is measured from. */
  function areasOf(option, geo) {
    const exterior = geo.panels[0].side >= option.panels.length;
    const out = geo.panels.map(gp => ({
      key: sideKey(option, gp.side), x: gp.x, y: 0, w: gp.boardW, h: geo.boardH, edge: G.outerEdge(option, gp.side), name: 'cover panel',
      on: gp.covering ? { ...partRect(gp, geo.boardH), edge: G.outerEdge(option, gp.side), name: G.holdType(gp.hold).label.toLowerCase().replace('lexide', 'Lexide') } : null,
    }));
    if (geo.gap) geo.panels.slice(1).forEach((gp, i) => {
      const before = geo.panels[i];
      out.push({ key: (exterior ? 'bs' : 'ps') + Math.min(before.panel, gp.panel), x: before.x + before.boardW, y: 0, w: geo.gap, h: geo.boardH, edge: 'right', beyond: geo.panels.slice(i + 1).reduce((sum, p) => sum + p.boardW, 0) + geo.gap * (geo.panels.length - i - 2), name: 'spine', on: null });
    });
    return out;
  }
  // What a decoration measures from: the panel it's on, or the wrapped or Lexide
  // panel there, unless it goes on the material around that
  function frameOf(areas, d) {
    const area = areas.find(a => a.key === d.side);
    return area && area.on && !/^(ext|core|liner|center)(:|$)/.test(d.material) ? area.on : area;
  }
  const coverOf = areas => ({ x: 0, y: 0, w: Math.max(...areas.map(a => a.x + a.w)), h: areas[0].h });
  const fitsIn = (box, area) => box.x >= area.x - 1e-3 && box.y >= area.y - 1e-3 && box.x + box.w <= area.x + area.w + 1e-3 && box.y + box.h <= area.y + area.h + 1e-3;

  // Where a decoration's box is: { frame, box (on the whole cover), crosses, fits },
  // or null without a size or a place
  function decorSpot(option, d) {
    const place = placeOf(option, d.side);
    if (!place || !(hasBox(d) || hasPlace(d))) return null;
    const geo = viewGeometry(option, G.compute(option), place.exterior ? 'exterior' : 'interior');
    if (!geo.boardH || !geo.panels.every(p => p.boardW)) return { frame: { name: place.side === undefined ? 'spine' : 'cover panel', edge: edgeAt(option, place) }, fits: true };
    const areas = areasOf(option, geo), frame = frameOf(areas, d), rel = boxOf(d, frame);
    if (!hasBox(d)) return { frame, fits: true };   // where it is, but not how big
    const box = { ...rel, x: frame.x + rel.x, y: frame.y + rel.y };
    const spine = a => a.name === 'spine' && box.x < a.x + a.w - 1e-3 && box.x + box.w > a.x + 1e-3 && !(box.x >= a.x - 1e-3 && box.x + box.w <= a.x + a.w + 1e-3);
    return { frame, box, crosses: areas.some(spine), fits: fitsIn(box, areas.some(a => a.on === frame) ? frame : coverOf(areas)) };
  }

  // What you'd be decorating there: the material showing on that side
  function materialOn(option, i) {
    const n = option.panels.length;
    const side = sideOf(option, i), p = option.panels[i % n];
    const t = G.holdType(side.hold);
    if (side.hold === 'wrapped') return i < n ? 'panel:' + i : 'back:' + (i - n);
    if (side.hold === 'lexide') return 'hold:lexide:panel';
    if (side.hold === 'slidePocket') return 'hold:slidePocket:material';
    if (t.board) return 'hold:' + side.hold + ':boardWrap' + (option.holds[side.hold].links.board ? '' : ':' + i);
    if (p.core === 'woodshop') return 'core:' + (i % n);
    if (side.hold === 'liner') return 'liner';
    const own = exteriorRow(option, i % n, i);
    return own ? 'ext:' + own.id : '';
  }

  function putDecoration(option, d, key) {
    d.side = key;
    d.materialPicked = false;
    keepView(option, d);
    settleMaterial(option, d);
  }

  /* Applies to is worked out from the place: the material showing there. It
     only has to be picked when there's more than one (materialsAt). */
  function showingAt(option, d) {
    const place = placeOf(option, d.side);
    if (!place) return '';
    const key = place.side === undefined ? materialOnSpine(option, place) : materialOn(option, place.side);
    return componentsOf(option).some(c => c.key === key) ? key : '';
  }

  // Follows what's showing until someone picks another material (d.materialPicked)
  function settleMaterial(option, d) {
    if (d.materialPicked && componentsOf(option).some(c => c.key === d.material)) return;
    d.materialPicked = false;
    d.material = showingAt(option, d);
  }

  // Every material a decoration could be on there: what's showing, what's
  // around a wrapped or Lexide panel, and another decoration's underlay or backing
  function materialsAt(option, d) {
    const place = placeOf(option, d.side), n = option.panels.length;
    if (!place) return [];
    const keys = [showingAt(option, d)];
    if (place.side !== undefined && G.holdType(sideOf(option, place.side).hold).features) {
      const cover = exteriorRow(option, place.side % n, place.side);
      keys.push(place.side >= n ? (cover ? 'ext:' + cover.id : '') : option.center ? 'center' : 'liner');
    }
    option.decoration.filter(x => x.id !== d.id && x.side === d.side).forEach(x => keys.push('decor:' + x.id + ':underlay', 'decor:' + x.id + ':backingMaterial'));
    return componentsOf(option).filter(c => keys.includes(c.key) && (c.value || !c.key.startsWith('decor:')));
  }

  // Side numbers in the order the drawing shows them. Flipped, the cover is
  // seen from behind, so its panels run the other way.
  // Folded views: two panels, three (the right one folds in first, so the left
  // is the front), or a gatefold
  const FOLDED = ['front', 'back'];
  const viewsOf = option => ['interior', 'exterior', ...([2, 3].includes(option.panels.length) ? FOLDED : [])];
  function viewOrder(option, view = state.view) {
    const n = option.panels.length;
    const order = option.panels.map((p, i) => i);
    if (view === 'front') return option.gatefold ? [n, n + 2] : [n];     // closed flaps meet in the middle
    if (view === 'back') return [n + 1];   // the back of two panels, the center of three
    return view === 'exterior' ? order.reverse().map(i => n + i) : order;
  }

  // The geometry as one view shows it: panels in drawing order
  function viewGeometry(option, geo, view = state.view) {
    const n = option.panels.length;
    let x = 0;
    const gap = FOLDED.includes(view) ? 0 : geo.gap;
    const panels = viewOrder(option, view).map(side => {
      const { typedW, calcW, boardW, tooNarrow } = geo.panels[side % n];
      const p = { ...geo.sides[side], typedW, calcW, boardW, tooNarrow, side, panel: side % n, x };
      // Edges that meet the spine: the sailcloth laps onto these. From behind they swap.
      const [before, after] = [side % n > 0, side % n < n - 1];
      Object.assign(p, side < n ? { spineLeft: before, spineRight: after } : { spineLeft: after, spineRight: before });
      x += boardW + gap;
      return p;
    });
    return { ...geo, panels, gap };
  }

  const inchValue = n => (n ? String(Number(n.toFixed(4))) : '');

  function renderSizeEditor(option, flat) {
    const geo = viewGeometry(option, flat);
    const canvas = $('[data-size-drawing]');
    canvas.classList.toggle('is-placing', !!placing);
    const mechanical = $('[data-mechanical]');
    if (!mechanical.clientWidth) return;   // not showing; drawn when it does
    // As big as the preview allows, beside the height field and above the controls
    const pad = 2 * parseFloat(getComputedStyle(mechanical).paddingLeft);
    const room = {
      w: mechanical.clientWidth - pad - HEIGHT_FIELD,
      h: Math.max(EDITOR_MIN_HEIGHT, Math.min(EDITOR_MAX_HEIGHT, mechanical.clientHeight - pad - $('[data-mechanical-controls]').offsetHeight - EDITOR_FIELDS)),
    };
    $('[data-size-editor]').style.setProperty('--drawing-room', room.h + 'px');   // dynamic value
    const { drawing, panelWidths, gapWidth, frame } = buildEditorDrawing(option, geo, room);
    canvas.replaceChildren(drawing);
    drawingFrame = frame;
    $('[data-size-editor]').style.setProperty('--drawing-left', frame.left + 'px');   // dynamic value

    // One panel editor over each panel
    const editors = $('[data-list="panelEditors"]');
    editors.style.setProperty('--gap-w', gapWidth + 'px');   // dynamic value
    $$('.mcs-panel-editor', editors).forEach((box, i) => {
      if (geo.panels[i]) box.style.setProperty('--panel-w', panelWidths[i] + 'px');   // dynamic value
    });

    const row = $('[data-list="panelWidths"]');
    row.style.setProperty('--gap-w', gapWidth + 'px');   // dynamic value
    // Rebuild the fields only when the panel count changes, so focus survives
    if ($$('[data-size-field]', row).length !== geo.panels.length) {
      listInto(row, geo.panels, (field, gp, i) => {
        $('input', field).id = 'mcs-size-width-' + i;
        $('label', field).htmlFor = 'mcs-size-width-' + i;
      });
    }
    $$('[data-size-field]', row).forEach((field, i) => {
      const gp = geo.panels[i];
      const label = geo.labels[gp.panel];
      field.dataset.index = gp.panel;
      field.style.setProperty('--panel-w', panelWidths[i] + 'px');   // dynamic value
      setFields(field, { label });
      $('input', field).setAttribute('aria-label', label + ' width');
      fillSizeField(field, { value: gp.boardW, calc: gp.calcW, typed: !!gp.typedW, invalid: gp.tooNarrow });
    });
    fillSizeField($('[data-size-field="height"]'), { value: geo.boardH, calc: geo.calcH, typed: geo.typedH, invalid: geo.tooShort });
  }

  // The exterior material on a panel: one just for that panel, or the one that covers the rest
  function exteriorRow(option, panel, side) {
    const where = option.panels.length === 1 ? (side ? 'Back' : 'Front') : labelsOf(option)[panel];
    return option.exterior.find(m => m.fn === where) || option.exterior.find(m => m.fn !== 'Front' && m.fn !== 'Back');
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

  /* One panel's inserts, by size: [{ size, inserts, carriers }]. The panel's own
     comes first and counts the carriers of that size. A carrier holds two. */
  const INSERTS_PER_CARRIER = 2, MAX_CARRIERS = 3;   // on one panel
  function insertSizes(gp) {
    const own = G.formatSize(gp.insertW, gp.insertH);
    const sizes = new Map([[own, { size: own, inserts: 1, carriers: 0 }]]);
    gp.carriers.forEach(c => {
      const size = G.formatSize(num(c.w), num(c.h)), n = num(c.count);
      if (!sizes.has(size)) sizes.set(size, { size, inserts: 0, carriers: 0 });
      sizes.get(size).inserts += n;
      sizes.get(size).carriers += Math.ceil(n / INSERTS_PER_CARRIER);
    });
    return [...sizes.values()];
  }
  const insertCount = s => '(' + s.inserts + ') ' + s.size + (s.inserts === 1 ? ' insert' : ' inserts');
  const carrierCount = s => (s.carriers ? s.carriers + (s.carriers === 1 ? ' carrier' : ' carriers') : '');

  // "(3) 5.5 x 8.5 inserts, 1 carrier"
  function insertText(gp) {
    if (gp.binding) return G.formatSize(gp.insertW, gp.insertH);
    if (gp.hold === 'slidePocket') return G.formatSize(gp.insertW, gp.insertH) + ' folded';
    return insertSizes(gp).map(s => [insertCount(s), carrierCount(s)].filter(Boolean).join(', ')).join('; ');
  }

  // A cover binding's inserts: "8.5 x 11 folded"
  function bindingInsertText(b, format) {
    if (!G.sized(b)) return '';
    return format(num(b.w), num(b.h)) + (G.isFolded(b) ? ' folded' : '');
  }

  // The same on the client proof: "Multiple 5.5 x 8.5 folded (11 x 8.5 flat)"
  function bindingProofText(b) {
    if (!G.sized(b)) return '';
    const flat = G.flatSize(b);
    return (['cord', 'screwpost', 'rings'].includes(b.type) ? 'Multiple ' : '') + G.formatSize(num(b.w), num(b.h))
      + (G.isFolded(b) ? ' folded (' + G.formatSize(flat.w, flat.h) + ' flat)' : '');
  }

  /* What the panels hold, for the client proof: { gp, name, panels, text }.
     Panels that hold the same size the same way count together, and so do
     carriers of that size: "(6) 8.5 x 11" is two boards and two carriers.
     Carriers of another size are listed after it. */
  function heldInserts(geo) {
    const held = new Map();
    geo.sides.filter(gp => gp.hasInsert && !gp.binding).forEach(gp => {
      const [own, ...others] = insertSizes(gp), key = gp.hold + own.size;
      if (!held.has(key)) held.set(key, { gp, size: own.size, panels: 0, count: 0, others: new Map() });
      const h = held.get(key);
      h.panels++;
      h.count += own.inserts;
      others.forEach(o => h.others.set(o.size, (h.others.get(o.size) || 0) + o.inserts));
    });
    return [...held.values()].map(h => {
      const pocket = h.gp.hold === 'slidePocket';
      const name = capital(G.holdType(h.gp.hold).label.toLowerCase());
      return {
        gp: h.gp, panels: h.panels, name: h.panels > 1 && !/s$/.test(name) ? name + 's' : name,
        text: [(pocket && h.count === 1 ? '' : '(' + h.count + ') ') + h.size + (pocket ? ' folded' : ''),
          ...[...h.others].map(([size, n]) => '(' + n + ') ' + size + ' in carriers')].join(' + '),
      };
    });
  }

  /* ── Decoration (as in the MCS) ──────────────────────────────────
     Types and their fields follow the MCS; each one sits on an
     Artwork View (an image on the proof). */
  const DECOR_TYPES = {
    deboss: 'Deboss', emboss: 'Emboss', diecut: 'Diecut Window',
    laser: 'Laser-Cut / Engrave', colorprint: 'Color Print', sewing: 'Sewing', other: 'Other',
  };

  function newDecoration(type) {
    return { id: newId(), type, name: '', ...newExtras(), placementOn: false, side: '', material: '', materialPicked: false, die: '', dieJob: '', finish: '', foilColor: '', dieType: '', backing: '', backingMaterial: '', process: '', underlay: '', threadColor: '', w: '', h: '', x: '', y: '', art: null };
  }

  /* --- ArtworkFile: the file a decoration is made from (import/artwork-file.js).
     d.art keeps what the file says; the size and place fields start from it
     and can be changed. */
  const ART_MATCH = 1 / 16;   // inches an artboard can be off and still match

  // Where the art goes on the cover: { x, y, w, h, on }, or null when its artboard
  // is neither a panel nor the whole cover
  function artSpot(option, d) {
    const place = placeOf(option, d.side), a = d.art;
    if (!place) return null;
    const geo = viewGeometry(option, G.compute(option), place.exterior ? 'exterior' : 'interior');
    if (!geo.boardH || !geo.panels.every(p => p.boardW)) return null;
    const areas = areasOf(option, geo), own = areas.find(x => x.key === d.side);
    const same = x => x && Math.abs(x.w - a.boardW) <= ART_MATCH && Math.abs(x.h - a.boardH) <= ART_MATCH;
    const first = areas.find(x => x.key === (place.exterior ? 'b0' : 'p0'));   // the front, when it's on a spine now
    const panels = [own, first, ...areas].filter(x => x && x.name !== 'spine');
    const hit = panels.find(same) || panels.map(x => x.on).find(same);
    const at = hit || (same(coverOf(areas)) ? coverOf(areas) : null);
    if (!at) return null;
    const area = hit && panels.find(x => x === hit || x.on === hit);
    return { x: at.x + a.x, y: at.y + a.y, w: a.w, h: a.h, areas, on: area ? frameName(option, { side: area.key }, hit) : 'whole cover' };
  }

  // The fields as the file has them: { side, w, h, x, y }. Without a match, just the size.
  function artValues(option, d) {
    const spot = artSpot(option, d);
    if (!spot) return { w: d.art.w, h: d.art.h };
    const middle = spot.x + spot.w / 2;
    const over = spot.areas.find(a => middle >= a.x && middle <= a.x + a.w) || spot.areas.find(a => a.key === d.side);
    const probe = { side: over.key, material: d.material };
    if (over.key !== d.side) settleMaterial(option, probe);   // the area's own material decides what it measures from
    const frame = frameOf(spot.areas, probe);
    const inches = v => Math.round(v * 10000) / 10000;
    return { side: over.key, w: spot.w, h: spot.h, x: inches(inFrom(frame, spot.x, spot.w)), y: inches(spot.y - frame.y) };
  }

  function useArt(option, d) {
    if (!placeOf(option, d.side)) putDecoration(option, d, viewPlaces(option, 'Exterior')[0]);
    const { side, ...values } = artValues(option, d);
    if (side && side !== d.side) putDecoration(option, d, side);
    Object.assign(d, values);
  }

  // Blank is centered, so it only differs when the file's isn't
  function followsArt(option, d) {
    const values = artValues(option, d), spot = decorSpot(option, d);
    const box = spot && spot.box ? { w: spot.box.w, h: spot.box.h, x: inFrom(spot.frame, spot.box.x, spot.box.w), y: spot.box.y - spot.frame.y, side: d.side } : { ...d, w: num(d.w), h: num(d.h) };
    return Object.keys(values).every(k => (k === 'side' ? box.side === values.side : Math.abs(box[k] - values[k]) < 0.002));
  }

  function renderArtFile(card, option, d) {
    const a = d.art, box = $('.mcs-art-file', card), thumb = $('[data-art-thumb]', box);
    const spot = a && artSpot(option, d), follows = a && followsArt(option, d);
    let note = 'Drop production file for automatic size and placement';
    if (a) {
      const board = G.formatSize(a.boardW, a.boardH) + ' ' + a.kind;
      const sized = G.compute(option).boardH;
      note = spot ? board + ', the size of the ' + spot.on + '.'
        : board + (sized ? ' doesn’t match a panel or the whole cover, so only the size was filled in. Set the place below.' : '. It will be placed once the panels have sizes.');
      if (!follows) note += ' The file’s art is ' + G.formatSize(a.w, a.h) + '.';
    }
    setFields(box, { artFile: a ? a.name : '', artNote: note, artPick: a ? 'Replace' : 'Choose a file' });
    box.classList.toggle('has-file', !!a);
    Proto.show(thumb, !!a);
    if (a && $('[data-art-img]', box).getAttribute('src') !== a.url) $('[data-art-img]', box).src = a.url;
    const use = $('[data-art-use]', box);
    use.textContent = spot ? 'Use the file’s size and place' : 'Use the file’s size';
    Proto.show(use, !!a && !follows);
    Proto.show($('[data-art-remove]', box), !!a);
  }

  async function addArtFile(option, d, file) {
    if (!file) return;
    if (!window.ArtworkFile.accepts(file)) { Toastr.error('Use an Illustrator, PDF, Photoshop or PNG file.', file.name); return; }
    try {
      const { warnings, ...art } = await window.ArtworkFile.read(file);
      d.art = art;
      d.placementOn = true;
      useArt(option, d);
      art.waiting = !artSpot(option, d) && !hasPlace(d);
      const place = placeOf(option, d.side);
      if (option === current()) {   // so you see where it went
        state.proofView = 'mechanical';
        state.view = place.exterior ? 'exterior' : 'interior';
      }
      warnings.forEach(w => Toastr.warning(w, file.name));
      renderEditor();
    } catch (err) {
      console.error(err);
      Toastr.error(err.message || String(err));
    }
  }

  // "Deboss", or "Deboss 1", "Deboss 2" when there are several
  function decorTitle(option, d) {
    if (d.type === 'other' && d.name.trim()) return d.name.trim();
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

  // What the client proof calls it: "Deboss with Foil (Gold)", "Engrave"
  function decorName(d) {
    if (d.type === 'deboss' && d.finish === 'Foil') return 'Deboss with Foil' + (d.foilColor ? ' (' + d.foilColor + ')' : '');
    if (d.type === 'other' && d.name.trim()) return d.name.trim();
    if (d.type === 'laser' && d.process) return d.process;
    return DECOR_TYPES[d.type];
  }

  // One line of the type's details, for the construction sheet
  function decorDetails(option, d) {
    const die = d.die ? d.die + ' die' + (d.die === 'Existing' && d.dieJob ? ' (job ' + d.dieJob + ')' : '') : '';
    const bits = {
      deboss: [d.finish === 'Foil' ? 'Foil' + (d.foilColor ? ' ' + d.foilColor : '') : d.finish, die, d.dieType],
      emboss: [die],
      diecut: [die, d.backing ? d.backing + (d.backingMaterial ? ': ' + d.backingMaterial : '') : ''],
      laser: [d.process, d.process === 'Laser-Cut' && d.underlay ? 'underlay ' + d.underlay : ''],
      sewing: [d.threadColor ? 'Thread ' + d.threadColor : ''],
    }[d.type] || [];
    return [boxText(option, d), ...bits, d.art ? 'File: ' + d.art.name : ''].filter(Boolean).join(' · ');
  }

  /* --- DecorationBox: a decoration's size and place on its panel, in
     inches as you look at that side. x is in from the panel's outer edge
     (edgeAt), y is down from its top. Blank x or y = centered that way. */
  const hasBox = d => num(d.w) > 0 && num(d.h) > 0;
  const hasPlace = d => d.x !== '' || d.y !== '';   // measured from the side or the top, with or without a size
  const boxOf = (d, board) => {
    const w = num(d.w), h = num(d.h);
    // x here is from the left of the board, for drawing
    return { w, h, x: d.x === '' ? (board.w - w) / 2 : board.edge === 'left' ? num(d.x) : board.w + (board.beyond || 0) - w - num(d.x), y: d.y === '' ? (board.h - h) / 2 : num(d.y) };
  };
  // "3" × 2", centered", "3" × 2", 1" from right, 2" from top"
  function boxText(option, d) {
    if (!hasBox(d) && !hasPlace(d)) return '';
    const from = (v, edge) => (v < 0 ? fmt(-v) + ' past the ' + edge + ' edge' : G.formatOffset(v) + ' from ' + edge);
    const spot = decorSpot(option, d);
    const place = d.x === '' && d.y === '' ? 'centered'
      : (d.x === '' ? 'centered left to right' : from(num(d.x), edgeAt(option, placeOf(option, d.side)))) + ', ' + (d.y === '' ? 'centered top to bottom' : from(num(d.y), 'top'));
    return (hasBox(d) ? G.formatSize(num(d.w), num(d.h)) + ', ' : '') + place + (spot && !/^(cover panel|spine)$/.test(spot.frame.name) ? ' of the ' + spot.frame.name : '') + (spot && spot.crosses ? ', crosses the spine' : '');
  }

  const nonStandardReasons = (option, geo) => C.nonStandard(option, geo, option.decoration.some(d => (decorSpot(option, d) || {}).crosses));

  // What a decoration can go on: every material the option has, including a
  // laser-cut underlay or window backing from another decoration (skip: this
  // decoration's own). Foil isn't something to decorate.
  function materialChoices(option, skip) {
    return componentsOf(option)
      .filter(c => c.surface !== false && !(skip && c.owner === 'decor:' + skip.id) && !c.key.endsWith(':foilColor') && c.kind !== 'hardware' && c.value && !/^elastic$/i.test(c.value) && !(c.kind === 'select' && c.stock && c.key.startsWith('core:')))
      .map(c => ({ name: c.fn + (c.where ? ' (' + c.where + ')' : c.owner.startsWith('decor:') && / \d+$/.test(c.feature) ? ' ' + c.feature.match(/\d+$/)[0] : '') + ': ' + resolveMaterial(c.value).customer, value: c.key, side: c.side }));
  }

  const SQUEEZED = 1100;   // px: narrower than this, the rail gives its room to the preview
  // Collapsed with the sidebar: one shared setting (side-nav.js)
  function applyRailCollapsed() {
    const collapsed = !!window.SideNav && SideNav.isCollapsed();
    const workspace = $('[data-workspace]');
    const squeezed = workspace.clientWidth > 0 && workspace.clientWidth < SQUEEZED;
    workspace.classList.toggle('is-rail-collapsed', collapsed || squeezed);
    workspace.classList.toggle('is-rail-squeezed', squeezed && !collapsed);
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
    if (showsMechanical()) {   // no pages to lay out
      slot.replaceChildren();
      setFields($('.mcs-preview'), { previewNote: '' });
      return;
    }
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
  function buildDrawing(option, view) {
    const root = cloneTemplate('tpl-drawing');
    const geo = viewGeometry(option, G.compute(option), view);
    const out = geo.flatW && geo.flatH ? overhang(option, geo) : { left: 0, right: 0 };
    const M = { top: 24, right: 24 + out.right * DRAW_PX_PER_IN, bottom: 56, left: 64 + out.left * DRAW_PX_PER_IN };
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
    dimension(dims, 'v', -28 - out.left * DRAW_PX_PER_IN, 0, boardH, fmt(geo.flatH));
    return root;
  }

  // How far pen loops stick out past the cover in this view, in inches
  function overhang(option, geo) {
    const width = Math.max(...geo.panels.map(gp => gp.x + gp.boardW));
    const out = { left: 0, right: 0 };
    geo.panels.filter(gp => gp.covering).forEach(gp => {
      const part = partRect(gp, geo.boardH);
      featuresOn(sideOf(option, gp.side)).filter(f => C.featureShape(f) === 'loop').forEach(f => {
        const box = G.featureBox('loop', f, part, G.outerEdge(option, gp.side));
        out.left = Math.max(out.left, -(part.x + box.x));
        out.right = Math.max(out.right, part.x + box.x + box.w - width);
      });
    });
    return out;
  }

  // The size editor's drawing: drawn at screen size so its text stays
  // readable. The width and height labels are the fields around it.
  // A panel with no size yet draws as a dashed 8.5 × 11 stand-in.
  const EDITOR_MIN_HEIGHT = 260;
  const EDITOR_MAX_HEIGHT = 640;
  const EDITOR_FIELDS = 256;       // around the drawing: panel choices, width fields, help line, gaps
  const HEIGHT_FIELD = 92;         // the height field and its gap
  const EDITOR_MIN_PANEL = 104;   // room for a field under each panel; wider covers scroll
  function buildEditorDrawing(option, geo, available) {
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
    const out = overhang(option, { ...geo, panels, boardH });
    const room = Math.max(available.w, n * EDITOR_MIN_PANEL) - M.left - M.right;
    const perIn = Math.min(room / (flatW + out.left + out.right), available.h / boardH);
    M.left += out.left * perIn;
    M.right += out.right * perIn;
    const W = flatW * perIn, H = boardH * perIn;
    root.setAttribute('width', W + M.left + M.right);
    root.setAttribute('height', H + M.top + M.bottom);
    $('[data-origin]', root).setAttribute('transform', 'translate(' + M.left + ' ' + M.top + ')');
    drawCover(root, option, { ...geo, panels, boardH }, perIn, { editing: true });
    const dims = $('[data-layer="dimensions"]', root);
    panels.forEach(p => dimension(dims, 'h', p.x * perIn, H + 10, p.boardW * perIn, ''));
    dimension(dims, 'v', -10 - out.left * perIn, 0, H, '');
    return {
      drawing: root, panelWidths: panels.map(p => p.boardW * perIn), gapWidth: geo.gap * perIn,
      frame: { perIn, left: M.left, top: M.top, geo: { ...geo, panels, boardH } },
    };
  }

  // The finished cover, layer by layer, at perIn units per inch: the exterior
  // wrap, woodshop panels, the center or liner, then what sits on top. Only
  // what you'd see on the real thing: no turn-ins or cut sizes. editing: the size
  // editor's version, where each part says which field it goes to (data-jump-to).
  function drawCover(root, option, geo, perIn, { editing = false } = {}) {
    const text = !editing;
    const P = v => v * perIn;
    const L = k => $('[data-layer="' + k + '"]', root);
    const boardH = P(geo.boardH);
    const goes = to => (editing && to ? { 'data-jump-to': to } : {});
    const rect = (layer, cls, x, y, w, h, to) => L(layer).append(svg('rect', 'cover-drawing__' + cls, { x, y, width: Math.max(0, w), height: Math.max(0, h), ...goes(to) }));
    const interior = geo.panels[0].side < option.panels.length;
    // A panel's edge: woodshop panels have their outer corners rounded
    const outline = gp => {
      const wood = option.panels[gp.panel].core === 'woodshop', w = P(gp.boardW);
      return panelShape(P(gp.x), w, boardH, Math.min(P(WOOD_CORNER), w / 4), wood && !gp.spineLeft, wood && !gp.spineRight);
    };

    // Wrap on every panel and gap; a woodshop panel only gets the sailcloth lap
    geo.panels.forEach((gp, i) => {
      const p = option.panels[gp.panel];
      const x = P(gp.x), w = P(gp.boardW);
      const cover = exteriorRow(option, gp.panel, gp.side), toCover = 'ext:' + (cover ? cover.id : '');
      if (p.core === 'woodshop') {
        const lap = Math.min(w, P(num(p.revealIn)));
        L('wrap').append(svg('path', 'cover-drawing__wood', { d: outline(gp), ...goes('core:' + gp.panel) }));
        if (gp.spineLeft) rect('wrap', 'wrap cover-drawing__wrap--edge', x, 0, lap, boardH, 'reveal:' + gp.panel);
        if (gp.spineRight) rect('wrap', 'wrap cover-drawing__wrap--edge', x + w - lap, 0, lap, boardH, 'reveal:' + gp.panel);
      } else rect('wrap', 'wrap', x, 0, w, boardH, toCover);
      if (i < geo.panels.length - 1 && geo.gap) {
        rect('wrap', 'wrap cover-drawing__wrap--edge', x + w, 0, P(geo.gap), boardH, 'ext:' + (spineRow(option) || { id: '' }).id);
        [x + w, x + w + P(geo.gap)].forEach(at => L('spine').append(svg('line', 'cover-drawing__fold', { x1: at, y1: 0, x2: at, y2: boardH })));
      }
    });

    drawLiners(option, geo, interior, (name, x, y, w, h) => rect('liner', name === 'Center' ? 'center' : 'liner', P(x), P(y), P(w), P(h), name === 'Center' && C.needsBoth(option) ? 'center' : 'liner'));

    geo.panels.forEach(gp => {
      const x = P(gp.x), w = P(gp.boardW);
      L('boards').append(svg('path', 'cover-drawing__board' + (gp.unsized ? ' cover-drawing__board--unsized' : ''), { d: outline(gp) }));
      if (text) L('labels').append(svg('text', 'cover-drawing__label', { x: x + w / 2, y: -8, 'text-anchor': 'middle' }, gp.label.toUpperCase()));

      // What's on the panel, and only that: a board, a pocket, or a Lexide /
      // wrapped panel. A cover binding's insert (a menu cord's sits folded in
      // the middle) sizes the boards but isn't drawn.
      const t = G.holdType(gp.hold);
      const covered = G.holdsSomething(gp);
      let pw, ph, name;
      if (!covered) {
        if (editing) partLabels(L('labels'), x + w / 2, boardH / 2, w, [emptyPanelLabel(option, gp)]);
        return;
      }
      const size = gp.covering ? [gp.panelW, gp.panelH] : [gp.insertW, gp.insertH];
      const part = partRect(gp, geo.boardH);
      pw = P(part.w);
      ph = P(part.h);
      name = t.label.toUpperCase();
      const px = P(part.x), py = P(part.y);
      const pockets = drawFeatures(L('features'), option, gp, part, perIn, editing);
      // Words go in the room above the pockets
      const middle = py + (ph - pockets > 48 ? ph - pockets : ph) / 2;
      const over = pw > w + 0.01 || ph > boardH + 0.01;
      rect('parts', 'panel' + (over ? ' cover-drawing__part--over' : ''), px, py, pw, ph, 'panel:' + gp.side);
      if (t.board) drawTreatment(L('treatment'), gp.hold, px, py, pw, ph, perIn, goes('hold:' + gp.hold));
      if (editing) {
        const side = sideOf(option, gp.side), to = 'panel:' + gp.side;
        partLabels(L('labels'), x + w / 2, middle, pw, [
          { text: name, to },
          ...(t.board && size[0] && size[1] ? insertLabels(gp, pw) : [size[0] && size[1] && G.formatSize(size[0], size[1])]).map(text => text && { text, to, whole: true }),
          gp.hold === 'wrapped' && { text: side.material, to },
        ]);
      }
      if (text && pw >= 110) L('labels').append(svg('text', 'cover-drawing__label cover-drawing__label--part', { x: px + pw / 2, y: middle, 'text-anchor': 'middle' }, name));
      if (text && size[0] && size[1] && pw >= 76) L('labels').append(svg('text', 'cover-drawing__label cover-drawing__label--part', { x: px + pw / 2, y: middle + 14, 'text-anchor': 'middle' }, G.formatSize(size[0], size[1])));
    });
    drawDecorations(L('decor'), option, geo, perIn, editing);
  }

  // What's on a panel, in inches: centered on its board. No size yet: fills it.
  function partRect(gp, boardH) {
    const [pw, ph] = gp.covering ? [gp.panelW, gp.panelH] : [gp.insertW, gp.insertH];
    const edge = gp.covering ? gp.panelOff : { h: G.PLAIN_OFFSET, v: G.PLAIN_OFFSET };
    const w = pw || gp.boardW - 2 * edge.h, h = ph || boardH - 2 * edge.v;
    return { x: gp.x + (gp.boardW - w) / 2, y: (boardH - h) / 2, w, h };
  }

  // Nothing on the panel: the material that shows there
  function emptyPanelLabel(option, gp) {
    const p = option.panels[gp.panel];
    if (p.core === 'woodshop') return { text: p.coreMaterial, to: 'core:' + gp.panel };
    if (gp.hold === 'liner') return { text: option.liner, to: 'liner' };
    const cover = exteriorRow(option, gp.panel, gp.side);
    return cover && { text: cover.name, to: 'ext:' + cover.id };
  }

  const LABEL_CHAR = 7.8, LABEL_LINE = 16;   // drawing units, for .cover-drawing__label--part
  const labelRoom = width => Math.floor((width - 8) / LABEL_CHAR);

  // A panel's inserts on the drawing: one line a size, or its carriers on a line
  // of their own when that's too wide
  function insertLabels(gp, width) {
    const fits = text => text.length <= labelRoom(width);
    return insertSizes(gp).flatMap(s => {
      const line = [insertCount(s), carrierCount(s)].filter(Boolean).join(', ');
      return fits(line) ? [line] : [fits(insertCount(s)) ? insertCount(s) : '(' + s.inserts + ') ' + s.size, carrierCount(s)];
    });
  }

  // Lines of text centered on a part, cut to its width (hover for the rest)
  function partLabels(layer, x, y, width, lines) {
    const max = labelRoom(width);
    const shown = lines.filter(l => l && l.text && !(l.whole && l.text.length > max));   // half a size would mislead
    if (max < 4) return;
    shown.forEach(({ text, to }, i) => {
      const label = svg('text', 'cover-drawing__label cover-drawing__label--part', {
        x, y: y + (i - (shown.length - 1) / 2) * LABEL_LINE + 4, 'text-anchor': 'middle', ...(to ? { 'data-jump-to': to } : {}),
      }, text.length > max ? text.slice(0, max - 1) + '…' : text);
      if (text.length > max) label.append(svg('title', '', {}, text));
      layer.append(label);
    });
  }

  // The CC slit's outline (assets/SVG/CC Slit.svg)
  const SLIT_PATH = 'M13.07,144.83V16.73c2.8-1.5,4.7-4.45,4.7-7.84C17.78,3.98,13.8,0,8.89,0S0,3.98,0,8.89C0,12.29,1.91,15.23,4.71,16.73v128.1C1.91,146.32,0,149.27,0,152.67c0,4.91,3.98,8.89,8.89,8.89s8.89-3.98,8.89-8.89c0-3.4-1.91-6.35-4.7-7.84Z';

  const handleAt = (cx, cy, corner) => svg('rect', 'cover-drawing__handle cover-drawing__handle--' + corner, { x: cx - HANDLE / 2, y: cy - HANDLE / 2, width: HANDLE, height: HANDLE, 'data-corner': corner });

  /* Interior features on a wrapped or Lexide panel (part, in inches), sized and
     placed by CoverGeometry.featureBox. In the size editor: drag a slit, CC
     pocket or pen loop, turn a slit by its round handle, drag a pocket's top to change its
     height. Returns the height the pockets take up. */
  function drawFeatures(layer, option, gp, part, perIn, editing) {
    const P = v => v * perIn;
    const side = sideOf(option, gp.side);
    const handles = editing && !FOLDED.includes(state.view);
    let pockets = 0;
    // Pen loops last: a slit beside one is easier to grab than it looks, and would cover it
    const isLoop = f => C.featureShape(f) === 'loop';
    [...featuresOn(side)].sort((a, b) => isLoop(a) - isLoop(b)).forEach(f => {
      const shape = C.featureShape(f);
      const box = G.featureBox(shape, f, part, G.outerEdge(option, gp.side));
      const x = P(part.x + box.x), y = P(part.y + box.y), w = P(box.w), h = P(box.h), bottom = y + h;
      const label = C.featureLabel(side, f);
      const fits = G.featureFits(box, part);
      const cls = 'cover-drawing__feature' + (fits ? '' : ' cover-drawing__part--over');
      const group = svg('g', 'cover-drawing__feature-group cover-drawing__feature-group--' + shape + (editing && f.id === selectedBox ? ' is-selected' : ''),
        editing ? { 'data-feature-box': f.id, 'data-side': gp.side, 'data-jump-to': 'feature:' + f.id } : {});
      group.append(svg('title', '', {}, label));
      if (editing && dragging && dragging.id === f.id && ['slit', 'ccPocket', 'loop'].includes(shape)) drawGuides(group, shape !== 'loop' && f.right === '', f.top === '', { x, y, w, h }, { x: P(part.x), y: P(part.y), w: P(part.w), h: P(part.h) });
      if (shape === 'angled') {
        const left = bottom - P(box.highSide === 'left' ? box.high : box.low), right = bottom - P(box.highSide === 'left' ? box.low : box.high);
        group.append(svg('polygon', cls, { points: [[x, left], [x + w, right], [x + w, bottom], [x, bottom]].map(p => p.join(',')).join(' ') }));
        const at = [box.highSide === 'left' ? x : x + w, box.highSide === 'left' ? x + w : x];
        if (handles) group.append(handleAt(at[0], bottom - P(box.high), 'top'), handleAt(at[1], bottom - P(box.low), 'low'));
      } else if (shape === 'slit') {
        const cx = x + w / 2, cy = y + h / 2, long = P(G.SLIT.h), wide = Math.max(P(G.SLIT.w), 20);
        const turned = svg('g', '', { transform: 'translate(' + cx + ' ' + cy + ') rotate(' + box.rot + ')' });
        turned.append(svg('path', cls, { d: SLIT_PATH, transform: 'scale(' + perIn / 72 + ') translate(-8.89 -80.78)' }));
        if (editing) turned.append(svg('rect', 'cover-drawing__grab', { x: -wide / 2, y: -long / 2, width: wide, height: long }));   // easier to grab
        if (handles) turned.append(
          svg('line', 'cover-drawing__handle cover-drawing__handle--stem', { x1: 0, y1: long / 2, x2: 0, y2: long / 2 + 18 }),
          svg('circle', 'cover-drawing__handle cover-drawing__handle--rotate', { cx: 0, cy: long / 2 + 18, r: HANDLE / 2, 'data-corner': 'rotate' }));
        group.append(turned);
      } else {
        group.append(svg('rect', cls, { x, y, width: w, height: h }));
        if (handles && shape === 'flat') group.append(handleAt(x + w / 2, y, 'top'));
      }
      if (shape === 'angled' || shape === 'flat') pockets = Math.max(pockets, h);
      const low = shape === 'angled' ? Math.min(P(box.high), P(box.low)) : h;
      if (shape !== 'slit' && shape !== 'loop') partLabels(group, x + w / 2, bottom - Math.max(low / 2, shape === 'angled' ? h * 0.3 : 0), w, [
        { text: label.toUpperCase(), whole: shape === 'ccPocket' },
        shape !== 'ccPocket' && h > 60 && { text: shape === 'flat' ? fmt(box.high) + ' high' : G.formatOffset(box.low) + ' to ' + fmt(box.high) + ' high', whole: true },
      ]);
      layer.append(group);
    });
    return pockets;
  }

  // While something's moving: a line down each middle it's centered on
  function drawGuides(group, centeredX, centeredY, box, frame) {
    if (centeredX) group.append(svg('line', 'cover-drawing__guide', { x1: box.x + box.w / 2, y1: frame.y, x2: box.x + box.w / 2, y2: frame.y + frame.h }));
    if (centeredY) group.append(svg('line', 'cover-drawing__guide', { x1: frame.x, y1: box.y + box.h / 2, x2: frame.x + frame.w, y2: box.y + box.h / 2 }));
  }

  // How far a decoration is from the top and from the outer edge, for measuring
  // with a ruler. Shown even when it's centered.
  function drawMeasures(layer, frame, b, P, editing) {
    const g = svg('g', 'cover-drawing__measures');
    const text = v => Number(v.toFixed(2)) + '"';   // the fields and the sheet's table have the exact number
    const side = inFrom({ ...frame, x: 0 }, b.x, b.w), top = P(frame.y + b.y);
    const start = P(frame.edge === 'left' ? frame.x : frame.x + b.x + b.w);
    if (P(b.y) > 16) dimension(g, 'v', P(frame.x + b.x + b.w / 2), P(frame.y), P(b.y), text(b.y));
    if (P(side) > 8) {   // level with its top, so the number sits above it
      dimension(g, 'h', start, top, P(side), text(side));
      const label = g.lastChild.querySelector('text');
      if (text(side).length * (editing ? 9 : 22) > P(side)) {   // no room over the line: hang it from the outer edge
        label.setAttribute('x', frame.edge === 'left' ? start + 4 : start + P(side) - 4);
        label.setAttribute('text-anchor', frame.edge === 'left' ? 'start' : 'end');
      }
    }
    layer.append(g);
  }

  /* Decorations in this view. With a size: a box in its place, with a handle
     on each corner in the size editor. Without: its name, near the bottom. */
  function drawDecorations(layer, option, geo, perIn, editing) {
    const P = v => v * perIn;
    const areas = areasOf(option, geo), cover = coverOf(areas);
    const folded = !geo.gap && option.panels.length > 1;
    if (folded) {   // one that crosses the spine stops at the fold
      const clip = svg('svg', '', { x: 0, y: 0, width: P(cover.w), height: P(cover.h) });
      layer.append(clip);
      layer = clip;
    }
    const list = [...option.decoration, ...(editing && draft ? [draft] : [])].filter(d => areas.some(a => a.key === d.side));
    const name = d => (d === draft ? DECOR_TYPES[d.type] : decorTitle(option, d));
    areas.forEach(a => list.filter(d => d.side === a.key && !hasBox(d)).forEach((d, k) => partLabels(layer, P(a.x + a.w / 2), P(a.h - 0.6) - k * LABEL_LINE, P(Math.max(a.w, 3)),
      [{ text: name(d).toUpperCase(), to: editing ? 'decor:' + d.id : '' }])));
    list.filter(hasBox).forEach(d => {
      const frame = frameOf(areas, d), b = boxOf(d, frame);
      const x = P(frame.x + b.x), y = P(frame.y + b.y), w = P(b.w), h = P(b.h);
      const group = svg('g', 'cover-drawing__decor' + (editing && d.id === selectedBox ? ' is-selected' : ''), editing ? { 'data-decor-id': d.id, 'data-jump-to': 'decor:' + d.id } : {});
      if (editing && dragging && (d === draft || d.id === dragging.id)) drawGuides(group, d.x === '', d.y === '', { x, y, w, h }, { x: P(frame.x), y: P(frame.y), w: P(frame.w), h: P(frame.h) });
      group.append(svg('rect', 'cover-drawing__decor-box', { x, y, width: w, height: h }));
      if (d.art) {   // the art itself, with its name under it
        group.classList.add('has-art');
        group.append(svg('image', '', { href: d.art.url, x, y, width: w, height: h, preserveAspectRatio: 'none' }));
        partLabels(group, x + w / 2, y + h + 10, Math.max(w, 120), [{ text: name(d).toUpperCase() }]);
      } else
      if (w < 24 && h > 60) {   // on a spine: reads down it
        const down = svg('g', '', { transform: 'translate(' + (x + w / 2) + ' ' + (y + h / 2) + ') rotate(90)' });
        partLabels(down, 0, 0, h, [{ text: name(d).toUpperCase() }]);
        group.append(down);
      } else partLabels(group, x + w / 2, y + h / 2, w, [{ text: name(d).toUpperCase() }, h > 40 && { text: G.formatSize(b.w, b.h), whole: true }]);
      if (editing && !FOLDED.includes(state.view)) group.append(handleAt(x, y, 'nw'), handleAt(x + w, y, 'ne'), handleAt(x, y + h, 'sw'), handleAt(x + w, y + h, 'se'));
      layer.append(group);
      drawMeasures(layer, frame, b, P, editing);   // on top, so the numbers always read
    });
  }

  const WOOD_CORNER = 0.25;   // inches; for the drawing only
  // A board with its outer corners rounded
  function panelShape(x, w, h, r, left, right) {
    const l = left ? r : 0, t = right ? r : 0;
    return 'M' + (x + l) + ',0 H' + (x + w - t) + ' Q' + (x + w) + ',0 ' + (x + w) + ',' + t + ' V' + (h - t) + ' Q' + (x + w) + ',' + h + ' ' + (x + w - t) + ',' + h
      + ' H' + (x + l) + ' Q' + x + ',' + h + ' ' + x + ',' + (h - l) + ' V' + l + ' Q' + x + ',0 ' + (x + l) + ',0 Z';
  }

  // Centers and liners (G.linerPieces), in inches. They keep the
  // offsets of what's attached to the panels, so the wrap shows as an even
  // border. A cover binding's insert (menu cord) isn't attached, so it doesn't count.
  function drawLiners(option, geo, interior, draw) {
    const set = geo.panels.map(gp => {
      const [w, h] = gp.covering ? [gp.panelW, gp.panelH] : gp.hasInsert && !gp.binding ? [gp.insertW, gp.insertH] : [];
      return w && h ? { h: (gp.boardW - w) / 2, v: (geo.boardH - h) / 2 } : null;
    }).filter(o => o && o.h >= 0 && o.v >= 0);
    const plain = { h: num(option.panelOffH), v: num(option.panelOffV) };
    const least = k => (set.length ? Math.min(...set.map(o => o[k])) : plain[k]);
    const h = least('h'), v = least('v');
    if (option.panels.length === 1) {
      const gp = geo.panels[0];
      if (gp.hold === 'liner' && option.panels[0].core !== 'woodshop') draw('Liner', gp.x + h, v, gp.boardW - 2 * h, geo.boardH - 2 * v);
      return;
    }
    if (!interior) return;
    // How far a piece goes onto the panel at its end
    const reach = i => {
      const gp = geo.panels[i], p = option.panels[i];
      if (p.core === 'woodshop') return Math.min(gp.boardW, num(p.revealIn));
      return G.holdsSomething(p) ? Math.min(gp.boardW, G.CENTER_LAP) : gp.boardW - h;
    };
    G.linerPieces(option).forEach(piece => {
      const first = geo.panels[piece.from], last = geo.panels[piece.to];
      const x = first.x + first.boardW - reach(piece.from);
      draw(piece.name, x, v, last.x + reach(piece.to) - x, geo.boardH - 2 * v);
    });
  }

  function drawTreatment(layer, heldBy, x, y, w, h, perIn, attrs) {
    const s = (heldBy === 'corners' ? 1.25 : 1) * perIn;   // carried over from the Cover Visualizer
    if (heldBy === 'corners') {
      const r = x + w, b = y + h;
      [[[x, y], [x + s, y], [x, y + s]], [[r, y], [r, y + s], [r - s, y]], [[x, b], [x, b - s], [x + s, b]], [[r, b], [r - s, b], [r, b - s]]]
        .forEach(pts => layer.append(svg('polygon', 'cover-drawing__treatment', { points: pts.map(p => p.join(',')).join(' '), ...attrs })));
    } else {
      [y, y + h - s].forEach(ty => layer.append(svg('rect', 'cover-drawing__treatment', { x, y: ty, width: w, height: s, ...attrs })));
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

  // Client-facing footer: one box per Artwork View, named and ordered like the
  // labels on the proof (as on the Components tab), columns by kind
  function footerBoxes(option) {
    const geo = G.compute(option);
    const multi = option.panels.length > 1 || G.holdsSomething(option.panels[0].back);   // say which panel or side
    // A decoration without a view yet goes with the cover
    const viewOf = owner => labelName(option, owner) || labelName(option, 'cover-ext');
    const verb = holder => (/s$/i.test(holder) ? ' hold ' : ' holds ');

    // The center or liner only when it isn't the cover's own material
    const sameAsCover = c => ['center', 'liner'].includes(c.key) && option.exterior.some(m => m.name === c.value);
    // Same material in the same spot prints once ("Panel Wrap" on two panels)
    const printed = c => resolveMaterial(c.value).customer + (c.woodFinish ? ', ' + (lib.finishCustomer[c.woodFinish] || c.woodFinish) : '');
    // Woodshop components go by their panels: "Left & Right: CMRB Breeze". A single panel is a Board
    const isWoodshop = c => /^core:\d+$/.test(c.key);
    const matItems = view => {
      const all = componentsOf(option).filter(c => c.proof && viewOf(c.owner) === view && c.value && !sameAsCover(c));
      const nameOf = c => (!isWoodshop(c) ? c.proofFn || c.fn : option.panels.length === 1 ? 'Board'
        : C.joinNames(all.filter(x => isWoodshop(x) && printed(x) === printed(c)).map(x => x.where)));
      return [...new Set(all.map(c => nameOf(c) + ': ' + printed(c)))].map(text => ({ text }));
    };

    // Everything but materials: { owner, text }
    const inserts = heldInserts(geo).map(h => ({ owner: 'hold:' + h.gp.hold, text: (multi && h.panels === 1 ? h.gp.label + ': ' : '') + h.name + verb(h.name) + h.text }));
    const extras = [];
    option.bindings.forEach(b => {
      // Just what kind it is: "Menu cord holds Multiple 9.5 x 9". Colors, sizes and
      // counts of its hardware are on the construction sheet
      const name = b.type === 'other' ? b.description || 'Custom binding'
        : capital((C.madeOfMaterial(b) ? C.POST_STYLES[b.postStyle] : G.bindingType(b.type)).label.toLowerCase());
      const what = bindingProofText(b);
      inserts.push({ owner: 'binding:' + b.id, text: name + (what ? verb(name) + what : '') });
    });
    option.hardware.forEach(h => extras.push({ owner: 'hw:' + h.id, text: (num(h.hwCount) > 1 ? '(' + h.hwCount + ') ' : '') + C.proofName(h) }));
    geo.sides.forEach((s, i) => panelFeatures(option, i).forEach(f => extras.push({ owner: 'hold:' + s.hold, text: f + (multi ? ' (' + s.label + ')' : '') })));

    const decoration = option.decoration.map(d => ({ owner: 'decor:' + d.id, text: decorName(d) }));

    // Proof notes print under the last line about their feature, or on their own
    noteOwners(option, 'proof').forEach(({ owner, text }) => {
      const list = [inserts, decoration, extras].find(items => items.some(it => it.owner === owner)) || extras;
      const last = list.map(it => it.owner).lastIndexOf(owner);
      list.splice(last < 0 ? list.length : last + 1, 0, { owner, text, sub: last >= 0 });
    });

    const boxes = [...new Set(labelChoices(option).map(c => c.name))].map(view => {
      const here = items => items.filter(it => viewOf(it.owner) === view);
      return { label: view, sections: [
        { title: 'Material', items: matItems(view) },
        { title: 'Inserts', items: here(inserts) },
        { title: 'Decoration', items: here(decoration) },
        { title: 'Other', items: here(extras) },
      ] };
    });
    return boxes.map(b => ({ ...b, sections: b.sections.filter(s => s.items.length) })).filter(b => b.sections.length);
  }

  // Every card with a note for one output: [{ owner, name, text }]
  function noteOwners(option, note) {
    const owners = [
      ...G.HOLDS.filter(t => !['liner', 'none'].includes(t.key) && G.panelsWith(option, t.key).length).map(t => ['hold:' + t.key, t.label]),
      ...option.bindings.map(b => ['binding:' + b.id, (b.type === 'other' && b.description) || G.bindingType(b.type).label]),
      ...option.decoration.map(d => ['decor:' + d.id, decorTitle(option, d)]),
      ...option.hardware.map(h => ['hw:' + h.id, hardwareTitle(option, h)]),
    ];
    return owners.map(([owner, name]) => ({ owner, name, text: (ownerOf(option, owner).notes[note] || '').trim() })).filter(x => x.text);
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

  /* Production art: images share a page only when they all fit on it at 100%.
     Otherwise each gets its own, turned whichever way shows it largest. */
  function productionPages(option, index) {
    const boxes = {};   // the space for art on each kind of page
    const boxFor = (orientation, layout) => boxes[orientation + layout] || (boxes[orientation + layout] = measureProductionBox(orientation, layout));
    const best = images => ['landscape', 'portrait'].sort(o => (o === option.orientation ? -1 : 1))
      .flatMap(orientation => ['row', 'column'].sort(l => (l === option.layout ? -1 : 1)).map(layout => ({ images, orientation, layout, pct: fitPct(images, boxFor(orientation, layout), layout) })))
      .reduce((a, b) => (b.pct > a.pct ? b : a));
    const pages = [];
    option.images.forEach(image => {
      const last = pages[pages.length - 1];
      const shared = last && best([...last.images, image]);
      if (shared && shared.pct >= 1) pages[pages.length - 1] = shared;
      else pages.push(best([image]));
    });
    return pages.map(({ images, orientation, layout }) => {
      const page = buildProofPage({ ...option, images, orientation, layout }, index, true);
      $$('.proof-image', page).forEach((fig, i) => { fig.dataset.index = option.images.indexOf(images[i]); });
      return page;
    });
  }

  function measureProductionBox(orientation, layout) {
    const page = cloneTemplate('tpl-proof-page');
    page.classList.add('proof-page--production');
    Object.assign(page.dataset, { orientation, layout });
    page.style.cssText = 'position:absolute;left:-100000px;top:0';
    document.body.append(page);
    const box = artBox(page);
    page.remove();
    return box;
  }

  function fitProductionImages(page, option) {
    const figs = $$('.proof-image', page), images = figs.map(fig => option.images[Number(fig.dataset.index)]);
    const pct = Math.max(5, Math.floor(fitPct(images, artBox(page), page.dataset.layout) * 100 / 5 + 1e-6) * 5);
    figs.forEach((fig, i) => {
      fig.style.width = (images[i].widthIn * pct / 100) + 'in';   // dynamic value
      setFields(fig, { scale: 'Shown at ' + pct + '%' });
      $('.proof-image__scale', fig).classList.toggle('is-reduced', pct < 100);
    });
  }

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
      b.type === 'screwpost' && b.postStyle ? C.POST_STYLES[b.postStyle].label : '',
    ].filter(Boolean).join(' · ');
  }

  // ", 8.5 x 11 folded, folds vertically, 17.5 x 11 flat"
  function coverSizeText(option, geo) {
    if (option.panels.length === 1) return '';
    const size = G.foldedSize(geo), flat = option.coverFlat && num(option.coverFlatW) && num(option.coverFlatH);
    return (size.w && size.h ? ', ' + G.formatSize(size.w, size.h) + ' folded' : '') + ', folds ' + (option.coverFold === 'Vertical' ? 'vertically' : 'horizontally')
      + (flat ? ', ' + G.formatSize(num(option.coverFlatW), num(option.coverFlatH)) + ' flat' : '');
  }

  function buildSheetPage(option, index) {
    const page = cloneTemplate('tpl-sheet-page');
    const job = state.job;
    const geo = G.compute(option);
    const notes = [job.notes, ...noteOwners(option, 'sheet').map(x => x.name + ': ' + x.text)].filter(Boolean);
    page.dataset.stage = job.stage;

    setFields(page, {
      jobNumber: job.number ? 'Job ' + job.number : 'Job —',
      optionChip: state.options.length > 1 ? 'Option ' + (index + 1) : '',
      stageBanner: 'For ' + job.stage + (job.stage === 'Production' ? '' : ' only'),
      nonStandard: (r => (r.length ? 'Non-standard configuration: ' + r.join(', ').toLowerCase() : ''))(nonStandardReasons(option, geo)),
      managementGroup: job.managementGroup || '—',
      property: job.property || '—',
      description: job.description || '—',
      optionName: option.name || 'Option ' + (index + 1),
      construction: option.panels.length + ' panel' + (option.panels.length > 1 ? 's' : '') + (geo.gatefold ? ', gatefold' : '') + coverSizeText(option, geo),
      notesHeading: notes.length ? 'Notes' : '',
      notes: notes.join('\n'),
    });

    listInto($('[data-list="sheetPanels"]', page), geo.sides.map((gp, i) => ({ gp, i })).filter(({ gp, i }) => i < option.panels.length || G.holdsSomething(gp)).map(({ gp, i }) => {
      const isBack = i >= option.panels.length;   // the board is on its panel's own row
      const p = option.panels[i % option.panels.length];
      return {
        label: gp.label,
        core: isBack ? '—' : G.CORES.find(c => c.key === p.core).label + (p.core === 'davey' && p.diecut ? ' · Diecut' : '') + (p.core === 'woodshop' && option.panels.length > 1 ? ' · ' + fmt(num(p.revealIn)) + ' sailcloth reveal' + (option.revealEdge ? ' (' + option.revealEdge + ')' : '') : ''),
        interior: [(gp.covering && gp.panelW && gp.panelH ? G.holdType(gp.hold).label + ' ' + G.formatSize(gp.panelW, gp.panelH) : p.core === 'woodshop' && !G.holdsSomething(gp) ? 'Bare' : G.holdType(gp.hold).label) + (G.holdType(gp.hold).board && C.holdSpec(option, i, 'hold').holdSize ? ' (' + C.holdSpec(option, i, 'hold').holdSize.toLowerCase() + ')' : ''), ...featuresOn(sideOf(option, i)).map(f => featureText(option, i, gp, f))].join(' · '),
        inserts: gp.hasInsert ? insertText(gp) : '—',
        offsets: gp.hasInsert ? G.formatOffset(gp.offsets.h) + ' × ' + G.formatOffset(gp.offsets.v) : '—',
        board: isBack ? '—' : G.formatSize(gp.boardW, geo.boardH) + (gp.matched ? ' (matched)' : ''),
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
      type: decorTitle(option, d) + (placeOf(option, d.side) ? ', ' + placeOf(option, d.side).label.toLowerCase() : ''), material: (mats.find(m => m.value === d.material) || { name: '—' }).name,
      artwork: artworkName(option, d) || '—', details: decorDetails(option, d) || '—',
    })));

    $('[data-drawing-slot]', page).append(buildDrawing(option, 'interior'));
    // The other side too, when there's something on it
    if (option.panels.some(p => G.holdsSomething(p.back)) || option.decoration.some(d => /^b/.test(d.side))) $('[data-drawing-slot]', page).append(buildDrawing(option, 'exterior'));
    return page;
  }

  /* --- InteriorBoardSheet ----------------------------------------------
     Same content rules as Core's BinderyInteriorBoardDocument.cs, read
     from the option's Corners and Tabs cards (one sheet for each, or one for
     each combination of board and corners when they're unlinked):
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

  function buildBoardSheets(option, heldBy) {
    const h = option.holds[heldBy], sets = new Map();
    // Carriers are made from their panel's board; their corners or tabs can differ
    const add = (kind, row, i, hold) => {
      const board = C.holdSpec(option, i, 'board');
      const spec = { holdSize: hold.holdSize, holdWrap: hold.holdWrap, boardType: board.boardType, boardWrap: board.boardType === 'Wrapped Board' ? board.boardWrap : '' };
      const key = JSON.stringify(spec);
      if (!sets.has(key)) sets.set(key, { spec, boards: [], carriers: [] });
      sets.get(key)[kind].push(row);
    };
    G.panelsWith(option, heldBy).forEach(i => {
      const p = sideOf(option, i);
      if (G.sized(p.insert)) add('boards', { ...p.insert, count: 1 }, i, C.holdSpec(option, i, 'hold'));
      p.carriers.filter(G.sized).forEach(c => add('carriers', { ...c, count: Math.ceil(num(c.count) / INSERTS_PER_CARRIER) }, i, h.links.hold ? h : c.spec));
    });
    // This card's own note first, then any other card's, by name
    const instructions = noteOwners(option, 'boards').filter(x => !/^hold:(corners|tabs)$/.test(x.owner) || x.owner === 'hold:' + heldBy)
      .sort((x, y) => (y.owner === 'hold:' + heldBy) - (x.owner === 'hold:' + heldBy)).map(x => (x.owner === 'hold:' + heldBy ? '' : x.name + ': ') + x.text).join('\n');
    return [...sets.values()].map((set, i, all) => buildBoardSheet(option, heldBy, set, instructions, 'Page ' + (i + 1) + ' of ' + all.length));
  }

  function buildBoardSheet(option, heldBy, { spec: b, boards, carriers }, instructions, pageOf) {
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
      detail: job.detailNum ? ' (Detail ' + job.detailNum + ')' : '',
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
      instructions, pageOf,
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
    listInto($('[data-list="boards"]', page), bySize(boards).map(([d, count], i) => ({
      type: label, size: 'SIZE ' + (i + 1) + ':', dims: d, qty: '(QTY: ' + (qty ? count * qty : '—') + ')',
    })));
    // Legacy quirk kept: no closing inch mark after the carrier height
    listInto($('[data-list="carriers"]', page), bySize(carriers).map(([d, count]) => ({ dims: d.replace(/"$/, ''), qty: '(QTY: ' + (qty ? count * qty : '—') + ')' })));
    const show = { hasWrap: wrapped, davey: heldBy === 'tabs' && option.panels.length === 1, hasCarriers: !!carriers.length, hasInstructions: !!instructions };
    $$('[data-show-sheet]', page).forEach(el => Proto.show(el, show[el.dataset.showSheet]));
    return page;
  }

  /* ── Artwork ─────────────────────────────────────────────────────── */

  function guessLabel(name) {
    const hit = lib.labels.find(l => name.toLowerCase().includes(l.toLowerCase()));
    return hit || name;
  }

  async function handleFiles(files) {
    state.proofView = 'proof';   // so you see the art you just added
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
          Toastr.error(window.ArtworkFile.isIllustrator(file) ? 'Illustrator files go on a decoration. Drop it on the decoration’s card.' : file.name + ' isn’t a PSD, PNG, JPG or .opt file.');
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
    if (output === 'boards') return ['corners', 'tabs'].flatMap(h => buildBoardSheets(option, h)).map(p => [p, option, 'boards']);
    if (output === 'art') return productionPages(option, i).map(page => [page, option, 'art']);
    return [];
  }

  let saving = false;

  async function save(outputs, name) {
    if (saving) return;   // the last one is still being prepared
    const root = $('[data-print-root]');
    saving = true;
    try {
      const pages = [];
      state.options.forEach((option, i) => outputs.forEach(o => pages.push(...pagesFor(o, option, i))));
      if (!pages.length) { Toastr.warning('Nothing to save: ' + outputs.map(o => OUTPUT_NAMES[o].toLowerCase()).join(', ') + ' has no pages yet.'); return; }
      root.replaceChildren(...pages.map(p => p[0]));
      root.classList.add('is-preparing');
      const drawn = $$('svg image', root).map(el => Object.assign(new Image(), { src: el.getAttribute('href') }));   // artwork files in a drawing
      await Promise.all([...$$('img', root), ...drawn].map(img => img.decode().catch(() => {})));
      pages.forEach(([page, option, type]) => {
        if (type === 'proof') fitProofImages(page, option);
        if (type === 'art') fitProductionImages(page, option);
        if (type === 'sheet') fitSheetDrawing(page);
      });
      await PrintImages.prepare(root);   // print-sized copies, so the PDF can be emailed
      await document.fonts.ready;
      printPages(root, (state.job.number || 'Job') + ' ' + name);
    } catch (err) {
      console.error(err);
      Toastr.error('Couldn’t save the ' + name.toLowerCase() + '. Refresh the page and try again.');   // the details are in the console
    } finally {
      root.classList.remove('is-preparing');
      saving = false;
    }
  }

  // The dialog can open late (Chrome waits for anything still loading), so the
  // page is put back when printing ends, not when print() returns
  function printPages(root, fileName) {
    const title = document.title;
    document.title = fileName;   // the PDF's file name
    document.body.classList.add('mcs-printing');
    window.addEventListener('afterprint', () => {
      document.body.classList.remove('mcs-printing');
      document.title = title;
    }, { once: true });
    window.print();
  }

  const saveDefault = () => {
    const set = SAVE_SETS[state.job.stage];
    return save(set.outputs, state.job.stage === 'Proof' ? 'Rendering' : state.job.stage + ' Set');
  };
  const saveOutput = output => save([output], OUTPUT_NAMES[output]);

  /* ── EditPanel ──────────────────────────────────────────────────────
     Always open beside the preview, showing the selected option. Edits
     write to state as you type, so the preview updates beside it. */

  function selectTab(tab) {
    state.tab = tab;
    $$('[data-mcs-tab]').forEach(b => b.classList.toggle('active', b.dataset.mcsTab === tab));
    $$('[data-mcs-tab-panel]').forEach(p => p.classList.toggle('active', p.dataset.mcsTabPanel === tab));
    Proto.show($('[data-jump-links]'), tab === 'construction');
    const body = $('[data-editor-body]');
    body.scrollTop = 0;   // each tab starts at its top
    jumpedTo = null;
    markSection();
  }

  /* JumpLinks (Construction): click to scroll to a section; the link for the
     section you're in is highlighted. A clicked link stays highlighted until
     you scroll yourself, since a short last section can't reach the top. */
  let jumpedTo = null;

  function jumpToSection(name) {
    jumpedTo = name;
    markSection();
    $('[data-jump-target="' + name + '"]').scrollIntoView({ block: 'start', behavior: 'smooth' });
  }

  function markSection() {
    if (state.tab !== 'construction') return;
    const body = $('[data-editor-body]');
    const line = $('[data-editor-head]').getBoundingClientRect().bottom + 40;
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
    const body = $('[data-editor-body]');
    body.addEventListener('scroll', markSection, { passive: true });
    ['wheel', 'touchmove', 'pointerdown', 'keydown'].forEach(type =>
      body.addEventListener(type, () => { jumpedTo = null; }, { passive: true }));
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

    if (el.hasAttribute('data-art-file')) {
      if (!changed) return;
      addArtFile(option, rowById(option.decoration, el), el.files[0]);
      el.value = '';
      return;
    }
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
    if (el.hasAttribute('data-job-detail')) {
      if (!changed) return;
      pickDetail(el.value);
      structural = true;
    } else if (el.dataset.input) {
      setPath(state, el.dataset.input, valueOf(el));
      if (el.dataset.input === 'job.number' && changed) lookupJob();
    } else if (el.hasAttribute('data-panel-custom')) {
      // Applied on change only, so typing "12" doesn't pass through 1 panel
      if (!changed) return;
      const n = Math.round(num(el.value));
      if (n >= 1) { setGatefold(option, false); setPanelCount(option, Math.min(n, Number(el.max))); }
      structural = true;
    } else if (el.hasAttribute('data-covering-input')) {
      const i = Number(el.closest('[data-panel-index]').dataset.panelIndex);
      const size = sideOf(option, i).size;
      const key = el.dataset.coveringInput;
      const typed = num(el.value) > 0 ? Number(el.value) : '';
      const read = () => G.compute(option).sides[i][key === 'w' ? 'panelW' : 'panelH'];
      if (changed) {
        // Typed what it already works out to: leave it calculated
        size[key] = '';
        if (typed && Math.abs(read() - typed) > 1e-6) size[key] = typed;
        el.value = inchValue(read());
      } else size[key] = typed;
      renderDerived();
      return;
    } else if (el.dataset.coverInput) {
      const key = el.dataset.coverInput, typed = num(el.value) > 0 ? Number(el.value) : '';
      setCoverSize(option, key, typed);
      if (changed) {
        el.value = inchValue(G.foldedSize(G.compute(option))[key]);   // left blank: the calculated size
      }
      renderDerived();
      return;
    } else if (el.hasAttribute('data-size-input')) {
      const field = el.closest('[data-size-field]');
      const typed = num(el.value) > 0 ? Number(el.value) : '';
      setSize(option, field, typed);
      renderDerived();
      if (changed) {
        // Left blank: shows the calculated size
        const geo = G.compute(option);
        const isHeight = field.dataset.sizeField === 'height';
        const gp = isHeight ? null : geo.panels[Number(field.dataset.index)];
        el.value = inchValue(isHeight ? geo.boardH : gp.boardW);
      }
      return;
    } else if (el.hasAttribute('data-reveal-input')) {
      const p = option.panels[indexOf(el)];
      p.revealIn = changed ? Math.max(REVEAL_MIN, num(el.value)) : num(el.value);
      if (changed) el.value = p.revealIn;
    } else if (el.hasAttribute('data-add-to-panel')) {
      if (!changed || !el.value) return;
      const [kind, what] = el.value.split(':');
      if (kind === 'decor') placing = { type: what, option: option.id };   // drawn next (wireDrawing)
      else {
        const f = addFeature(sideOf(option, Number(el.closest('[data-panel-index]').dataset.panelIndex)), what);
        selectedBox = f.id;
        renderEditor();
        jumpToPart('feature:' + f.id);
        return;
      }
      structural = true;
    } else if (el.hasAttribute('data-eyelet-custom')) {
      const b = bindingById(option, el.closest('[data-binding-card]').dataset.id);
      if (num(el.value) > 0) b.eyeletCount = Math.round(num(el.value));
      structural = true;
    } else if (el.matches(FIELDS)) {
      const ref = fieldRef(el);
      if (!ref) return;
      const covered = C.exteriorCover(option);
      if (changed && el.dataset.carrierInput === 'count') el.value = between(Math.ceil(num(el.value) / INSERTS_PER_CARRIER), 1, MAX_CARRIERS) * INSERTS_PER_CARRIER;   // whole carriers only
      ref.set(valueOf(el));
      followCover(option, covered);
      // Selects and checkboxes change which fields and options show
      structural = el.tagName === 'SELECT' || el.type === 'checkbox' || el.dataset.optionInput === 'center';   // its own Components row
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

  const detailOf = job => job.details.find(d => String(d.num) === String(job.detailNum));
  function pickDetail(detailNum) {
    state.job.detailNum = detailNum;
    state.job.quantity = (detailOf(state.job) || {}).quantity || '';
  }

  function lookupJob() {
    const id = Number(state.job.number);
    if (!id || !window.MockData) return;
    MockData.ready.then(db => {
      const job = db.find('jobs', id);
      if (!job) {
        if (state.job.details.length) { state.job.details = []; pickDetail(''); renderEditor(); }
        return;
      }
      const customer = db.find('customers', job.customerId);
      const group = customer && customer.managementGroupId ? db.find('customers', customer.managementGroupId) : null;
      state.job.description = state.job.description || job.jobDescription || '';
      state.job.property = state.job.property || (customer ? customer.name : '');
      state.job.managementGroup = state.job.managementGroup || (group ? group.name : '');
      state.job.customerId = customer ? customer.id : '';
      state.job.customerName = customer ? customer.name : '';
      state.job.approvedDate = job.productionApprovedDate || '';
      state.job.lastModifiedBy = job.lastModifiedBy || '';
      state.job.details = db.where('job-details', 'jobId', id).map(d => ({ num: d.detailNum, description: d.detailGeneralData.description || '', quantity: d.detailGeneralData.quantity || '' }));
      // One detail picks itself. With several (a cover and its inserts, say) someone has to.
      pickDetail(state.job.details.length === 1 ? state.job.details[0].num : '');
      renderEditor();
      if (!EMBEDDED) Toastr.success('Filled from job ' + id);
    });
  }

  function onClick(e) {
    if (!e.target.closest('[data-page-style-picker]')) togglePageStyles(false);
    closeNoteMenus(e.target.closest('[data-note-menu]'));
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
      case 'select-option': state.selected = indexOf(btn); break;
      case 'add-option': {
        state.options.push(newOption());
        state.selected = state.options.length - 1;
        selectTab('construction');
        break;
      }
      case 'duplicate-option': {
        const i = indexOf(btn);
        const copy = structuredClone(state.options[i]);
        copy.id = newId();
        state.options.splice(i + 1, 0, copy);
        state.selected = i + 1;
        break;
      }
      case 'delete-option': {
        if (state.options.length === 1) { Toastr.warning('A job needs at least one option.'); return; }
        state.options.splice(state.selected, 1);
        state.selected = Math.min(state.selected, state.options.length - 1);
        break;
      }
      case 'reset-size': setSize(option, btn.closest('[data-size-field]'), ''); break;
      case 'add-hold': {
        // Every open panel; on a single panel only boards go on both sides
        const both = option.panels.length > 1 || G.holdType(btn.dataset.hold).board;
        // Each panel works out its own insert; they start linked when it's the same one
        const links = option.holds[btn.dataset.hold].links;
        links.insert = false;
        freePanels(option).slice(0, both ? undefined : 1).forEach(i => setHold(option, i, btn.dataset.hold));
        links.insert = new Set(G.panelsWith(option, btn.dataset.hold).map(i => { const { w, h } = sideOf(option, i).insert; return w + 'x' + h; })).size === 1;
        added = 'hold:' + btn.dataset.hold;
        break;
      }
      case 'remove-hold': G.panelsWith(option, holdOf(btn)).forEach(i => setHold(option, i, emptyHold(option, i))); break;
      case 'add-panel-hold': setHold(option, panelOf(btn), holdOf(btn)); break;
      case 'remove-panel-hold': setHold(option, panelOf(btn), emptyHold(option, panelOf(btn))); break;
      case 'reset-panel-size': sideOf(option, panelOf(btn)).size = { w: '', h: '' }; break;
      case 'copy-to-options': openCopy(btn.dataset.copy); return;
      case 'close-copy': window.closeModal('copy-options'); return;
      case 'confirm-copy': confirmCopy(); break;
      case 'toggle-link': toggleLink(option, btn.dataset.link, btn.closest('[data-hold]') && holdOf(btn)); break;
      case 'toggle-cover-flat': option.coverFlat = !option.coverFlat; break;
      case 'toggle-flat': { const b = rowById(option.bindings, btn); b.customFlat = !b.customFlat; break; }
      case 'add-binding-hardware': rowById(option.bindings, btn).hwOn = true; break;
      case 'toggle-note-menu': {
        const panel = $('.mcs-note-menu__panel', btn.closest('[data-note-menu]'));
        panel.hidden = !panel.hidden;
        btn.setAttribute('aria-expanded', String(!panel.hidden));
        return;
      }
      case 'add-note': {   // one it already has: just goes to it
        const key = ownerKeyOf(btn), notes = ownerOf(option, key).notes, note = btn.dataset.note;
        if (!(note in notes)) notes[note] = '';
        renderEditor();
        $('[data-mcs-tab-panel="construction"] [data-owner="' + key + '"] [data-note="' + note + '"] textarea').focus();
        return;
      }
      case 'remove-note': delete ownerOf(option, ownerKeyOf(btn)).notes[btn.closest('[data-note]').dataset.note]; break;
      case 'toggle-placement': { const d = rowById(option.decoration, btn); d.placementOn = !d.placementOn; break; }   // hides the fields, keeps what's in them
      case 'toggle-view': {   // off: back to the automatic view and material
        const own = ownerOf(option, ownerKeyOf(btn));
        own.viewOn = !own.viewOn;
        if (!own.viewOn) Object.assign(own, { artwork: '' }, 'materialPicked' in own ? { materialPicked: false } : {});
        break;
      }
      case 'add-carrier': addCarrier(option, panelOf(btn)); break;
      case 'add-carriers': G.panelsWith(option, holdOf(btn)).forEach(i => addCarrier(option, i)); break;
      case 'remove-carrier': {
        const p = sideOf(option, panelOf(btn));
        p.carriers = p.carriers.filter(c => c.id !== btn.closest('[data-carrier-id]').dataset.carrierId);
        break;
      }
      case 'add-binding': {
        const b = newBinding(btn.dataset.type);
        option.bindings.push(b);
        fillBinding(option, b);
        C.settlePicks(b);
        added = 'binding:' + b.id;
        break;
      }
      case 'add-hardware': {
        const h = { id: newId(), type: 'other', ...newExtras(), hwCatalog: btn.dataset.type, specs: {}, hwCount: 1, customNote: '', ...(btn.dataset.type === C.CUSTOM_CATALOG ? { name: '' } : {}) };
        C.settlePicks(h);
        option.hardware.push(h);
        added = 'hw:' + h.id;
        break;
      }
      case 'remove-hardware': option.hardware = option.hardware.filter(h => h.id !== btn.closest('[data-id]').dataset.id); break;
      case 'remove-binding': option.bindings = option.bindings.filter(b => b.id !== btn.closest('[data-id]').dataset.id); break;
      case 'add-exterior':
        option.links.general = false;   // the center or liner keeps its own from here
        if (option.exterior.length === 1 && option.exterior[0].fn === 'Full Wrap') option.exterior[0].fn = 'Front';   // it no longer covers everything
        option.exterior.push({ id: newId(), fn: option.exterior.length ? 'Back' : 'Full Wrap', name: '' }); break;
      case 'remove-exterior': option.exterior = option.exterior.filter(m => m.id !== btn.closest('[data-exterior-id]').dataset.exteriorId);
        if (option.exterior.length === 1) option.exterior[0].fn = C.exteriorCover(option);   // the only one covers it all
        break;
      case 'add-feature': addFeature(sideOf(option, panelOf(btn)), btn.dataset.feature); break;
      case 'remove-feature': {
        const p = sideOf(option, panelOf(btn));
        p.features = p.features.filter(f => f.id !== btn.closest('[data-feature-id]').dataset.featureId);
        break;
      }
      case 'add-decoration': {
        const d = newDecoration(btn.dataset.type);
        added = 'decor:' + d.id;
        // Starts on the front of the exterior; drag it on the drawing to move it
        if (option.images.length === 1) placeOnView(option, d, artworkChoices(option)[0].value);
        if (!placeOf(option, d.side)) putDecoration(option, d, viewPlaces(option, 'Exterior')[0]);
        option.decoration.push(d);
        break;
      }
      case 'use-art-size': useArt(option, rowById(option.decoration, btn)); break;
      case 'remove-art': rowById(option.decoration, btn).art = null; break;
      case 'remove-decoration': option.decoration = option.decoration.filter(d => d.id !== btn.closest('[data-id]').dataset.id); break;
      case 'cancel-placing': stopPlacing(); break;
      case 'flip-view': state.view = { interior: 'exterior', exterior: 'interior', front: 'back', back: 'front' }[state.view]; break;
      case 'fold-view':
        if (FOLDED.includes(state.view)) state.view = state.openView;   // back to the side it was open on
        else { state.openView = state.view; state.view = 'front'; }
        break;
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
      case 'toggle-save-menu': toggleSaveMenu(); return;
      case 'toggle-page-style': togglePageStyles(); return;
      case 'show-tier': selectTab('lead-time'); return;
      case 'jump-section': jumpToSection(btn.dataset.section); return;
      case 'save-default': saveDefault(); return;
      case 'save-output': saveOutput(btn.dataset.output); return;
      default: return;
    }
    renderEditor();
    if (added) showCard(added);
  }

  /* ── Drawing: click a part to go to its field ─────────────────────── */

  // data-jump-to → the row, card or field that edits that part
  function partField(key) {
    const [kind, id] = key.split(':');
    const form = $('[data-mcs-tab-panel="construction"]');
    const near = (sel, wrap) => { const el = $(sel, form); return el && el.closest(wrap); };
    switch (kind) {
      case 'panel': return $('[data-hold] :is([data-sides~="' + id + '"], [data-panel-index="' + id + '"])', form);
      case 'feature': return $('[data-feature-id="' + id + '"]', form);
      case 'hold': return $('[data-owner="hold:' + id + '"] [data-link-group="hold"]', form);
      case 'decor': return $('[data-owner="decor:' + id + '"]', form);
      case 'core': return $('[data-list="coreRows"] [data-panels~="' + id + '"]', form);
      case 'reveal': return $('[data-list="revealRows"] [data-panels~="' + id + '"]', form);
      case 'ext': return $('[data-exterior-id="' + id + '"]', form) || $('[data-action="add-exterior"]', form);   // no row yet: where to add it
      default: return generalLinked(current()) ? $('[data-exterior-id]', form) : near('#mcs-' + kind, '.mcs-material-row');   // liner, center
    }
  }

  function jumpToPart(key) {
    if (state.tab !== 'construction') selectTab('construction');
    const field = partField(key);
    if (field) showField(field);
  }

  // Scrolls to something in the edit panel and outlines it for a moment
  function showField(field) {
    jumpedTo = null;
    field.scrollIntoView({ block: field.offsetHeight > $('[data-editor-body]').clientHeight ? 'start' : 'center', behavior: 'smooth' });
    $$('.is-found').forEach(el => el.classList.remove('is-found'));
    void field.offsetWidth;   // restarts the highlight on a second click
    field.classList.add('is-found');
  }

  /* ── Drawing: decoration boxes and interior features ──────────────
     Decorations: drag on the cover to draw one (after picking it above a
     panel, or Draw on cover), drag the box to move it anywhere on the cover,
     drag a corner to resize it. Features: see drawFeatures. Works in inches:
     snaps to 1/8" and catches on the middle of what it's on. */

  function stopPlacing() { placing = null; draft = null; }

  const snap = v => Math.round(v / SNAP) * SNAP;
  const thousandth = v => Math.round(v * 1000) / 1000;
  const between = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  // A distance from one edge; blank when that centers it, so it stays centered if the panel changes size
  const placed = (v, size, room, reach) => (Math.abs(v - (room - size) / 2) <= reach ? '' : thousandth(v));

  // Turns a slit around its middle, keeping it on its panel
  function turnSlit(f, rot, panel) {
    const was = G.featureBox('slit', f, panel);
    f.rot = ((Math.round(rot) % 180) + 180) % 180;   // both ends are the same
    const now = G.slitSize(f.rot);
    if (f.right !== '') f.right = thousandth(between(snap(panel.w - (was.x + was.w / 2) - now.w / 2), 0, Math.max(0, panel.w - now.w)));
    if (f.top !== '') f.top = thousandth(between(snap(was.y + was.h / 2 - now.h / 2), 0, Math.max(0, panel.h - now.h)));
  }

  // Puts a decoration's box somewhere on the cover. The area under its middle
  // (a panel or a spine) is the one it's on.
  function putBox(option, d, box, reach) {
    const areas = areasOf(option, drawingFrame.geo), cover = coverOf(areas);
    const middle = box.x + box.w / 2;
    const over = areas.find(a => middle >= a.x && middle <= a.x + a.w) || areas.find(a => a.key === d.side) || areas[0];
    if (over.key !== d.side) putDecoration(option, d, over.key);
    const frame = frameOf(areas, d);
    const keep = frame === over.on ? frame : cover;   // on a wrapped or Lexide panel it stays on it
    const x = between(box.x, keep.x, Math.max(keep.x, keep.x + keep.w - box.w)), y = between(box.y, keep.y, Math.max(keep.y, keep.y + keep.h - box.h));
    Object.assign(d, { w: thousandth(box.w), h: thousandth(box.h), x: placed(inFrom(frame, x, box.w), box.w, frame.w, reach), y: placed(y - frame.y, box.h, frame.h, reach) });
  }

  function wireDrawing() {
    const canvas = $('[data-size-drawing]');
    let press = null;   // pointer down, not moved yet: { x, y, to }

    // The pointer, in inches from the drawing's top left
    const inchesAt = e => {
      const r = $('svg', canvas).getBoundingClientRect(), f = drawingFrame;
      return { x: (e.clientX - r.left - f.left) / f.perIn, y: (e.clientY - r.top - f.top) / f.perIn };
    };
    const redraw = () => { const geo = G.compute(current()); renderSizeEditor(current(), geo); syncFields(); fillPanelSizes(geo); };
    // To the nearest 1/8" from one edge
    const snapFrom = (v, edge) => edge + snap(v - edge);

    /* What a drag does. Each returns { id, move(at), undo } */

    // One corner stays put, the other follows the pointer
    const stretch = (at, start, bounds, min) => {
      const end = { x: between(snapFrom(at.x, bounds.x), bounds.x, bounds.x + bounds.w), y: between(snapFrom(at.y, bounds.y), bounds.y, bounds.y + bounds.h) };
      if (min) {
        end.x = min.west ? Math.min(end.x, start.x - BOX_MIN) : Math.max(end.x, start.x + BOX_MIN);
        end.y = min.north ? Math.min(end.y, start.y - BOX_MIN) : Math.max(end.y, start.y + BOX_MIN);
      }
      return { x: Math.min(start.x, end.x), y: Math.min(start.y, end.y), w: Math.abs(end.x - start.x), h: Math.abs(end.y - start.y) };
    };

    function drawNew(from) {
      const areas = areasOf(current(), drawingFrame.geo), cover = coverOf(areas);
      if (!fitsIn({ ...from, w: 0, h: 0 }, cover)) return null;
      const on = areas.map(a => a.on).find(p => p && fitsIn({ ...from, w: 0, h: 0 }, p));   // starts on a wrapped or Lexide panel
      const bounds = on || cover;
      const start = { x: snapFrom(from.x, bounds.x), y: snapFrom(from.y, bounds.y) };
      return { id: 'draft', isNew: true, move: at => {
        draft = { ...newDecoration(placing.type), id: 'draft' };
        putBox(current(), draft, stretch(at, start, bounds), 1e-3);
      } };
    }

    function dragDecoration(d, corner, from) {
      const option = current(), was = { ...d };
      const areas = areasOf(option, drawingFrame.geo), frame = frameOf(areas, d), rel = boxOf(d, frame);
      const box = { ...rel, x: frame.x + rel.x, y: frame.y + rel.y };
      const bounds = areas.some(a => a.on === frame) ? frame : coverOf(areas);
      const west = corner && corner.includes('w'), north = corner && corner.includes('n');
      return { id: d.id, undo: () => Object.assign(d, was), move: at => {
        if (corner) putBox(option, d, stretch(at, { x: west ? box.x + box.w : box.x, y: north ? box.y + box.h : box.y }, bounds, { west, north }), 1e-3);
        else {
          // Snaps from the edge of whatever is under its middle
          const x = box.x + at.x - from.x, y = box.y + at.y - from.y;
          const middle = x + box.w / 2, over = areas.find(a => middle >= a.x && middle <= a.x + a.w) || frame;
          const edge = over.key === d.side ? frameOf(areas, d) : over.on || over;
          const near = Math.abs(middle - edge.x - edge.w / 2) <= SNAP, nearY = Math.abs(y + box.h / 2 - edge.y - edge.h / 2) <= SNAP;
          putBox(option, d, { ...box, x: near ? edge.x + (edge.w - box.w) / 2 : edge.edge === 'left' ? snapFrom(x, edge.x) : snapFrom(x + box.w, edge.x + edge.w) - box.w, y: nearY ? edge.y + (edge.h - box.h) / 2 : snapFrom(y, edge.y) }, 1e-3);
        }
      } };
    }

    function dragFeature(f, side, corner, from) {
      const gp = drawingFrame.geo.panels.find(p => p.side === side), panel = partRect(gp, drawingFrame.geo.boardH);
      const shape = C.featureShape(f), was = { ...f };
      const box = G.featureBox(shape, f, panel, G.outerEdge(current(), side));
      const pocket = shape === 'angled' || shape === 'flat';
      if (pocket && !corner) return null;   // always on the bottom edge
      return { id: f.id, undo: () => Object.assign(f, was), move: at => {
        const up = snap(panel.y + panel.h - at.y);
        if (corner === 'top') f.h = between(up, Math.max(BOX_MIN, box.low || 0), panel.h);
        else if (corner === 'low') f.low = between(up, 0, box.high);
        else if (corner === 'rotate') {
          const angle = Math.atan2(at.y - panel.y - box.y - box.h / 2, at.x - panel.x - box.x - box.w / 2) * 180 / Math.PI - 90;   // the handle hangs from the bottom
          Object.assign(f, was);
          turnSlit(f, Math.round(angle / 15) * 15, panel);
        } else {
          if (shape === 'loop') f.edge = at.x < panel.x + panel.w / 2 ? 'left' : 'right';   // drag it across to switch edges
          const right = panel.w - box.x - box.w - (at.x - from.x), top = box.y + at.y - from.y;
          const go = (v, size, room) => (Math.abs(v - (room - size) / 2) <= SNAP ? '' : thousandth(between(snap(v), 0, Math.max(0, room - size))));
          if (shape !== 'loop') f.right = go(right, box.w, panel.w);
          f.top = go(top, box.h, panel.h);
        }
      } };
    }

    canvas.addEventListener('pointerdown', e => {
      if (e.button !== 0 || !drawingFrame) return;
      const at = inchesAt(e), option = current();
      if (placing) {
        dragging = drawNew(at);
        if (!dragging) return;
        e.preventDefault();
        canvas.setPointerCapture(e.pointerId);
        return;
      }
      const part = e.target.closest('[data-jump-to]');
      press = part ? { x: e.clientX, y: e.clientY, to: part.dataset.jumpTo } : null;
      if (FOLDED.includes(state.view)) return;
      const box = e.target.closest('[data-decor-id], [data-feature-box]');
      if (!box) return;
      const corner = e.target.dataset.corner;
      if (box.dataset.decorId) dragging = dragDecoration(option.decoration.find(d => d.id === box.dataset.decorId), corner, at);
      else {
        const side = Number(box.dataset.side);
        dragging = dragFeature(sideOf(option, side).features.find(f => f.id === box.dataset.featureBox), side, corner, at);
      }
      if (!dragging) return;
      e.preventDefault();
      canvas.setPointerCapture(e.pointerId);   // keeps following outside the drawing
    });

    canvas.addEventListener('pointermove', e => {
      if (!dragging) return;
      if (press) {
        if (Math.hypot(e.clientX - press.x, e.clientY - press.y) < 4) return;   // still a click
        press = null;
        selectedBox = dragging.id;
      }
      dragging.move(inchesAt(e));
      redraw();
    });

    canvas.addEventListener('pointerup', () => {
      const done = dragging, clicked = press;
      dragging = press = null;
      if (clicked) {
        selectedBox = /^(decor|feature):/.test(clicked.to) ? clicked.to.split(':')[1] : '';
        redraw();
        jumpToPart(clicked.to);
        return;
      }
      if (!done) return;
      if (!done.isNew) {
        const moved = current().decoration.find(x => x.id === done.id);
        if (moved) moved.placementOn = true;   // its new size and place show on its card
        renderEditor();
        return;
      }
      if (!draft || draft.w < BOX_MIN || draft.h < BOX_MIN) { draft = null; redraw(); return; }   // too small to mean it; try again
      const option = current();
      let d = option.decoration.find(x => x.id === placing.id);
      if (!d) {
        d = newDecoration(placing.type);
        option.decoration.push(d);
      }
      const { w, h, x, y, side, material } = draft;
      Object.assign(d, { w, h, x, y, side, material, materialPicked: false, placementOn: true });
      keepView(option, d);
      stopPlacing();
      selectedBox = d.id;
      renderEditor();
      jumpToPart('decor:' + d.id);   // its details are filled in there
    });

    canvas.addEventListener('pointercancel', () => {
      if (dragging && dragging.undo) dragging.undo();
      dragging = press = draft = null;
      renderEditor();
    });
  }

  const showCard = key => $('[data-mcs-tab-panel="construction"] [data-owner="' + key + '"]').scrollIntoView({ block: 'nearest', behavior: 'smooth' });

  // Segmented toggle: job stage, panel count, page, image layout, held by
  function onSeg(btn, option) {
    const v = btn.dataset.value;
    if ('segProofView' in btn.dataset) state.proofView = v;
    else if (btn.dataset.segJob) state.job[btn.dataset.segJob] = v;
    else if (btn.dataset.segOpt === 'panelCount') {
      setPanelCount(option, v === 'gatefold' ? 3 : Number(v));
      setGatefold(option, v === 'gatefold');
    }
    else if (btn.dataset.segOpt) option[btn.dataset.segOpt] = v;
    else if (btn.dataset.segBinding) {
      const b = rowById(option.bindings, btn), key = btn.dataset.segBinding;
      b[key] = b[key] === v ? '' : v;   // click again to clear
    }
    else if (btn.dataset.segDecor) {
      const d = rowById(option.decoration, btn);
      const key = btn.dataset.segDecor;
      d[key] = d[key] === btn.dataset.value ? '' : btn.dataset.value;   // click again to clear
    }
    else if (btn.dataset.segFeature) {
      const f = sideOf(option, Number(btn.closest('[data-panel-index]').dataset.panelIndex)).features.find(x => x.id === btn.closest('[data-feature-id]').dataset.featureId);
      f[btn.dataset.segFeature] = v;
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
    wireArtDrop($('[data-list="decoration"]'));
  }

  const hasFiles = e => [...e.dataTransfer.types].includes('Files');

  // Files dropped on a decoration's card (cards are rebuilt, so the list listens)
  function wireArtDrop(list) {
    const cardAt = e => { const card = e.target.closest('[data-decor-card]'); return card; };
    const mark = card => $$('[data-decor-card]', list).forEach(c => c.classList.toggle('is-dragover', c === card));
    list.addEventListener('dragover', e => {
      if (!hasFiles(e)) return;
      e.preventDefault();   // a file that misses a card shouldn't open in the browser
      const card = cardAt(e);
      e.dataTransfer.dropEffect = card ? 'copy' : 'none';
      mark(card);
    });
    list.addEventListener('dragleave', e => { if (!list.contains(e.relatedTarget)) mark(null); });
    list.addEventListener('drop', e => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      const card = cardAt(e), option = current();
      mark(null);
      if (card) addArtFile(option, option.decoration.find(d => d.id === card.dataset.id), e.dataTransfer.files[0]);
    });
  }

  function wireFileDrop(zone) {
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

  /* ── Embed: the job page's Construction aside ─────────────────────
     The job page includes the workspace and calls window.IntegratedMcs.
     open(): loads the job and draws; close(): puts away open menus. */
  window.IntegratedMcs = {
    open: id => {
      if (String(id) !== String(state.job.number)) { state.job.number = String(id); lookupJob(); }
      renderEditor();
    },
    close: () => { togglePageStyles(false); closeSaveMenu(); },
  };

  /* ── Init ────────────────────────────────────────────────────────── */

  document.addEventListener('DOMContentLoaded', async () => {
    state.options.push(newOption());
    document.addEventListener('input', onInput);
    document.addEventListener('change', onInput);
    copyBox().addEventListener('change', renderCopy);
    document.addEventListener('click', onClick);
    Combobox.optionsFor = comboOptions;
    document.addEventListener('combobox:enter', onCombo);
    // Escape closes one thing at a time: page colors, a suggestion list, then
    // the save menu (modal-shell.js would close the job page's aside at once)
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && copyBox().classList.contains('open')) {
        window.closeModal('copy-options');
        e.stopImmediatePropagation();
        return;
      }
      if (e.key === 'Escape' && placing) {   // stop drawing a decoration
        e.preventDefault();
        e.stopImmediatePropagation();
        stopPlacing();
        dragging = null;
        renderEditor();
        return;
      }
      const noteMenu = e.key === 'Escape' && $('.mcs-note-menu__panel:not([hidden])');
      if (noteMenu) {
        e.stopImmediatePropagation();
        closeNoteMenus();
        $('[data-action="toggle-note-menu"]', noteMenu.closest('[data-note-menu]')).focus();
        return;
      }
      if (e.key === 'Escape' && !$('[data-page-style-panel]').hidden) {
        e.stopImmediatePropagation();
        togglePageStyles(false);
        $('[data-action="toggle-page-style"]').focus();
        return;
      }
      if (e.key !== 'Escape') return;
      const box = e.target.closest && e.target.closest('.combobox.is-open');
      if (box && inTool(box)) Combobox.reset(box, true);
      else if (!$('[data-save-menu]').hidden) closeSaveMenu();
      else return;   // nothing of ours is open: the job page's full page aside can close
      e.preventDefault();
      e.stopImmediatePropagation();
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
    wireDropzone();
    wireJumpLinks();
    wireDrawing();
    // Print root sits on <body> so printing can hide everything else (job page too)
    document.body.append($('[data-print-root]'));
    window.addEventListener('sidenav:collapsed', applyRailCollapsed);
    new ResizeObserver(applyRailCollapsed).observe($('[data-workspace]'));
    selectTab(state.tab);
    // Any width change: window, sidebar, options rail
    new ResizeObserver(scalePreview).observe($('[data-preview-stage]'));
    new ResizeObserver(() => renderSizeEditor(current(), G.compute(current()))).observe($('[data-mechanical]'));
    renderEditor();
    await loadLibrary();
    if (EMBEDDED) { state.job.number = Proto.param('jobId') || ''; lookupJob(); }
    renderEditor();
  }, { once: true });
})();
