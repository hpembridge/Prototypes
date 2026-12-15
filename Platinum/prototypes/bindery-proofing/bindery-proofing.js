// ── Bindery Proofing — option editor behavior ──
// Everything here simulates what would become Angular state + event
// handlers. Markup lives in index.html (the option card and row
// <template>s); this file only:
//   1. tells each combobox where its suggestions come from (sheet data)
//   2. keeps one empty row at the bottom of every table (no Add buttons):
//      typing in it adds the next one; a row cleared of every value is
//      removed when focus leaves it
//   3. works out a material from its Name (Function suggestions, printed
//      name) and checks sizes
//   4. keeps one location form ("sub-form") per image on the page
//   5. turns an option into footer content, and saves / restores options
//
// Locations: each image on the option's page (Exterior, Interior…) gets its
// own location form with the four tables, and its own box in the footer.
// With no images there's one unlabeled form; the first image added takes it
// over, so specs typed before the art arrives aren't lost.
//
// Tables (per location):
//   Material    Name | Function
//   Inserts     Binding Type | Size | Count
//   Decoration  Name | Note
//   Other       Name | Note

(function () {
  'use strict';

  const form = document.getElementById('proof-form');
  const optionList = document.getElementById('option-list');
  const statusEl = document.getElementById('data-status');

  let DATA = null;          // shaped sheet data (see sheet-data.js)
  let MATERIAL_INDEX = null; // lower-case name → { material, list } (see indexMaterials)

  const ROW_TEMPLATES = {
    material: 'tpl-material-row',
    insert: 'tpl-insert-row',
    decoration: 'tpl-feature-row',
    other: 'tpl-feature-row',
  };

  const tpl = id => document.getElementById(id).content.firstElementChild.cloneNode(true);
  const cardsAll = () => [...optionList.querySelectorAll('[data-option]')];
  const valueOf = (root, sel) => {
    const el = root.querySelector(sel);
    return el ? el.value.trim() : '';
  };
  const comboValue = (row, sel) => {
    const el = row && row.querySelector(sel);
    return el ? el.dataset.value || '' : '';
  };


  // ══ 1. Materials: one Name list ═════════════════════════════════
  // Name suggests every material (Wood, Leather, Bookcloth…) and every entry
  // of the materials' Detail Lists (Bookcloth, Rockboard tabs). Whatever you
  // pick says which material it is, so:
  //   • Function suggests that material's functions (materials tab)
  //   • a Detail List entry prints its Customer Facing Name
  // A name on no list is fine: it prints as typed and suggests every function.

  function indexMaterials() {
    MATERIAL_INDEX = new Map();
    DATA.materials.forEach(material => MATERIAL_INDEX.set(material.name.toLowerCase(), { material, list: '' }));
    DATA.materials.forEach(material => {
      (DATA.detailLists[material.detailList] || []).forEach(name => {
        const key = name.toLowerCase();
        if (!MATERIAL_INDEX.has(key)) MATERIAL_INDEX.set(key, { material, list: material.detailList });
      });
    });
  }

  // → { material, list } or null
  function materialOf(row) {
    const name = valueOf(row, '.material-row__name input');
    return (MATERIAL_INDEX && MATERIAL_INDEX.get(name.toLowerCase())) || null;
  }

  // Grouped suggestions: each Detail List first (Bookcloth, then Rockboard,
  // in the materials tab's order), then the generic Materials (Wood, Leather…).
  // combobox.js caps each group separately, so Materials always shows.
  function materialNameOptions() {
    const options = [];
    const lists = [...new Set(DATA.materials.map(m => m.detailList).filter(l => DATA.detailLists[l]))];
    lists.forEach(list => DATA.detailLists[list].forEach(value => options.push({ value, group: list })));
    DATA.materials.forEach(m => options.push({ value: m.name, group: 'Materials' }));
    return options;
  }

  const bindingOf = row => DATA.bindingTypes.find(b => b.name === comboValue(row, '.insert-row__binding')) || null;

  window.Combobox.optionsFor = function (el) {
    // Saved in this browser — available even before the sheet loads
    if (el.dataset.source === 'savedManagementGroup') return window.SavedSuggestions.list('managementGroup').map(value => ({ value }));
    if (el.dataset.source === 'savedCustomer') return window.SavedSuggestions.list('customer').map(value => ({ value }));
    if (!DATA) return [];
    const row = el.closest('[data-row]');

    switch (el.dataset.source) {
      case 'materialNames':
        return materialNameOptions();
      case 'functions': {
        const hit = materialOf(row);
        return (hit ? hit.material.functions : DATA.functions).map(value => ({ value }));
      }
      case 'bindingTypes':
        return DATA.bindingTypes.map(b => ({ value: b.name }));
      case 'sizes': {
        // Standard and/or folded sizes, per the row's binding type (all sizes until one is picked)
        const b = bindingOf(row);
        return DATA.sizes
          .filter(sz => !b || (sz.folded ? b.folded : b.standard))
          .map(sz => ({ value: window.SizeFormat.format(sz, DATA.settings.inchMarks) }));
      }
      case 'insertCount': {
        // "Multiple" when the binding type allows it (sheet's "variable" column), or none is picked yet
        const b = bindingOf(row);
        return !b || b.variable ? [{ value: 'Multiple' }] : [];
      }
      case 'decorations':
        return DATA.features.filter(f => f.type === 'Decoration').map(f => ({ value: f.name }));
      case 'others':
        return DATA.features.filter(f => f.type !== 'Decoration').map(f => ({ value: f.name }));
      case 'imageLabels':   // proof image labels on the canvas (proof-page.js)
        return DATA.imageLabels.map(value => ({ value }));
    }
    return [];
  };


  // ══ Data-source status toast (prototype only) ═══════════════════

  function setStatus(state, text) {
    statusEl.dataset.state = state;
    statusEl.querySelector('.data-status__text').textContent = text;
    statusEl.querySelector('.data-status__icon').className = 'fa-solid data-status__icon ' + ({
      live: 'fa-circle-check',
      snapshot: 'fa-file-csv',
      fallback: 'fa-triangle-exclamation',
      error: 'fa-circle-xmark',
    })[state];
  }

  // Fade the toast out (after `delay` ms), then hide it.
  function dismissStatus(delay) {
    setTimeout(() => {
      statusEl.classList.add('is-dismissed');
      const hide = () => { statusEl.hidden = true; };
      statusEl.addEventListener('transitionend', hide, { once: true });
      setTimeout(hide, 450);   // no transition (reduced motion)
    }, delay || 0);
  }
  statusEl.querySelector('[data-action="dismiss-status"]').addEventListener('click', () => dismissStatus());


  // ══ 2. Rows: always one empty row at the bottom ═════════════════

  const tables = card => [...card.querySelectorAll('[data-rows]')];
  const rowsOf = tbody => [...tbody.querySelectorAll(':scope > [data-row]')];

  const isBlank = row => [...row.querySelectorAll('input')].every(i => !i.value.trim());

  function newRow(tbody) {
    const type = tbody.dataset.rows;
    const row = tpl(ROW_TEMPLATES[type]);
    row.dataset.row = type;
    if (type === 'decoration' || type === 'other') {
      const combo = row.querySelector('.feature-row__name');
      combo.dataset.source = type === 'decoration' ? 'decorations' : 'others';
      const input = combo.querySelector('input');
      input.placeholder = type === 'decoration' ? 'Decoration' : 'Other';
      input.setAttribute('aria-label', input.placeholder);
    }
    row.querySelectorAll('[data-combobox]').forEach(window.Combobox.setup);
    tbody.appendChild(row);
    setRowState(row);
    return row;
  }

  // Blank rows can't be dragged (the empty one always stays at the bottom)
  function setRowState(row) {
    const blank = isBlank(row);
    row.classList.toggle('is-blank', blank);
    if (blank) row.removeAttribute('data-sortable-item');
    else row.setAttribute('data-sortable-item', '');
    row.querySelector('[data-drag-handle]').tabIndex = blank ? -1 : 0;
  }

  // Exactly one blank row, at the bottom
  function ensureTrailingRow(tbody) {
    const rows = rowsOf(tbody);
    const last = rows[rows.length - 1];
    if (!last || !isBlank(last)) newRow(tbody);
  }

  // Focus left a row: if it's blank (and not the last), it goes
  function tidyRow(row) {
    const tbody = row.parentElement;
    if (!tbody) return;
    const rows = rowsOf(tbody);
    if (isBlank(row) && row !== rows[rows.length - 1]) row.remove();
    else setRowState(row);
    ensureTrailingRow(tbody);
  }


  // ══ 3. Field rules ══════════════════════════════════════════════

  // Name picked or typed: a Function that this material doesn't have is cleared
  function onNameCommit(row) {
    const hit = materialOf(row);
    const fnEl = row.querySelector('.material-row__function');
    if (hit && fnEl.dataset.value && !hit.material.functions.includes(fnEl.dataset.value)) {
      window.Combobox.setValue(fnEl, '');
    }
  }

  // Size: checked and formatted when you leave it (any W x H, not just the list)
  function commitSize(row) {
    const el = row.querySelector('.insert-row__size');
    const input = el.querySelector('input');
    const typed = input.value.trim();
    const error = row.querySelector('[data-size-error]');
    error.hidden = true;
    input.setAttribute('aria-invalid', 'false');
    if (!typed) return;
    const result = window.SizeFormat.parse(typed, { inchMarks: DATA && DATA.settings.inchMarks });
    if (!result.ok) {
      error.hidden = false;
      input.setAttribute('aria-invalid', 'true');
      return;
    }
    window.Combobox.setValue(el, result.text);
  }


  // ══ Options ═════════════════════════════════════════════════════

  // proof-page.js listens for these to update the Pages panel and selection
  function announce(type, detail) {
    document.dispatchEvent(new CustomEvent(type, { detail }));
  }

  function prepareLocation(loc) {
    tables(loc).forEach(tbody => {
      rowsOf(tbody).forEach(row => {
        row.querySelectorAll('[data-combobox]').forEach(window.Combobox.setup);
        setRowState(row);
      });
      ensureTrailingRow(tbody);
    });
    syncSections(loc);
    renderLocationHeader(loc);
  }

  // Inserts, Decoration and Other start hidden behind "Add …" buttons. A
  // section with rows (reloaded or duplicated) shows; once shown it stays.
  function syncSections(loc) {
    loc.querySelectorAll('[data-optional-section]').forEach(section => {
      if (rowsOf(section.querySelector('tbody')).some(r => !isBlank(r))) section.hidden = false;
      loc.querySelector('[data-action="section-show"][data-section="' + section.dataset.optionalSection + '"]').hidden = !section.hidden;
    });
  }

  function showSection(btn) {
    const loc = btn.closest('[data-location]');
    loc.querySelector('[data-optional-section="' + btn.dataset.section + '"]').hidden = false;
    syncSections(loc);
    const first = loc.querySelector('[data-rows="' + btn.dataset.section + '"] input');
    if (first) first.focus();
  }

  function prepareCard(card) {
    if (!locationsOf(card).length) newLocation(card);
    locationsOf(card).forEach(prepareLocation);
  }


  // ══ 4. Locations: one form per image ════════════════════════════
  // A location form is tied to its image by data-image-id (stable when the
  // image is renamed or moved). It also keeps the image's label (footer box
  // title) and file name (so a reloaded proof's forms find their images again).
  //   data-image-id  the image on the page ('' = none yet)
  //   data-label     Cover, Interior… ('' = the unlabeled form)
  //   data-file      cover.psd ('' = the unlabeled form)

  const locationsOf = card => [...card.querySelectorAll('[data-location]')];
  const hasSpecs = loc => tables(loc).some(tbody => rowsOf(tbody).some(r => !isBlank(r)));

  // entry (optional): { label, file } from a reloaded proof. Pass
  // fillFirst when rows are about to be added (the empty rows come after).
  function newLocation(card, entry, fillFirst) {
    const loc = tpl('tpl-location-form');
    loc.dataset.label = (entry && entry.label) || '';
    loc.dataset.file = (entry && entry.file) || '';
    card.querySelector('[data-locations]').appendChild(loc);
    if (!fillFirst) prepareLocation(loc);
    return loc;
  }

  // Title, plus the "Image not added" note and ✕ for a reloaded location
  // whose image hasn't come back yet
  function renderLocationHeader(loc) {
    const pending = !loc.dataset.imageId && !!loc.dataset.file;
    loc.querySelector('[data-location-title]').textContent = loc.dataset.label || 'Specs';
    loc.querySelector('[data-location-pending]').hidden = !pending;
    loc.querySelector('[data-location-file]').textContent = loc.dataset.file || '';
    loc.querySelector('[data-action="location-remove"]').hidden = !pending;
    loc.setAttribute('aria-label', loc.dataset.label || 'Specs');
  }

  // Bring an option's location forms in line with its images (proof-page.js
  // calls this whenever images are added, removed, renamed or reordered).
  //   images: [{ id, label, file }] in page order. An image with extra labels
  //   comes in once per label (same file, ids like "4" and "4-1").
  function syncLocations(card, images) {
    const ids = images.map(i => String(i.id));
    const byImage = id => locationsOf(card).find(l => l.dataset.imageId === id);

    // Image removed → its form goes too
    locationsOf(card).filter(l => l.dataset.imageId && !ids.includes(l.dataset.imageId)).forEach(l => l.remove());

    images.forEach(image => {
      const id = String(image.id);
      let loc = byImage(id);
      if (!loc) {
        // A reloaded form with this file name (and label, since one file can
        // have several), else the unlabeled form, else a new one
        const free = locationsOf(card).filter(l => !l.dataset.imageId);
        const file = (image.file || '').toLowerCase();
        const sameFile = l => (l.dataset.file || '').toLowerCase() === file;
        loc = (file && free.find(l => sameFile(l) && l.dataset.label === image.label)) ||
          (file && free.find(sameFile)) ||
          free.find(l => !l.dataset.file) ||
          newLocation(card);
        loc.dataset.imageId = id;
      }
      loc.dataset.label = image.label;
      loc.dataset.file = image.file || '';
    });

    if (!locationsOf(card).length) newLocation(card);

    // Image order, then any not tied to an image. Only moved when the order
    // is off, so a field you're typing in doesn't lose focus.
    const box = card.querySelector('[data-locations]');
    const order = [...ids.map(byImage), ...locationsOf(card).filter(l => !l.dataset.imageId)];
    if (order.some((l, i) => box.children[i] !== l)) order.forEach(l => box.appendChild(l));

    locationsOf(card).forEach(renderLocationHeader);
  }

  // A duplicated option's images get new ids: point its forms at them
  function remapImages(card, idMap) {
    locationsOf(card).forEach(l => {
      if (l.dataset.imageId && idMap[l.dataset.imageId]) l.dataset.imageId = idMap[l.dataset.imageId];
    });
  }

  // ✕ on a reloaded location whose image never came back
  function removeLocation(loc) {
    const card = loc.closest('[data-option]');
    loc.remove();
    if (!locationsOf(card).length) newLocation(card);
  }

  function addOption() {
    const card = tpl('tpl-option-card');
    optionList.appendChild(card);
    prepareCard(card);
    announce('bp:option-added', { card });
    return card;
  }

  function removeOption(card) {
    const cards = cardsAll();
    if (cards.length === 1) return;   // always keep at least one option
    const index = cards.indexOf(card);
    card.remove();
    announce('bp:option-removed', { card, index });
  }

  // Duplicate: copy the option as it stands, right after it
  function duplicateOption(card) {
    const copy = card.cloneNode(true);
    // Typed values live on the elements, not in the markup, so copy them over
    const from = card.querySelectorAll('input');
    copy.querySelectorAll('input').forEach((el, i) => { el.value = from[i].value; });
    copy.querySelectorAll('.combobox__listbox').forEach(l => { l.hidden = true; });
    copy.querySelectorAll('.is-open, .is-dragging').forEach(el => el.classList.remove('is-open', 'is-dragging'));
    copy.querySelectorAll('[aria-expanded]').forEach(el => el.setAttribute('aria-expanded', 'false'));
    card.after(copy);
    prepareCard(copy);
    announce('bp:option-added', { card: copy, source: card });
    return copy;
  }


  // ══ Events (delegated) ══════════════════════════════════════════

  form.addEventListener('click', e => {
    const btn = e.target.closest('[data-action="location-remove"]');
    if (btn) removeLocation(btn.closest('[data-location]'));
    const add = e.target.closest('[data-action="section-show"]');
    if (add) showSection(add);
  });

  // Typing in a row: it's no longer blank → a new empty row below
  form.addEventListener('input', e => {
    const row = e.target.closest('[data-option] [data-row]');
    if (!row) return;
    if (e.target.closest('.insert-row__size')) row.querySelector('[data-size-error]').hidden = true;
    setRowState(row);
    ensureTrailingRow(row.parentElement);
  });

  // Focus left a row (not just moved to another field in it): tidy up
  form.addEventListener('focusout', e => {
    const row = e.target.closest('[data-option] [data-row]');
    if (!row) return;
    if (e.target.closest('.insert-row__size')) commitSize(row);
    if (e.target.closest('.material-row__name')) onNameCommit(row);
    if (e.relatedTarget && row.contains(e.relatedTarget)) return;
    // Let the combobox finish committing first
    setTimeout(() => tidyRow(row));
  });

  form.addEventListener('combobox:commit', e => {
    const row = e.target.closest('[data-option] [data-row]');
    if (!row) return;
    setRowState(row);
    ensureTrailingRow(row.parentElement);
    // Picked with Enter or a click (focus still here; Tab has already moved on): next field
    const input = e.target.querySelector('input');
    setTimeout(() => { if (document.activeElement === input && e.detail.value) focusNext(row, input); });
  });

  function focusNext(row, input) {
    const fields = [...row.querySelectorAll('input:not([disabled])')];
    const next = fields[fields.indexOf(input) + 1];
    if (next) next.focus();
  }

  // Management Group / Property Name (free text, saved suggestions):
  // Enter or clicking a suggestion just fills it in
  form.addEventListener('combobox:enter', e => {
    if (!e.target.closest('.job-details')) return;
    window.Combobox.setValue(e.target, e.detail.value);
    window.Combobox.reset(e.target, true);   // keep the text, close the list
    e.target.querySelector('input').dispatchEvent(new Event('change', { bubbles: true }));   // saved-suggestions.js, footer
  });

  // Free-text fields in the tables (Name, Size, Count, Decoration, Other):
  // Enter / clicking a suggestion fills it in and moves on to the next field
  form.addEventListener('combobox:enter', e => {
    const row = e.target.closest('[data-option] [data-row]');
    if (!row) return;
    window.Combobox.setValue(e.target, e.detail.value);
    window.Combobox.reset(e.target, true);   // keep the text, close the list
    if (e.target.matches('.insert-row__size')) commitSize(row);
    if (e.target.matches('.material-row__name')) onNameCommit(row);
    setRowState(row);
    ensureTrailingRow(row.parentElement);
    focusNext(row, e.target.querySelector('input'));
  });

  // Dragging rows: the blank row stays at the bottom
  form.addEventListener('sortable:change', e => {
    const tbody = e.target.closest('[data-rows]');
    if (!tbody) return;
    rowsOf(tbody).filter(isBlank).forEach(r => tbody.appendChild(r));
  });


  // ══ 5. Footer content (proof-page.js renders it) ════════════════
  // One box per location that has specs, in page order:
  //   [{ label, material: [text], inserts: [{ heading, items }], decoration: [text], other: [text] }]

  const isNumber = v => /^\d+$/.test(v);

  // "(1) 8.5 x 11 insert", "(2) 8.5 x 11 inserts", "Multiple 8.5 x 11 inserts", "8.5 x 11 inserts"
  function insertText(count, size) {
    if (isNumber(count)) return '(' + count + ') ' + size + (Number(count) === 1 ? ' insert' : ' inserts');
    return (count ? count + ' ' : '') + size + ' inserts';
  }

  // After "Corners hold": "(2) 4.25 x 11", "Multiple 4.25 x 11", "4.25 x 11"
  function singleInsertText(count, size) {
    if (isNumber(count)) return '(' + count + ') ' + size;
    return (count ? count + ' ' : '') + size;
  }

  // Note: a number → "Deboss x2" (x1 is left off); anything else → "Deboss (logo on front)"
  function featureText(name, note) {
    if (!note) return name;
    if (isNumber(note)) return Number(note) > 1 ? name + ' x' + note : name;
    return name + ' (' + note + ')';
  }

  const filledRows = (loc, type) => rowsOf(loc.querySelector('[data-rows="' + type + '"]')).filter(r => !isBlank(r));

  function footerFor(card) {
    return locationsOf(card).map(boxFor)
      .filter(box => box.material.length || box.inserts.length || box.decoration.length || box.other.length);
  }

  function boxFor(loc) {
    const filled = type => filledRows(loc, type);
    const box = { label: loc.dataset.label || '', material: [], inserts: [], decoration: [], other: [] };

    // Material: "Full Wrap: Majilite (#50)"
    filled('material').forEach(row => {
      const name = valueOf(row, '.material-row__name input');
      if (!name) return;
      const hit = materialOf(row);
      const shown = hit && hit.list ? customerName(hit.list, name) : name;   // Bookcloth/Rockboard → customer-facing
      const fn = valueOf(row, '.material-row__function input');
      box.material.push(fn ? fn + ': ' + shown : shown);
    });

    // Inserts, grouped by binding type: "Menu Cord holds:" + one line per size.
    // One size → one line: "Corners hold (2) 4.25 x 11"
    const groups = [];
    filled('insert').forEach(row => {
      const size = valueOf(row, '.insert-row__size input');
      const count = valueOf(row, '.insert-row__count input');
      const binding = valueOf(row, '.insert-row__binding input');
      if (!size && !binding) return;
      let group = groups.find(g => g.binding === binding);
      if (!group) {
        group = { binding, heading: binding ? binding + (/s$/i.test(binding) ? ' hold:' : ' holds:') : '', items: [] };
        groups.push(group);
      }
      if (size) group.items.push({ count, size });
    });
    box.inserts = groups.map(({ heading, items }) => {
      const title = heading.replace(/:$/, '');
      if (!items.length) return title;
      if (items.length === 1 && title) return title + ' ' + singleInsertText(items[0].count, items[0].size);
      return { heading, items: items.map(i => insertText(i.count, i.size)) };
    });

    ['decoration', 'other'].forEach(type => {
      filled(type).forEach(row => {
        const name = valueOf(row, '.feature-row__name input');
        if (name) box[type].push(featureText(name, valueOf(row, '.feature-row__note')));
      });
    });

    return box;
  }

  // A Detail List entry's Customer Facing Name, matched without case
  function customerName(list, name) {
    const names = DATA.customerNames[list] || {};
    const key = Object.keys(names).find(k => k.toLowerCase() === name.toLowerCase());
    return key ? names[key] : name;
  }


  // ══ Save / restore (embedded in the PDF by proof-page.js) ═══════

  // Option: { orientation, layout, locations: [{ label, file, materials, inserts, decorations, others }] }
  function serializeLocation(loc) {
    const filled = type => filledRows(loc, type);
    return {
      label: loc.dataset.label || '',
      file: loc.dataset.file || '',
      materials: filled('material').map(row => ({
        name: valueOf(row, '.material-row__name input'),
        fn: valueOf(row, '.material-row__function input'),
      })),
      inserts: filled('insert').map(row => ({
        binding: valueOf(row, '.insert-row__binding input'),
        size: valueOf(row, '.insert-row__size input'),
        count: valueOf(row, '.insert-row__count input'),
      })),
      decorations: filled('decoration').map(row => ({ name: valueOf(row, '.feature-row__name input'), note: valueOf(row, '.feature-row__note') })),
      others: filled('other').map(row => ({ name: valueOf(row, '.feature-row__name input'), note: valueOf(row, '.feature-row__note') })),
    };
  }

  function serializeOptions() {
    return cardsAll().map(card => ({
      orientation: card.dataset.orientation || 'landscape',
      layout: card.dataset.layout || 'row',
      locations: locationsOf(card).filter(l => l.dataset.file || hasSpecs(l)).map(serializeLocation),
    }));
  }

  // Version 6 options have locations. Version 5 options (one set of tables)
  // come back as one unlabeled location, which the first image takes over.
  function restoreOptions(options) {
    optionList.querySelectorAll('[data-option]').forEach(c => c.remove());
    const fill = (row, sel, value) => window.Combobox.setValue(row.querySelector(sel), value || '');

    const cards = (options.length ? options : [{}]).map(opt => {
      const card = tpl('tpl-option-card');
      if (opt.orientation === 'portrait') card.dataset.orientation = 'portrait';
      if (opt.layout === 'column') card.dataset.layout = 'column';
      optionList.appendChild(card);

      (opt.locations || [opt]).forEach(entry => {
        const loc = newLocation(card, entry, true);
        const add = type => newRow(loc.querySelector('[data-rows="' + type + '"]'));
        (entry.materials || []).forEach(m => {
          const row = add('material');
          fill(row, '.material-row__name', m.name);
          fill(row, '.material-row__function', m.fn);
        });
        (entry.inserts || []).forEach(r => {
          const row = add('insert');
          fill(row, '.insert-row__binding', r.binding);
          fill(row, '.insert-row__size', r.size);
          fill(row, '.insert-row__count', r.count);
        });
        [['decoration', entry.decorations], ['other', entry.others]].forEach(([type, list]) => (list || []).forEach(r => {
          const row = add(type);
          fill(row, '.feature-row__name', r.name);
          row.querySelector('.feature-row__note').value = r.note || '';
        }));
        prepareLocation(loc);   // adds the empty last rows
      });
      prepareCard(card);
      return card;
    });

    announce('bp:restored', { cards });
  }


  // ══ Init ════════════════════════════════════════════════════════

  async function init() {
    form.querySelectorAll('.job-details [data-combobox]').forEach(window.Combobox.setup);
    cardsAll().forEach(prepareCard);
    try {
      const { source, data } = await window.loadSheetData();
      DATA = data;
      indexMaterials();
      document.dispatchEvent(new CustomEvent('bp:ready'));   // proof-page.js re-renders
      setStatus(source, {
        live: 'Lists loaded live from the Google Sheet.',
        snapshot: 'Lists loaded from the CSV snapshot in data/ (no Google Sheet configured).',
        fallback: 'Couldn’t reach the Google Sheet — showing the CSV snapshot in data/.',
      }[source]);
      if (source === 'live') dismissStatus(1500);   // success fades out; warnings stay until dismissed
    } catch (err) {
      console.error(err);
      setStatus('error', 'Couldn’t load the lists. Serve this folder over http (python3 -m http.server).');
    }
  }

  // Used by proof-page.js
  window.BP = {
    data: () => DATA,
    addOption,
    duplicateOption,
    removeOption,
    footerFor,
    syncLocations,
    remapImages,
    serializeOptions,
    restoreOptions,
    ready: () => !!DATA,
  };

  init();
})();
