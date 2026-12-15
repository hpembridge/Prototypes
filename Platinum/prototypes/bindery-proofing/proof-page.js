// ── Proof page: pages panel, 17 x 11 canvas, images, footer, Save Proof / Production Art ──
// Each option is one page. This file:
//   • lists the options in the Pages panel (select, add, duplicate, delete, reorder)
//   • shows the selected option on the 17 x 11 canvas, scaled to fit the window
//   • takes an .opt from the Photoshop script (opt-import.js): every option at once
//   • takes dropped PSD/PNG/JPG files (psd-import.js) and scales them together
//     to fit the art area, labeling each "Shown at X%"
//   • fills the footer live from the job fields and the option's form
//   • opens the option's spec tables in the Edit drawer (the page stays in view)
//   • keeps each option's location forms (one per image, plus one per extra
//     label) in step with its images
//   • saves the proof as a 17 x 11 PDF (window.print, like the MCS), or
//     production art: header + labeled images, first image at 100%
//   • links the proof's art folder (folder-link.js) so images can be found
//     again by file name after a reload, and flags options whose art changed
//     (or is missing) since the proof was saved
//
// In Angular: images per option + the selected option are component state;
// render functions become template bindings; fitImages() stays as a helper.

(function () {
  'use strict';

  const PX_PER_IN = 96;
  // Page size in inches: 17 x 11, or 11 x 17 when an option is set to portrait
  const PAGE_IN = { landscape: [17, 11], portrait: [11, 17] };
  const orientationOf = card => (card && card.dataset.orientation) || 'landscape';
  // Images side by side (row) or stacked top to bottom (column), per option
  const layoutOf = card => (card && card.dataset.layout) || 'row';

  const form = document.getElementById('proof-form');
  const optionList = document.getElementById('option-list');
  const pagesList = document.getElementById('pages-list');
  const stage = document.getElementById('canvas-stage');
  const sizer = document.getElementById('canvas-sizer');
  const page = document.getElementById('proof-page');
  const art = document.getElementById('proof-art');
  const empty = document.getElementById('proof-empty');
  const footerBoxes = document.getElementById('proof-footer-boxes');
  const header = document.getElementById('proof-header');
  const pageName = document.getElementById('canvas-page-name');
  const drawer = document.getElementById('edit-drawer');
  const drawerTitle = document.getElementById('edit-drawer-title');
  const notices = document.getElementById('notices');
  const imageInput = document.getElementById('image-input');

  const tpl = id => document.getElementById(id).content.firstElementChild.cloneNode(true);
  const val = (root, sel) => {
    const el = root.querySelector(sel);
    return el ? el.value.trim() : '';
  };
  const cards = () => [...optionList.querySelectorAll('[data-option]')];

  // ── State ──
  let selected = cards()[0];
  const images = new WeakMap();   // option card → [{ id, file, modified, baseline, name, label, extras, url, widthIn, heightIn, warnings }]
  //   extras: [{ key, label, x }] more labels on the same image (x = 0–1 across it), each its own location
  const missing = new WeakMap();  // option card → [{ label, file, modified }] images from a reloaded PDF not found yet
  let nextImageId = 1;
  const imagesOf = card => {
    if (!images.has(card)) images.set(card, []);
    return images.get(card);
  };


  // ══ Reading the form (job + one option) ══════════════════════════

  function readJob() {
    return {
      jobNumber: val(form, '#job-number'),
      managementGroup: val(form, '#management-group'),
      customer: val(form, '#customer'),
      jobDescription: val(form, '#job-description'),
    };
  }

  // ══ Pages panel ══════════════════════════════════════════════════

  function renderPages() {
    pagesList.replaceChildren(...cards().map((card, i) => {
      const name = 'Option ' + (i + 1);
      const item = tpl('tpl-page-item');
      item.dataset.index = i;
      item.querySelector('.page-item__name').textContent = name;
      item.querySelector('[data-action="page-select"]').setAttribute('aria-current', String(card === selected));
      item.dataset.orientation = orientationOf(card);   // tall thumbnail for 11 x 17
      item.classList.toggle('is-selected', card === selected);
      item.querySelector('[data-action="page-duplicate"]').setAttribute('aria-label', 'Duplicate ' + name);
      const del = item.querySelector('[data-action="page-remove"]');
      del.setAttribute('aria-label', 'Delete ' + name);
      del.disabled = cards().length === 1;

      // Flags: art changed since the proof was saved / not in the linked folder
      const flags = flagsOf(card);
      setFlag(item.querySelector('[data-flag="changed"]'), flags.changed,
        'Art changed since the proof was saved: ' + flags.changed.join(', ') + '. The specs may need edits.');
      setFlag(item.querySelector('[data-flag="missing"]'), flags.missing,
        'Not in the linked folder: ' + flags.missing.join(', ') + '. This option may have been omitted.');

      // Thumbnail: the page's first image
      const first = imagesOf(card)[0];
      const thumb = item.querySelector('.page-item__thumb-img');
      if (first) { thumb.src = first.url; thumb.hidden = false; }
      return item;
    }));
  }

  function setFlag(el, list, text) {
    el.hidden = !list.length;
    el.title = list.length ? text : '';
    el.querySelector('[data-flag-text]').textContent = list.length ? text : '';
  }

  function select(card) {
    if (!card) return;
    selected = card;
    cards().forEach(c => { c.hidden = c !== selected; });   // the drawer shows only this option
    renderArt();
    render();
  }

  const cardFromItem = el => cards()[Number(el.closest('.page-item').dataset.index)];


  // ══ Canvas: fit the page (17 x 11 or 11 x 17) into the window ════

  function fitStage() {
    const pad = 32;
    const [w, h] = PAGE_IN[orientationOf(selected)];
    const scale = Math.min(
      (stage.clientWidth - pad) / (w * PX_PER_IN),
      (stage.clientHeight - pad) / (h * PX_PER_IN)
    );
    sizer.style.setProperty('--page-scale', Math.max(0.1, scale).toFixed(4));   // dynamic value
  }


  // ══ Art area: images ═════════════════════════════════════════════

  // One location form per image, then one per extra label on it (left to
  // right), in page order (bindery-proofing.js). An extra label's location
  // id is "<image id>-<key>".
  function syncLocations(card) {
    window.BP.syncLocations(card, imagesOf(card).flatMap(i => [
      { id: i.id, label: i.label, file: i.file || '' },
      ...extrasOf(i).map(x => ({ id: i.id + '-' + x.key, label: x.label, file: i.file || '' })),
    ]));
  }

  // ── Extra labels ──
  // Some files hold more than one part (Exterior and Interior side by side).
  // Add label puts another label over the image; it gets its own location
  // form and footer box, and slides left/right over its part of the art.
  const extrasOf = image => image.extras || (image.extras = []);
  let nextExtraKey = 1;

  // From a saved proof ({ label, x } entries) → fresh extras
  const extrasFrom = entry => ((entry && entry.extras) || []).map(x => ({ key: nextExtraKey++, label: x.label, x: x.x || 0 }));

  // Left to right, so the location forms and footer boxes read in that order
  const sortExtras = image => extrasOf(image).sort((a, b) => a.x - b.x);

  const imageOfFig = fig => imagesOf(selected).find(i => String(i.id) === fig.dataset.id);
  const extraOfEl = (image, el) => extrasOf(image).find(x => String(x.key) === el.dataset.key);

  function placeExtra(el, x) {
    el.style.setProperty('--label-x', (x * 100).toFixed(2) + '%');   // dynamic value
  }

  function renderExtras(fig, image) {
    fig.querySelector('[data-extra-labels]').replaceChildren(...extrasOf(image).map(extra => {
      const el = tpl('tpl-proof-image-extra-label');
      el.dataset.key = extra.key;
      placeExtra(el, extra.x);
      const combo = el.querySelector('.proof-image__label-combobox');
      window.Combobox.setup(combo);
      window.Combobox.setValue(combo, extra.label);
      el.querySelector('.proof-image__label-text').textContent = extra.label;
      return el;
    }));
  }

  // A suggestion not already on the image ("Interior" first), else "Label N"
  function newExtraLabel(image) {
    const used = [image.label, ...extrasOf(image).map(x => x.label)].map(l => l.toLowerCase());
    const pick = ['Interior', ...((window.BP.data() || {}).imageLabels || [])]
      .find(l => !used.includes(l.toLowerCase()));
    return pick || 'Label ' + (extrasOf(image).length + 2);
  }

  function addExtra(fig) {
    const image = imageOfFig(fig);
    const extra = { key: nextExtraKey++, label: newExtraLabel(image), x: 0.5 };
    extrasOf(image).push(extra);
    sortExtras(image);
    syncLocations(selected);
    renderArt();
    // Ready to rename: type, or pick a suggestion
    const input = art.querySelector('.proof-image[data-id="' + image.id + '"] .proof-image__extra-label[data-key="' + extra.key + '"] input');
    if (input) { input.focus(); input.select(); }
    render();
  }

  function removeExtra(el) {
    const image = imageOfFig(el.closest('.proof-image'));
    const list = extrasOf(image);
    list.splice(list.indexOf(extraOfEl(image, el)), 1);
    syncLocations(selected);
    renderArt();
    render();
  }

  // Keep the whole label over the image: 0 … (1 − its width)
  function clampX(el, x) {
    const row = el.parentElement.getBoundingClientRect();
    const max = row.width ? Math.max(0, 1 - el.getBoundingClientRect().width / row.width) : 1;
    return Math.min(max, Math.max(0, x));
  }

  // Moving stops: put the forms and footer boxes back in left-to-right order
  function settleExtra(image) {
    const before = extrasOf(image).map(x => x.key).join();
    sortExtras(image);
    if (extrasOf(image).map(x => x.key).join() === before) return;
    syncLocations(selected);
    render();
  }

  function renderArt() {
    syncLocations(selected);
    const list = imagesOf(selected);
    art.replaceChildren(...list.map(image => {
      const fig = tpl('tpl-proof-image');
      fig.dataset.id = image.id;
      const labelCombo = fig.querySelector('.proof-image__label-combobox');
      window.Combobox.setup(labelCombo);
      window.Combobox.setValue(labelCombo, image.label);
      fig.querySelector('.proof-image__label-text').textContent = image.label;
      renderExtras(fig, image);
      const img = fig.querySelector('.proof-image__img');
      img.src = image.url;
      fig.style.setProperty('--img-src', 'url("' + image.url + '")');   // dynamic value: masks the sheen to the art
      img.alt = image.label;
      if (image.warnings.length) {
        const badge = fig.querySelector('.proof-image__warning');
        badge.hidden = false;
        badge.title = image.warnings.join('\n');
        badge.querySelector('[data-warning-text]').textContent = image.colorMode !== 'RGB' ? image.colorMode : 'Check';
      }
      return fig;
    }));
    empty.hidden = list.length > 0;
    fitImages();
  }

  // Pick a tidy % at or below the largest that fits (never above 100%):
  //   • rounded down to a multiple of 5 (fits 38% → 35%, fits 58% → 55%)
  //   • below 5%, a whole number (fits 3.4% → 3%)
  // Always rounds down, so the images still fit.
  function snapScale(fitPct) {
    if (fitPct >= 100) return 100;
    const fives = Math.floor(fitPct / 5) * 5;
    return fives >= 5 ? fives : Math.max(1, Math.floor(fitPct));
  }

  // Scale every image on the page by the same amount so they keep their real
  // proportions, at the % snapScale picks. That exact % is used, so
  // "Shown at" is accurate.
  function fitImages() {
    const figs = [...art.querySelectorAll('.proof-image')];
    if (!figs.length) return;
    const list = imagesOf(selected);
    const byId = id => list.find(i => String(i.id) === id);

    const cs = getComputedStyle(art);
    const stacked = layoutOf(selected) === 'column';
    const gaps = figs.length - 1;
    const f0 = figs[0];
    const fcs = getComputedStyle(f0);
    // Label + "Shown at" above and below each image
    const overhead = f0.querySelector('.proof-image__label').offsetHeight +
      f0.querySelector('.proof-image__scale').offsetHeight + 2 * (parseFloat(fcs.rowGap) || 0);
    const innerW = art.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const innerH = art.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);

    const sizes = figs.map(f => byId(f.dataset.id));
    const sum = key => sizes.reduce((total, i) => total + i[key] * PX_PER_IN, 0);
    const max = key => Math.max(...sizes.map(i => i[key] * PX_PER_IN));
    // Side by side: widths add up across the page. Stacked: heights (and each
    // image's label and "Shown at") add up down the page.
    const fit = stacked
      ? Math.min(1, innerW / max('widthIn'),
        (innerH - (parseFloat(cs.rowGap) || 0) * gaps - overhead * figs.length) / sum('heightIn'))
      : Math.min(1, (innerW - (parseFloat(cs.columnGap) || 0) * gaps) / sum('widthIn'),
        (innerH - overhead) / max('heightIn'));
    const pct = snapScale(fit * 100);

    figs.forEach(f => {
      const image = byId(f.dataset.id);
      f.style.setProperty('--img-w', (image.widthIn * pct / 100) + 'in');   // dynamic value
      f.style.setProperty('--img-h', (image.heightIn * pct / 100) + 'in');
      f.querySelector('.proof-image__scale').textContent = 'Shown at ' + pct + '%';
    });
  }

  async function importFiles(fileList) {
    const files = [...fileList];
    const card = selected;
    for (const file of files) {
      const working = notice('info', 'Reading ' + file.name + '…');
      try {
        const image = await window.ImageImport.read(file);
        // A file this option had in the reloaded PDF: keep its label and saved date
        const list = missing.get(card) || [];
        const was = list.find(m => m.file && m.file.toLowerCase() === file.name.toLowerCase());
        if (was) list.splice(list.indexOf(was), 1);
        imagesOf(card).push(Object.assign({ id: nextImageId++, file: file.name, modified: file.lastModified }, image, {
          label: was ? was.label : image.name,
          extras: extrasFrom(was),
          baseline: (was && was.modified) || file.lastModified,
        }));
        syncLocations(card);
        working.remove();
        image.warnings.forEach(w => notice('warning', file.name + ': ' + w));
      } catch (err) {
        working.remove();
        notice('error', err.message);
      }
      if (card === selected) renderArt();
      renderPages();
    }
  }

  // opts (optional):
  //   action: { label, run }  → a button in the notice; clicking it runs `run`,
  //                             then clears and dismisses like the ✕
  //   clear: fn               → runs when the notice is dismissed (✕ or action)
  //   flag: 'changed' | 'missing' → marks page-flag notices so they're replaced, not stacked
  const noticeHandlers = new WeakMap();   // notice li → opts

  function notice(kind, text, opts) {
    const li = tpl('tpl-notice');
    li.dataset.kind = kind;
    li.querySelector('.notice__text').textContent = text;
    if (opts) {
      noticeHandlers.set(li, opts);
      if (opts.flag) li.dataset.flagNotice = opts.flag;
      if (opts.action) {
        const btn = li.querySelector('.notice__action');
        btn.textContent = opts.action.label;
        btn.hidden = false;
      }
    }
    li.querySelector('.notice__icon').className = 'fa-solid notice__icon ' +
      ({ info: 'fa-circle-notch fa-spin', 'info-done': 'fa-circle-check', warning: 'fa-triangle-exclamation', error: 'fa-circle-exclamation' })[kind];
    notices.appendChild(li);
    if (kind === 'info-done') dismissLater(li);   // nothing to act on: fades out by itself
    return li;
  }

  // Fade a notice out after a few seconds (stays while hovered), then remove it
  const NOTICE_MS = 5000;
  function dismissLater(li) {
    let timer;
    const start = () => { timer = setTimeout(() => {
      li.classList.add('is-dismissed');
      const remove = () => li.remove();
      li.addEventListener('transitionend', remove, { once: true });
      setTimeout(remove, 450);   // no transition (reduced motion)
    }, NOTICE_MS); };
    li.addEventListener('mouseenter', () => clearTimeout(timer));
    li.addEventListener('mouseleave', start);
    start();
  }


  // ══ Footer ═══════════════════════════════════════════════════════

  // A list of footer items. Plain strings, or { heading, items } groups
  // (Inserts: "Menu Cord holds:" with one line per size under it; a single
  // size comes back as one plain line).
  function fillList(ul, entries) {
    const lis = [];
    let lines = 0;
    entries.forEach(entry => {
      if (typeof entry === 'string') { lis.push(item(entry)); lines++; return; }
      if (entry.heading) lis.push(item(entry.heading, 'proof-footer__item--heading'));
      entry.items.forEach(text => lis.push(item(text, entry.heading ? 'proof-footer__item--sub' : '')));
      lines += entry.heading ? 2 : entry.items.length;
    });
    ul.replaceChildren(...lis);
    ul.classList.toggle('proof-footer__list--bullets', lines > 1);   // "- " only for 2+
  }

  function item(text, modifier) {
    const li = tpl('tpl-footer-item');
    li.textContent = text;
    if (modifier) li.classList.add(modifier);
    return li;
  }

  const FOOTER_SECTIONS = [['material', 'Material'], ['inserts', 'Inserts'], ['decoration', 'Decoration'], ['other', 'Other']];

  function renderFooter() {
    const job = readJob();
    const all = cards();
    const index = all.indexOf(selected);

    // Running header (no labels)
    //   left:  "Mgmt Group / Property Name"  (Mgmt Group only if filled in)
    //   right: "Job # Job Name" + an "Option N" chip (only with 2+ options)
    const left = [job.managementGroup, job.customer].filter(Boolean).join(' / ');
    const right = [job.jobNumber, job.jobDescription].filter(Boolean).join(' ');
    header.querySelector('[data-h-left]').textContent = left;
    header.querySelector('[data-h-right]').textContent = right;
    const chip = header.querySelector('[data-h-option]');
    chip.textContent = 'Option ' + (index + 1);
    chip.hidden = all.length < 2;

    // One box per location (EXTERIOR, INTERIOR…) with its Material / Inserts /
    // Decoration / Other columns; empty columns and boxes are left out
    footerBoxes.replaceChildren(...window.BP.footerFor(selected).map(content => {
      const box = tpl('tpl-footer-box');
      const label = box.querySelector('.proof-footer__box-label');
      label.textContent = content.label;
      label.hidden = !content.label;
      box.querySelector('.proof-footer__box-grid').replaceChildren(...FOOTER_SECTIONS
        .filter(([key]) => content[key].length)
        .map(([key, title]) => {
          const section = tpl('tpl-footer-section');
          section.dataset.fSection = key;
          section.querySelector('.proof-footer__label').textContent = title;
          fillList(section.querySelector('[data-f-list]'), content[key]);
          return section;
        }));
      return box;
    }));
  }


  // ══ Render (everything except rebuilding the images) ═════════════

  function render() {
    const index = cards().indexOf(selected);
    const name = 'Option ' + (index + 1);
    pageName.textContent = name;
    drawerTitle.textContent = 'Edit ' + name;
    applyOrientation();
    renderPages();
    renderFooter();
    fitImages();   // footer height changes the art area
  }

  // The page takes the selected option's orientation; the toggle shows it
  function applyOrientation() {
    const orientation = orientationOf(selected);
    form.querySelectorAll('.segmented__btn[data-orientation]').forEach(b =>
      b.setAttribute('aria-pressed', String(b.dataset.orientation === orientation)));
    applyLayout();
    if (page.dataset.orientation === orientation) return;
    page.dataset.orientation = orientation;
    sizer.dataset.orientation = orientation;
    fitStage();
  }

  // The images take the selected option's layout; the toggle shows it
  function applyLayout() {
    const layout = layoutOf(selected);
    form.querySelectorAll('.segmented__btn[data-layout]').forEach(b =>
      b.setAttribute('aria-pressed', String(b.dataset.layout === layout)));
    page.dataset.layout = layout;
    art.dataset.axis = layout === 'column' ? 'y' : 'x';   // drag-to-reorder follows the stacking
  }

  // Hold re-renders while the pointer is down in the Pages panel so the
  // item being dragged or clicked isn't swapped out underneath it.
  let queued = false, holding = false, pending = false;
  function scheduleRender() {
    if (holding) { pending = true; return; }
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; render(); });
  }
  function release() {
    if (!holding) return;
    holding = false;
    if (pending) { pending = false; scheduleRender(); }
  }


  // ══ Edit drawer ══════════════════════════════════════════════════
  // On the right, so the page (and its footer) stays in view while you
  // edit. One location form per image, stacked.

  function openDrawer() {
    drawer.hidden = false;
    fitStage();
    render();
    const first = selected.querySelector('input:not([disabled])');
    if (first) first.focus({ preventScroll: true });
  }

  function closeDrawer() {
    drawer.hidden = true;
    fitStage();
  }


  // ══ Save Proof (every option, one 17 x 11 page each) ═════════════
  // Each option is shown on the canvas in turn and a copy of the finished
  // page goes into #print-pages; then the print dialog saves them all as
  // one PDF. The option you were on is put back afterwards.

  async function saveProof() {
    const current = selected;
    const pages = cards().map(card => {
      select(card);
      const copy = page.cloneNode(true);
      // Where each image sits down the page (0–1), so print-images.js can fill
      // behind transparent art with the right part of a gradient
      const pageBox = page.getBoundingClientRect();
      const copyFrames = copy.querySelectorAll('.proof-image__frame');
      page.querySelectorAll('.proof-image__frame').forEach((frame, i) => {
        const box = frame.getBoundingClientRect();
        copyFrames[i].dataset.pageTop = ((box.top - pageBox.top) / pageBox.height).toFixed(4);
        copyFrames[i].dataset.pageBottom = ((box.bottom - pageBox.top) / pageBox.height).toFixed(4);
      });
      return stripIds(copy);
    });
    select(current);
    pages.forEach(p => { p.querySelector('[data-state-embed]').textContent = ''; });
    if (pages[0]) pages[0].querySelector('[data-state-embed]').textContent = MARK + encodeState(captureState()) + MARK;
    resetBaselines();   // the saved dates are the new "last seen"
    await printAll(pages, 'Rendering');
  }

  function stripIds(copy) {
    copy.removeAttribute('id');
    copy.querySelectorAll('[id]').forEach(el => el.removeAttribute('id'));
    return copy;
  }

  // Shared by both saves: put the pages in #print-pages, swap in print-sized
  // art, then open the print dialog. The PDF's file name is
  // "<job number> <suffix>".
  async function printAll(pages, suffix) {
    const printPages = document.getElementById('print-pages');
    printPages.replaceChildren(...pages);

    // Swap the full-size art for print-sized JPEGs (print-images.js) to keep the PDF small
    const preparing = notice('info', 'Preparing images…');
    try { await window.PrintImages.prepare(printPages); }
    finally { preparing.remove(); }

    // Make sure every image is ready before the dialog opens
    await Promise.all([...printPages.querySelectorAll('img')].map(img => img.decode().catch(() => {})));

    const job = val(form, '#job-number');
    const originalTitle = document.title;
    document.title = (job ? job + ' ' : '') + suffix;   // = the PDF's file name
    document.body.classList.add('is-printing');
    window.addEventListener('afterprint', function cleanup() {
      window.removeEventListener('afterprint', cleanup);
      document.title = originalTitle;
      document.body.classList.remove('is-printing');
      printPages.replaceChildren();
    });
    window.print();
  }


  // ══ Save Production Art ══════════════════════════════════════════
  // One page per option that has images: the running header and the labeled
  // images, no footer, no polish (flat art at true size), always on white. Each option's page:
  //   1. every image at 100% on one page, if they fit (17 x 11 or 11 x 17,
  //      side by side or stacked)
  //   2. otherwise the first image at 100% (or as large as fits the art area),
  //      and the rest scaled together, as large as possible, into the space
  //      it leaves (beside it or below it, side by side or stacked)
  //   3. if the rest would print below MIN_SHARED_PCT that way, they go on a
  //      second page instead, as large as fits
  // Orientation is picked per page: whichever fits the first image larger,
  // then the rest larger. Ties keep the option's own orientation and layout.
  // Nothing about the proof changes: no data embed, flags stay as they are.

  const MIN_SHARED_PCT = 80;
  const other = (value, a, b) => (value === a ? b : a);

  // The art area of a production page (no footer) in inches, plus the gaps
  // and the label + "Shown at" height each image adds. Measured on the
  // canvas, so the selected option must be the one being planned.
  function measureProduction() {
    const px = v => (parseFloat(v) || 0) / PX_PER_IN;
    const cs = getComputedStyle(art);
    const ps = getComputedStyle(page);
    const f0 = art.querySelector('.proof-image');
    const overhead = f0 ? (f0.querySelector('.proof-image__label').offsetHeight +
      f0.querySelector('.proof-image__scale').offsetHeight +
      2 * (parseFloat(getComputedStyle(f0).rowGap) || 0)) / PX_PER_IN : 0;
    return {
      padX: px(cs.paddingLeft) + px(cs.paddingRight),
      padY: px(cs.paddingTop) + px(cs.paddingBottom) + header.offsetHeight / PX_PER_IN,
      gapX: parseFloat(ps.getPropertyValue('--art-gap-x')) || 0.6,
      gapY: parseFloat(ps.getPropertyValue('--art-gap-y')) || 0.35,
      overhead,
    };
  }

  // Largest scale (0–1+) at which `list` fits in w × h, laid out `dir`
  function groupFit(list, dir, w, h, m) {
    if (!list.length || w <= 0 || h <= 0) return 0;
    const n = list.length;
    const sum = key => list.reduce((total, i) => total + i[key], 0);
    const max = key => Math.max(...list.map(i => i[key]));
    const fit = dir === 'column'
      ? Math.min(w / max('widthIn'), (h - m.gapY * (n - 1) - m.overhead * n) / sum('heightIn'))
      : Math.min((w - m.gapX * (n - 1)) / sum('widthIn'), (h - m.overhead) / max('heightIn'));
    return Math.max(0, fit);
  }

  // Scale → the tidy % that prints (never above 100%); 0 if it can't fit
  const pctOf = fit => (fit * 100 < 1 ? 0 : snapScale(Math.min(1, fit) * 100));

  // One page with `list` alone, as large as fits (up to 100%), in the best
  // orientation and layout. Returns a page plan.
  function planAlone(list, orientations, layouts, m) {
    let best = null;
    orientations.forEach(o => layouts.forEach(d => {
      const [pw, ph] = PAGE_IN[o];
      const pct = pctOf(groupFit(list, d, pw - m.padX, ph - m.padY, m));
      if (!best || pct > best.items[0].pct) best = { orientation: o, layout: d, items: list.map(image => ({ image, pct })), group: null };
    }));
    return best;
  }

  // → one or two page plans: { orientation, layout, items: [{ image, pct }],
  //   group: { layout, items } | null }
  function planProduction(card, m) {
    const list = imagesOf(card);
    const orientations = [orientationOf(card), other(orientationOf(card), 'landscape', 'portrait')];
    const layouts = [layoutOf(card), other(layoutOf(card), 'row', 'column')];

    // 1. Everything at 100% on one page
    const all = planAlone(list, orientations, layouts, m);
    if (all.items[0].pct === 100 || list.length === 1) return [all];

    // 2. First at 100% (or as large as fits); the rest in the space left
    const [first, ...rest] = list;
    let best = null;
    orientations.forEach(o => {
      const [pw, ph] = PAGE_IN[o];
      const w = pw - m.padX, h = ph - m.padY;
      const firstFit = Math.min(1, groupFit([first], 'row', w, h, m));
      const firstPct = pctOf(firstFit);
      const fw = first.widthIn * firstPct / 100;
      const fh = first.heightIn * firstPct / 100 + m.overhead;
      layouts.forEach(d => {
        // Beside the first image (row) or below it (column)
        const leftW = d === 'row' ? w - fw - m.gapX : w;
        const leftH = d === 'row' ? h : h - fh - m.gapY;
        layouts.forEach(gd => {
          const restPct = pctOf(groupFit(rest, gd, leftW, leftH, m));
          if (!best || firstPct > best.firstPct || (firstPct === best.firstPct && restPct > best.restPct)) {
            best = { firstPct, restPct, plan: {
              orientation: o, layout: d, items: [{ image: first, pct: firstPct }],
              group: { layout: gd, items: rest.map(image => ({ image, pct: restPct })) },
            } };
          }
        });
      });
    });
    if (best.restPct >= MIN_SHARED_PCT) return [best.plan];

    // 3. Too small beside the first: the first alone, then the rest on their own page
    return [planAlone([first], orientations, layouts, m), planAlone(rest, orientations, layouts, m)];
  }

  // A production page from a plan, copied from the canvas (which is showing
  // the option being saved). If the option's first image had to be scaled
  // down, its "Shown at" is flagged (highlighted) so nobody takes it for 100%.
  function productionPage(plan, first) {
    const copy = page.cloneNode(true);
    copy.classList.add('proof-page--production');
    copy.dataset.orientation = plan.orientation;
    copy.dataset.layout = plan.layout;
    copy.dataset.polish = 'off';
    // Always on white, whatever the Page color: drop the inline color/gradient
    // (the CSS defaults are white with black text) and the ink that went with it.
    // print-images.js then fills transparent art with white too.
    copy.style.removeProperty('--proof-bg');
    copy.style.removeProperty('--proof-bg-end');
    copy.dataset.ink = 'dark';
    copy.dataset.footerInk = 'dark';
    copy.querySelector('[data-state-embed]').textContent = '';

    const place = ({ image, pct }) => {
      const fig = copy.querySelector('.proof-image[data-id="' + image.id + '"]');
      fig.style.setProperty('--img-w', (image.widthIn * pct / 100) + 'in');   // dynamic value
      fig.style.setProperty('--img-h', (image.heightIn * pct / 100) + 'in');
      const scale = fig.querySelector('.proof-image__scale');
      scale.textContent = 'Shown at ' + pct + '%';
      scale.classList.toggle('proof-image__scale--reduced', image === first && pct < 100);
      return fig;
    };
    const children = plan.items.map(place);
    if (plan.group) {
      const group = tpl('tpl-production-group');
      group.dataset.layout = plan.group.layout;
      group.replaceChildren(...plan.group.items.map(place));
      children.push(group);
    }
    copy.querySelector('.proof-page__art').replaceChildren(...children);
    return stripIds(copy);
  }

  // Lay the pages out off screen for a moment to record where each image
  // sits down its page (0–1), for print-images.js's gradient fill
  function measureFrames(pages) {
    const printPages = document.getElementById('print-pages');
    printPages.replaceChildren(...pages);
    printPages.classList.add('is-measuring');
    pages.forEach(p => {
      const pageBox = p.getBoundingClientRect();
      p.querySelectorAll('.proof-image__frame').forEach(frame => {
        const box = frame.getBoundingClientRect();
        frame.dataset.pageTop = ((box.top - pageBox.top) / pageBox.height).toFixed(4);
        frame.dataset.pageBottom = ((box.bottom - pageBox.top) / pageBox.height).toFixed(4);
      });
    });
    printPages.classList.remove('is-measuring');
  }

  async function saveProductionArt() {
    const withArt = cards().filter(card => imagesOf(card).length);
    if (!withArt.length) { notice('error', 'Add images before saving production art.'); return; }
    const current = selected;
    const pages = withArt.flatMap(card => {
      select(card);
      const first = imagesOf(card)[0];
      return planProduction(card, measureProduction()).map(plan => productionPage(plan, first));
    });
    select(current);
    measureFrames(pages);
    await printAll(pages, 'Production Art');
  }


  // ── Save split button: Save Proof, or Save Production Art from its menu ──
  const saveMenu = document.getElementById('save-menu');
  const saveToggle = form.querySelector('[data-action="save-menu-toggle"]');

  function setSaveMenu(open) {
    saveMenu.hidden = !open;
    saveToggle.setAttribute('aria-expanded', String(open));
    if (open) saveMenu.querySelector('[role="menuitem"]').focus();
  }

  document.addEventListener('click', e => {
    if (!saveMenu.hidden && !e.target.closest('[data-split-button]')) setSaveMenu(false);
  });
  form.querySelector('[data-split-button]').addEventListener('keydown', e => {
    if (e.key !== 'Escape' || saveMenu.hidden) return;
    e.preventDefault();
    setSaveMenu(false);
    saveToggle.focus();
  });


  // ══ Save & reload: the proof's data rides along in the PDF ═══════
  // Same idea as the MCS: on Save Proof the job, options and custom features
  // are written into the first page as tiny white text between %%BP%% marks.
  // Dropping that PDF back on the tool reads the text (pdf.js) and rebuilds
  // the proof. Images aren't stored (they'd make the PDF huge); their labels
  // and file names are, so a linked folder can fill them back in, or the tool
  // can say which files to drop back in.

  const MARK = '%%BP%%';
  const STATE_VERSION = 8;   // 2: images { label, file } + folder; 3: + modified date; 5: spec tables (Name | Function, Note); 6: tables per location; 7: + extra labels; 8: page color (was theme: light | dark)

  function captureState() {
    const job = readJob();
    job.designer = val(form, '#designer');
    return {
      v: STATE_VERSION,
      d: new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
      job,
      pageColor: pageColorInput.value,
      pageColorEnd: gradientInput.checked ? pageColorEndInput.value : '',
      options: window.BP.serializeOptions(),
      images: cards().map(card => imagesOf(card).map(i => ({
        label: i.label, file: i.file || '', modified: i.modified || 0,
        extras: extrasOf(i).map(x => ({ label: x.label, x: Math.round(x.x * 1000) / 1000 })),
      }))),
      folder: folder.handle ? folder.handle.name : '',
      source: optSource,   // the PSD an options file was exported from ('' if none)
    };
  }

  const encodeState = state => btoa(unescape(encodeURIComponent(JSON.stringify(state))));
  const decodeState = b64 => JSON.parse(decodeURIComponent(escape(atob(b64.replace(/\s/g, '')))));

  // pdf.js (same version as the MCS), loaded the first time a PDF is dropped
  let pdfjsLoading = null;
  function ensurePdfJs() {
    if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    if (!pdfjsLoading) {
      pdfjsLoading = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
        s.onload = () => {
          window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
          resolve(window.pdfjsLib);
        };
        s.onerror = () => { pdfjsLoading = null; reject(new Error('Couldn’t load the PDF reader. Check your internet connection.')); };
        document.head.appendChild(s);
      });
    }
    return pdfjsLoading;
  }

  async function loadFromPdf(file) {
    const working = notice('info', 'Reading ' + file.name + '…');
    try {
      const pdfjs = await ensurePdfJs();
      const pdf = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
      let text = '';
      for (let n = 1; n <= pdf.numPages && text.indexOf(MARK) === text.lastIndexOf(MARK); n++) {
        const content = await (await pdf.getPage(n)).getTextContent();
        text += content.items.map(i => i.str).join('');
      }
      const m = text.match(/%%BP%%([\s\S]+?)%%BP%%/);
      working.remove();
      if (!m) { notice('error', file.name + ' has no proof data. Only PDFs saved from this tool can be reloaded.'); return; }

      const state = decodeState(m[1]);
      // Anything entered? (every table always has an empty row, so look at the data)
      const hasWork = cards().some(c => imagesOf(c).length) ||
        window.BP.serializeOptions().some(o => o.locations.length);
      if (hasWork && !window.confirm('Replace the current proof with ' + file.name + '?')) return;
      if (!window.BP.ready()) await new Promise(r => document.addEventListener('bp:ready', r, { once: true }));
      restoreState(state, file.name);
    } catch (err) {
      working.remove();
      notice('error', 'Couldn’t reload ' + file.name + ': ' + err.message);
    }
  }

  function restoreState(state, fileName) {
    const job = state.job || {};
    const setField = (id, value) => {
      const input = document.getElementById(id);
      const combo = input.closest('[data-combobox]');
      if (combo) window.Combobox.setValue(combo, value || '');
      else input.value = value || '';
    };
    setField('job-number', job.jobNumber);
    setField('management-group', job.managementGroup);
    setField('customer', job.customer);
    setField('job-description', job.jobDescription);
    if (job.designer) setField('designer', job.designer);
    // Before version 8: a light or dark footer → the matching page color
    setPageColor(state.pageColor || (state.theme === 'dark' ? '#292829' : '#ffffff'), state.pageColorEnd || '');
    optSource = state.source || '';

    // Version 5 = these spec tables (6 = split by location; a version 5
    // option comes back as one unlabeled location). Older PDFs used an
    // earlier editor, so only their job fields, page count and images come back.
    const current = (state.v || 1) >= 5;
    window.BP.restoreOptions(current ? state.options || [] : (state.options || []).map(() => ({})));   // fires bp:restored
    if (!current) notice('warning', fileName + ' was saved with the previous option editor, so its specs couldn’t be loaded. The job details and images were.');

    // Images aren't in the PDF, only their labels, file names and modified
    // dates. Keep the list so a linked folder (or dropped files) can fill
    // them back in. Version 1 PDFs stored labels only; version 2 no dates.
    cards().forEach((card, i) => missing.set(card, ((state.images || [])[i] || [])
      .map(entry => typeof entry === 'string' ? { label: entry, file: '', modified: 0 } : entry)));
    notice('info-done', 'Reloaded ' + fileName + (state.d ? ' (saved ' + state.d + ')' : '') + '.');

    if (!missingSummary()) return;
    // Images that came from an options file (their keys read "LATIGO › EXTERIOR"):
    // the .opt brings them back, not the folder
    const fromOpt = cards().some(card => (missing.get(card) || []).some(m => (m.file || '').includes(' › ')));
    if (fromOpt) {
      notice('warning', 'Drop the options file (.opt) back in to add the images' +
        (state.source ? ' (it was exported from ' + state.source + ')' : '') + ' — ' + missingSummary() + '.');
      return;
    }
    if (folder.handle) { fillFromFolder(); return; }
    notice('warning', (window.FolderLink.supported ? 'Link the job’s folder' +
      (state.folder ? ' (it was ' + state.folder + ')' : '') + ' to add the images, or drop them in — ' : 'Drop the images back in — ') +
      missingSummary() + '.');
  }

  // "Option 1: Cover, Interior; Option 2: Cover"
  function missingSummary() {
    return cards().map((card, i) => {
      const list = missing.get(card) || [];
      return list.length ? 'Option ' + (i + 1) + ': ' + list.map(m => m.label).join(', ') : '';
    }).filter(Boolean).join('; ');
  }


  // ══ Options file (.opt from the Photoshop script, opt-import.js) ══
  // One file with every option already flattened in Photoshop:
  //   • normally it replaces the proof: one option per entry, its images in
  //     order, each labeled with its location (EXTERIOR → "Exterior" when the
  //     label list has it)
  //   • after reloading a saved rendering, it fills that proof's images back
  //     in instead (matched by the image's key, which is saved in the PDF as
  //     its file name), so the specs are kept. A re-exported file newer than
  //     the rendering raises the "Artwork updated" flag, like a changed PSD.

  // A location name → the label list's spelling, if it's on the list
  function labelFor(name) {
    const hit = ((window.BP.data() || {}).imageLabels || []).find(l => l.toLowerCase() === name.trim().toLowerCase());
    return hit || name.trim() || 'Image';
  }

  let optSource = '';   // saved with the rendering, so a reload can name the PSD

  const optRecord = (file, entry, extra) => Object.assign(
    { id: nextImageId++, file: entry.key, modified: file.lastModified, baseline: file.lastModified, extras: [] },
    entry.image, { label: labelFor(entry.label) }, extra);

  async function loadOptFile(file) {
    const working = notice('info', 'Reading ' + file.name + '…');
    let opt;
    try {
      opt = await window.OptImport.read(file);
      if (!window.BP.ready()) await new Promise(r => document.addEventListener('bp:ready', r, { once: true }));
    } catch (err) {
      working.remove();
      notice('error', err.message);
      return;
    }
    working.remove();

    // A reloaded rendering waiting for these images: fill them in
    const waiting = cards().some(card => (missing.get(card) || []).some(m => opt.images.has(m.file)));
    if (waiting) {
      optSource = opt.source;
      let added = 0;
      cards().forEach(card => {
        const stillMissing = [];
        (missing.get(card) || []).forEach(wanted => {
          const entry = opt.images.get(wanted.file);
          if (!entry) { stillMissing.push(wanted); return; }
          imagesOf(card).push(optRecord(file, entry,
            { label: wanted.label, extras: extrasFrom(wanted), baseline: wanted.modified || file.lastModified }));
          added++;
        });
        missing.set(card, stillMissing);
        syncLocations(card);
      });
      renderArt();
      renderPages();
      notice('info-done', 'Added ' + added + ' image' + (added === 1 ? '' : 's') + ' from ' + file.name + '.');
      reportFlags();
      return;
    }

    // Otherwise a new proof: one option per entry
    const hasWork = cards().some(c => imagesOf(c).length) ||
      window.BP.serializeOptions().some(o => o.locations.length);
    if (hasWork && !window.confirm('Replace the current proof with the options in ' + file.name + '?')) return;
    window.BP.restoreOptions(opt.options.map(() => ({})));   // fires bp:restored → selects option 1
    optSource = opt.source;
    cards().forEach((card, i) => {
      images.set(card, opt.options[i].map(key => optRecord(file, opt.images.get(key))));
      missing.set(card, []);
      syncLocations(card);   // one location form per image, labeled
    });
    select(cards()[0]);
    notice('info-done', 'Loaded ' + opt.options.length + ' option' + (opt.options.length === 1 ? '' : 's') +
      ' from ' + file.name + '. Delete any you don’t need in the Pages panel.');
  }


  // ══ Page flags: art changed / not in the folder ══════════════════
  // Each image keeps its file's last-modified date (`modified`) and the date
  // the proof last saw (`baseline`: from the reloaded PDF, or when the image
  // was added). Save Proof moves the baseline up to now and clears both flags.
  //   • changed: an image file is newer than its baseline → the art was
  //     edited, so the specs in the footer may need edits too
  //   • missing: an image from the reloaded PDF isn't in the linked folder →
  //     the option may have been omitted

  const changedImages = card => imagesOf(card).filter(i => i.baseline && i.modified > i.baseline);

  // `missing` only flags an option when none of its files were found
  // (some missing isn't an omitted option)
  function flagsOf(card) {
    const notFound = folder.handle ? missing.get(card) || [] : [];
    return {
      changed: changedImages(card).map(i => i.file || i.label),
      missing: notFound.length && !imagesOf(card).length ? notFound.map(m => m.file || m.label) : [],
    };
  }

  // Clearing a flag (✕ or the notice's button)
  function clearChanged(card) {
    imagesOf(card).forEach(i => { i.baseline = i.modified; });
    renderPages();
  }
  function clearMissing(list) {
    list.forEach(card => missing.set(card, []));
    renderPages();
  }

  function removeOptions(list) {
    list.forEach(card => window.BP.removeOption(card));   // the last option always stays
  }

  // "2", "2 and 4", "2, 4 and 6"
  const joinNumbers = nums => nums.length < 2 ? String(nums[0])
    : nums.slice(0, -1).join(', ') + ' and ' + nums[nums.length - 1];

  // One notice per option with changed art; one notice for options whose
  // files are all gone. Replaces any flag notices already showing.
  function reportFlags() {
    notices.querySelectorAll('[data-flag-notice]').forEach(n => n.remove());
    const all = cards();

    all.forEach((card, i) => {
      if (!flagsOf(card).changed.length) return;
      notice('warning', 'Artwork updated since last proof.', {
        flag: 'changed',
        action: { label: 'Review Option ' + (i + 1) + ' specifications', run: () => { select(card); openDrawer(); } },
        clear: () => clearChanged(card),
      });
    });

    const gone = all.filter(card => flagsOf(card).missing.length);
    if (gone.length) {
      const nums = gone.map(card => all.indexOf(card) + 1);
      notice('warning', 'Files for ' + (gone.length === 1 ? 'option ' : 'options ') + joinNumbers(nums) +
        ' weren’t found in the artwork folder.', {
        flag: 'missing',
        action: { label: 'Remove missing option' + (gone.length === 1 ? '' : 's'), run: () => removeOptions(gone) },
        clear: () => clearMissing(gone),
      });
    }
  }

  // Save Proof: what was just saved is the new baseline, and images that
  // weren't found aren't part of the proof anymore, so both flags clear
  function resetBaselines() {
    cards().forEach(card => {
      imagesOf(card).forEach(i => { i.baseline = i.modified; });
      missing.set(card, []);
    });
    renderPages();
  }


  // ══ Folder link (folder-link.js) ═════════════════════════════════
  // Each proof links its own folder; nothing is remembered. With it:
  //   • images from a reloaded PDF are found again by file name, and checked
  //     against the dates saved in the PDF
  //   • ↻ re-reads every image on the proof (after a PSD is re-saved)
  //   • Add images opens the file picker in that folder

  const folderEl = document.getElementById('folder-link');
  const folder = { handle: null };

  function setFolder(handle) {
    folder.handle = handle || null;
    folderEl.dataset.state = handle ? 'linked' : 'none';
    if (handle) {
      folderEl.querySelector('[data-folder-name]').textContent = handle.name;
      folderEl.querySelector('.folder-link__name').title = 'Linked folder: ' + handle.name;
    }
    renderPages();   // "not in folder" flags only apply with a folder linked
  }

  async function linkFolder() {
    let handle;
    try {
      handle = await window.FolderLink.pick();
    } catch (err) {
      notice('error', 'Couldn’t open that folder: ' + err.message);
      return;
    }
    if (!handle) return;
    setFolder(handle);
    if (missingSummary()) fillFromFolder();
  }

  // Read a folder file into an image record
  async function readFromFolder(entry) {
    const file = await entry.getFile();
    return { file: file.name, modified: file.lastModified, image: await window.ImageImport.read(file) };
  }

  // A PDF's image entry → the folder's file. By file name; for version 1
  // PDFs (labels only), the label + .psd / .png / .jpg.
  function findEntry(files, wanted) {
    if (wanted.file) return files.get(wanted.file.toLowerCase()) || null;
    for (const ext of ['.psd', '.png', '.jpg', '.jpeg']) {
      const hit = files.get((wanted.label + ext).toLowerCase());
      if (hit) return hit;
    }
    return null;
  }

  // Fill in the images a reloaded PDF had, in their original order and with
  // their original labels. Anything not found stays in `missing` (flagged).
  async function fillFromFolder() {
    const working = notice('info', 'Looking for images in ' + folder.handle.name + '…');
    let added = 0;
    try {
      const files = await window.FolderLink.listImages(folder.handle);
      for (const card of cards()) {
        const stillMissing = [];
        for (const wanted of missing.get(card) || []) {
          const entry = findEntry(files, wanted);
          if (!entry) { stillMissing.push(wanted); continue; }
          try {
            const { file, modified, image } = await readFromFolder(entry);
            imagesOf(card).push(Object.assign({ id: nextImageId++, file, modified }, image,
              { label: wanted.label, extras: extrasFrom(wanted), baseline: wanted.modified || modified }));
            added++;
          } catch (err) {
            stillMissing.push(wanted);
            notice('error', err.message);
          }
        }
        missing.set(card, stillMissing);
        syncLocations(card);   // reloaded location forms find their images by file name
      }
    } catch (err) {
      notice('error', 'Couldn’t read ' + folder.handle.name + ': ' + err.message);
    }
    working.remove();
    renderArt();
    renderPages();
    if (added) notice('info-done', 'Added ' + added + ' image' + (added === 1 ? '' : 's') + ' from ' + folder.handle.name + '.');
    reportFlags();
  }

  // ↻: re-read every image on the proof from the folder (same file name),
  // keeping its label, place and baseline. Then fill in anything missing.
  async function refreshFromFolder() {
    const working = notice('info', 'Reloading images from ' + folder.handle.name + '…');
    let updated = 0;
    try {
      const files = await window.FolderLink.listImages(folder.handle);
      for (const card of cards()) {
        for (const image of imagesOf(card)) {
          const entry = image.file && files.get(image.file.toLowerCase());
          if (!entry) continue;
          try {
            const { modified, image: fresh } = await readFromFolder(entry);
            Object.assign(image, fresh, { label: image.label, modified });
            updated++;
          } catch (err) {
            notice('error', err.message);
          }
        }
      }
    } catch (err) {
      notice('error', 'Couldn’t read ' + folder.handle.name + ': ' + err.message);
    }
    working.remove();
    renderArt();
    renderPages();
    if (missingSummary()) { fillFromFolder(); return; }   // reports flags too
    notice('info-done', updated
      ? 'Reloaded ' + updated + ' image' + (updated === 1 ? '' : 's') + ' from ' + folder.handle.name + '.'
      : 'None of the images on this proof are in ' + folder.handle.name + '.');
    reportFlags();
  }

  document.addEventListener('bp:restored', e => {
    selected = e.detail.cards[0];
    select(selected);
  });


  // ══ Events ═══════════════════════════════════════════════════════

  ['input', 'change', 'click', 'keydown', 'focusout', 'combobox:commit', 'combobox:enter', 'sortable:change']
    .forEach(type => form.addEventListener(type, scheduleRender));
  document.addEventListener('bp:ready', scheduleRender);

  document.addEventListener('bp:option-added', e => {
    const { card, source } = e.detail;
    if (source) {
      // The copy's images get new ids; its location forms follow them
      const idMap = {};
      images.set(card, imagesOf(source).map(i => {
        const id = nextImageId++;
        idMap[i.id] = String(id);
        extrasOf(i).forEach(x => { idMap[i.id + '-' + x.key] = id + '-' + x.key; });   // extra labels keep their keys
        return Object.assign({}, i, { id, extras: extrasOf(i).map(x => Object.assign({}, x)) });
      }));
      window.BP.remapImages(card, idMap);
    }
    select(card);
  });
  document.addEventListener('bp:option-removed', e => {
    const all = cards();
    select(all[Math.min(e.detail.index, all.length - 1)]);
  });

  form.addEventListener('click', e => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    switch (btn.dataset.action) {
      case 'page-select': select(cardFromItem(btn)); break;
      case 'page-add': window.BP.addOption(); break;
      case 'page-duplicate': window.BP.duplicateOption(cardFromItem(btn)); break;
      case 'page-remove': window.BP.removeOption(cardFromItem(btn)); break;
      case 'edit-option': openDrawer(); break;
      case 'close-drawer': closeDrawer(); break;
      case 'save-proof': saveProof(); break;
      case 'save-menu-toggle': setSaveMenu(saveMenu.hidden); break;
      case 'save-production-art': setSaveMenu(false); saveProductionArt(); break;
      case 'folder-link': linkFolder(); break;
      case 'folder-refresh': refreshFromFolder(); break;
      case 'folder-unlink': setFolder(null); break;
      case 'notice-dismiss':
      case 'notice-action': {
        const li = btn.closest('.notice');
        const opts = noticeHandlers.get(li) || {};
        if (btn.dataset.action === 'notice-action' && opts.action) opts.action.run();
        if (opts.clear) opts.clear();
        li.remove();
        break;
      }
      case 'image-add-label': addExtra(btn.closest('.proof-image')); break;
      case 'label-remove': removeExtra(btn.closest('.proof-image__extra-label')); break;
      case 'image-remove': {
        const id = btn.closest('.proof-image').dataset.id;
        const list = imagesOf(selected);
        list.splice(list.findIndex(i => String(i.id) === id), 1);
        renderArt();
        break;
      }
    }
  });

  // Page color: one background for the whole page, or (Gradient) the page color
  // fading to a second color at the bottom. Text is black or white, whichever
  // contrasts more (WCAG contrast ratio): the header and labels by the page
  // color, the footer by the bottom color. Below 7:1 (AAA) small text gets
  // hard to read, so a warning shows by the picker with the lower ratio.
  const INKS = { dark: '#111111', light: '#ffffff' };   // same as --proof-ink / --footer-ink in the CSS
  const MIN_CONTRAST = 7;
  const pageColorInput = document.getElementById('page-color');
  const pageColorEndInput = document.getElementById('page-color-end');
  const gradientInput = document.getElementById('page-gradient');
  const pageColorWarning = form.querySelector('[data-page-color-warning]');

  function luminance(hex) {
    const [r, g, b] = [1, 3, 5]
      .map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map(c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }

  function contrast(a, b) {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  }

  const isHex = color => /^#[0-9a-f]{6}$/i.test(color || '');
  const inkFor = bg => (contrast(bg, INKS.dark) >= contrast(bg, INKS.light) ? 'dark' : 'light');

  // color: the page color; end: the gradient's bottom color, or '' for solid
  function setPageColor(color, end) {
    const bg = isHex(color) ? color.toLowerCase() : '#ffffff';
    const bottom = isHex(end) ? end.toLowerCase() : '';
    const ink = inkFor(bg);
    const footerInk = inkFor(bottom || bg);
    const ratio = Math.min(contrast(bg, INKS[ink]), contrast(bottom || bg, INKS[footerInk]));

    page.style.setProperty('--proof-bg', bg);   // dynamic value
    if (bottom) page.style.setProperty('--proof-bg-end', bottom);   // dynamic value
    else page.style.removeProperty('--proof-bg-end');
    page.dataset.ink = ink;
    page.dataset.footerInk = footerInk;

    pageColorInput.value = bg;
    gradientInput.checked = Boolean(bottom);
    pageColorEndInput.hidden = !bottom;
    if (bottom) pageColorEndInput.value = bottom;
    pageColorWarning.querySelector('[data-contrast-ratio]').textContent = (Math.floor(ratio * 10) / 10).toFixed(1);
    pageColorWarning.hidden = ratio >= MIN_CONTRAST;
  }

  const applyPageColor = () => setPageColor(pageColorInput.value, gradientInput.checked ? pageColorEndInput.value : '');
  pageColorInput.addEventListener('input', applyPageColor);
  pageColorEndInput.addEventListener('input', applyPageColor);
  gradientInput.addEventListener('change', applyPageColor);

  // Page orientation (per option)
  form.addEventListener('click', e => {
    const btn = e.target.closest('.segmented__btn[data-orientation]');
    if (!btn) return;
    selected.dataset.orientation = btn.dataset.orientation;
    render();   // applyOrientation → fitStage; then the images refit
  });

  // Image layout (per option): side by side or stacked
  form.addEventListener('click', e => {
    const btn = e.target.closest('.segmented__btn[data-layout]');
    if (!btn) return;
    selected.dataset.layout = btn.dataset.layout;
    render();   // applyLayout; then the images refit
  });

  // Mockup polish (shadow + sheen): a setting for this browser, not part of
  // the proof. The page copies in the PDF carry data-polish too, so
  // print-images.js paints the sheen only when it's on.
  const POLISH_KEY = 'bp_mockup_polish';
  function setPolish(value) {
    page.dataset.polish = value;
    form.querySelectorAll('.segmented__btn[data-polish]').forEach(b =>
      b.setAttribute('aria-pressed', String(b.dataset.polish === value)));
  }
  // Flat unless this browser chose Polished
  try { setPolish(localStorage.getItem(POLISH_KEY) === 'on' ? 'on' : 'off'); } catch (err) { /* storage unavailable: flat */ }
  form.addEventListener('click', e => {
    const btn = e.target.closest('.segmented__btn[data-polish]');
    if (!btn) return;
    setPolish(btn.dataset.polish);
    try { localStorage.setItem(POLISH_KEY, btn.dataset.polish); } catch (err) { /* not saved */ }
  });

  // Designer: remembered in this browser and filled in automatically, like
  // the MCS (same localStorage key, so the two tools share it when they're
  // served from the same address).
  const DESIGNER_KEY = 'mcs_designer';
  const designer = document.getElementById('designer');
  try { designer.value = localStorage.getItem(DESIGNER_KEY) || ''; } catch (err) { /* storage unavailable */ }
  designer.addEventListener('input', () => {
    try { localStorage.setItem(DESIGNER_KEY, designer.value); } catch (err) { /* not saved */ }
  });

  // Reorder pages → reorder the option cards to match
  pagesList.addEventListener('sortable:change', () => {
    const all = cards();
    [...pagesList.querySelectorAll('.page-item')].forEach(item => optionList.appendChild(all[Number(item.dataset.index)]));
    render();   // renumbers the pages
  });
  pagesList.addEventListener('pointerdown', () => { holding = true; });
  window.addEventListener('pointerup', () => setTimeout(release));
  document.addEventListener('dragend', () => setTimeout(release));

  // Reorder images → reorder the option's image list to match
  art.addEventListener('sortable:change', () => {
    const list = imagesOf(selected);
    const order = [...art.querySelectorAll('.proof-image')].map(f => f.dataset.id);
    list.sort((a, b) => order.indexOf(String(a.id)) - order.indexOf(String(b.id)));
    syncLocations(selected);   // location forms + footer boxes follow the image order
    render();
  });

  // Image labels are edited in place on the page (type or pick a suggestion).
  // When you leave the field, the label is saved and its location form and
  // footer box are renamed to match.
  // Same for an extra label (the target is that label instead of the image's).
  function commitLabel(input) {
    const fig = input.closest('.proof-image');
    const image = imageOfFig(fig);
    if (!image) return;   // removed while the field had focus
    const extraEl = input.closest('.proof-image__extra-label');
    const target = extraEl ? extraOfEl(image, extraEl) : image;
    if (!target) return;
    const label = input.value.trim() || target.label;   // can't be emptied
    input.value = label;
    (extraEl || fig.querySelector('.proof-image__label')).querySelector('.proof-image__label-text').textContent = label;
    if (label === target.label) return;
    target.label = label;
    syncLocations(selected);
    render();
  }

  // Extra labels: drag the grip sideways (or arrow keys on it: 1%, Shift 10%)
  let moving = null;   // { el, image, extra, grab }
  art.addEventListener('pointerdown', e => {
    const grip = e.target.closest('[data-label-drag]');
    if (!grip || e.button !== 0) return;
    const el = grip.closest('.proof-image__extra-label');
    const image = imageOfFig(el.closest('.proof-image'));
    e.preventDefault();
    grip.setPointerCapture(e.pointerId);
    moving = { el, image, extra: extraOfEl(image, el), grab: e.clientX - el.getBoundingClientRect().left };
    el.classList.add('is-moving');
  });
  art.addEventListener('pointermove', e => {
    if (!moving) return;
    const row = moving.el.parentElement.getBoundingClientRect();   // screen px, so the page's zoom cancels out
    moving.extra.x = clampX(moving.el, (e.clientX - moving.grab - row.left) / row.width);
    placeExtra(moving.el, moving.extra.x);
  });
  const stopMoving = () => {
    if (!moving) return;
    moving.el.classList.remove('is-moving');
    const image = moving.image;
    moving = null;
    settleExtra(image);
  };
  art.addEventListener('pointerup', stopMoving);
  art.addEventListener('pointercancel', stopMoving);
  art.addEventListener('keydown', e => {
    const grip = e.target.closest('[data-label-drag]');
    if (!grip || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
    e.preventDefault();
    const el = grip.closest('.proof-image__extra-label');
    const image = imageOfFig(el.closest('.proof-image'));
    const extra = extraOfEl(image, el);
    const step = (e.shiftKey ? 0.1 : 0.01) * (e.key === 'ArrowLeft' ? -1 : 1);
    extra.x = clampX(el, extra.x + step);
    placeExtra(el, extra.x);
    settleExtra(image);
    const again = art.querySelector('.proof-image[data-id="' + image.id + '"] .proof-image__extra-label[data-key="' + extra.key + '"] [data-label-drag]');
    if (again && again !== document.activeElement) again.focus();
  });
  art.addEventListener('focusout', e => {
    if (e.target.matches('.proof-image__label-input')) commitLabel(e.target);
  });
  art.addEventListener('combobox:enter', e => {
    if (!e.target.matches('.proof-image__label-combobox')) return;
    window.Combobox.setValue(e.target, e.detail.value);
    window.Combobox.reset(e.target, true);
    e.target.querySelector('input').blur();   // → commitLabel
  });

  // Drop files anywhere: a proof PDF reloads that proof; images go on the page
  const hasFiles = e => [...(e.dataTransfer && e.dataTransfer.types || [])].includes('Files');
  document.addEventListener('dragover', e => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    stage.classList.add('is-drop-target');
  });
  document.addEventListener('dragleave', e => {
    if (!e.relatedTarget || e.relatedTarget === document.documentElement) stage.classList.remove('is-drop-target');
  });
  document.addEventListener('drop', e => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    stage.classList.remove('is-drop-target');
    const files = [...e.dataTransfer.files];
    const pdf = files.find(f => /\.pdf$/i.test(f.name) || f.type === 'application/pdf');
    if (pdf) loadFromPdf(pdf);
    const opt = files.find(f => window.OptImport.accepts(f));
    if (opt) loadOptFile(opt);
    const images = files.filter(f => window.ImageImport.accepts(f));
    if (images.length) importFiles(images);
  });

  // Add images (or the folder's file picker) can pick an .opt too
  function addPicked(files) {
    const opt = files.find(f => window.OptImport.accepts(f));
    if (opt) loadOptFile(opt);
    const rest = files.filter(f => !window.OptImport.accepts(f));
    if (rest.length) importFiles(rest);
  }
  // With a linked folder, Add images opens the file picker in that folder
  form.querySelector('[data-add-images]').addEventListener('click', async e => {
    if (!folder.handle || !('showOpenFilePicker' in window)) return;   // normal file input
    e.preventDefault();
    try {
      const files = await window.FolderLink.pickFiles(folder.handle);
      if (files.length) addPicked(files);
    } catch (err) {
      notice('error', 'Couldn’t open the file picker: ' + err.message);
    }
  });

  imageInput.addEventListener('change', () => {
    addPicked([...imageInput.files]);
    imageInput.value = '';
  });

  new ResizeObserver(fitStage).observe(stage);

  // ── Init ──
  select(selected);
  fitStage();
  folderEl.hidden = !window.FolderLink.supported;   // Chrome / Edge only

  // For testing / devtools
  window.ProofPage = { importFiles, loadFromPdf, loadOptFile, setFolder, refreshFromFolder };
})();
