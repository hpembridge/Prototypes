/* ==================================================================
   JobManagementPage — prototype behavior. PROTOTYPE ONLY.
   In Angular this is JobManagementPage + JobGeneralDataManagement +
   JobDetailManagement + ShippingDistributionManagement reading from
   the job stores. Here it reads shared/prototype/data.

   Simulated: loading the job (?jobId=), tabs, collapsible widgets,
   opening asides, copying proofing contacts, the notes filter,
   editing a note, the Edit Job Detail aside (tabs + add-on fields).
   ================================================================== */
MockData.ready.then(db => {
  const $ = sel => document.querySelector(sel);
  const listIn = (container, items, each) => {
    Proto.list(container, container.querySelector(':scope > template'), items, each);
    Proto.show(container.querySelector(':scope > [data-empty]'), items.length === 0);
  };
  const numbered = notes => notes.map((n, i) => ({ ...n, num: `(${i + 1})` }));
  const withName = jc => jc.map(c => {
    const contact = db.find('customer-contacts', c.contactId) || {};
    return { ...c, name: `${contact.firstName || ''} ${contact.lastName || ''}`.trim() };
  });

  /* ── Load the job ── */
  const job = db.find('jobs', Proto.param('jobId')) || db.all('jobs')[0];
  const customer = db.find('customers', job.customerId);
  const group = customer.managementGroupId ? db.find('customers', customer.managementGroupId) : null;
  const notes = db.where('job-notes', 'jobId', job.id);
  const jobContacts = withName(db.where('job-contacts', 'jobId', job.id));
  const contactsOfType = id => jobContacts.filter(c => c.jobContactTypeId === id);
  const proofing = contactsOfType(1);

  document.title = `${job.id} ${job.jobDescription} — Platinum`;
  Proto.fill(document.body, {
    job, customer,
    jobType: db.find('job-types', job.jobTypeId),
    productionType: db.find('production-types', job.productionTypeId),
    proofingContactsEmailStr: proofing.map(c => c.contactMethodVal).join('; '),
  });

  /* ── Breadcrumbs ── */
  const crumb = name => $(`[data-crumb="${name}"]`);
  Proto.show(crumb('group'), !!group);
  if (group) {
    crumb('group').querySelector('a').href = Proto.url('customer', { custId: group.id });
    crumb('group').querySelector('.breadcrumb-bar__label').textContent = `(${group.id}) ${group.name}`;
  }
  crumb('customer').querySelector('a').href = Proto.url('customer', { custId: customer.id });
  crumb('customer').querySelector('.breadcrumb-bar__label').textContent = `(${customer.id}) ${customer.name}`;
  crumb('job').querySelector('.breadcrumb-bar__label').textContent = `(${job.id}) ${job.jobDescription}`;

  /* ── Header ── */
  $('[data-customer-link]').href = Proto.url('customer', { custId: customer.id });
  const dot = $('[data-job-status-dot]');
  dot.classList.toggle('status-dot--success', job.statusDescription === 'Billed');
  dot.classList.toggle('status-dot--warning', !job.productionApprovedDate);
  dot.classList.toggle('status-dot--info', !!job.productionApprovedDate && job.statusDescription !== 'Billed');
  Proto.show($('[data-approved]'), !!job.productionApprovedDate);
  Proto.show($('[data-trello="send"]'), !job.trelloCardId);
  Proto.show($('[data-trello="open"]'), !!job.trelloCardId);
  Proto.show($('[data-avatar="sales"]'), !!customer.salesPerson);
  Proto.show($('[data-avatar="billing"]'), !!customer.billingAssociation);

  /* ── Counts + lists ── */
  const generalNotes = numbered(notes.filter(n => n.noteTypeId === 1));
  const shippingNotes = numbered(notes.filter(n => n.noteTypeId === 3));
  const billingNotes = numbered(notes.filter(n => n.noteTypeId === 4));
  const shipTos = db.where('job-ship-tos', 'jobId', job.id);
  const counts = { proofingContacts: proofing.length, generalNotes: generalNotes.length, shippingNotes: shippingNotes.length, shipNotifyContacts: contactsOfType(3).length, shipTos: shipTos.length };
  document.querySelectorAll('[data-count]').forEach(el => { el.textContent = counts[el.dataset.count]; });

  listIn($('[data-list="generalNotes"]'), generalNotes);
  listIn($('[data-list="shippingNotes"]'), shippingNotes);
  listIn($('[data-list="billingNotes"]'), billingNotes);
  listIn($('[data-list="shipNotifyContacts"]'), contactsOfType(3));
  listIn($('[data-list="billingContacts"]'), contactsOfType(2));
  Proto.show($('[data-menumaker]'), !!(job.menuMakerOrderNo && job.menuMakerMenuNo));

  /* Job flags: a warning pill per flag that's on */
  document.querySelectorAll('[data-job-flag]').forEach(pill => Proto.show(pill, !!job[pill.dataset.jobFlag]));

  /* Shipped-with label: shows when this job ships together with another job */
  Proto.show($('[data-shipped-with]'), !!job.shippedWithJobId);
  $('[data-shipped-with-job]').textContent = job.shippedWithJobId || '';

  /* ── Production tab: detail cards ── */
  const SECTIONS = [
    ['General', 'detailGeneralData', ['description']],
    ['Paper', 'detailPaper', []],
    ['Print Finishing', 'detailPrintFinishing', []],
    ['Bindery Finishing', 'detailBinderyFinishing', []],
    ['Interior Boards', 'detailInteriorBoards', []],
  ];
  // Core: formatPropertyName — "numberOfPanels" → "Number Of Panels"
  const formatName = prop => prop.replace(/([A-Z])/g, ' $1').replace(/^./, c => c.toUpperCase());
  const details = db.where('job-details', 'jobId', job.id);
  listIn($('[data-list="details"]'), details, (card, detail) => {
    card.dataset.id = detail.id;
    const body = card.querySelector('.detail-card-body');
    const notesBox = card.querySelector('[data-detail-notes]');
    listIn(notesBox, numbered(notes.filter(n => n.detailId === detail.id)));
    const missing = [];
    SECTIONS.forEach(([title, key, skip]) => {
      const data = detail[key] || {};
      const tiles = Object.entries(data)
        .filter(([prop, value]) => value !== null && value !== false && !skip.includes(prop))
        .map(([prop, value]) => ({ label: formatName(prop), value: value === true ? '✓' : value }));
      if (!tiles.length) { missing.push(title); return; }
      const section = body.querySelector('[data-section-template]').content.firstElementChild.cloneNode(true);
      Proto.fill(section, { title });
      listIn(section.querySelector('[data-spec-tiles]'), tiles);
      body.insertBefore(section, body.querySelector('[data-missing]'));
    });
    Proto.show(card.querySelector('[data-missing]'), missing.length > 0);
    Proto.fill(card.querySelector('[data-missing]'), { missingLabel: missing.join(', ') });
  });

  /* ── Shipping tab ── */
  const packagesOf = shipTo => db.where('job-ship-to-packages', 'shipToId', shipTo.id);
  const renderShipTos = term => {
    const t = (term || '').toLowerCase();
    const rows = shipTos.filter(s => !t || JSON.stringify(s.address).toLowerCase().includes(t));
    listIn($('[data-list="shipTos"]'), rows.map(s => {
      const method = db.find('shipping-methods', s.shippingMethodId) || {};
      return { ...s, method: method.description, carrier: (db.find('shipping-carriers', method.carrierId) || {}).label,
        cityLine: `${s.address.city}, ${s.address.stateId} ${s.address.zipCode}` };
    }), (row, shipTo) => {
      const pkgs = packagesOf(shipTo);
      listIn(row.querySelector('[data-packages-dates]'), pkgs);
      listIn(row.querySelector('[data-packages-tracking]'), pkgs, (li, p) => {
        const status = { 1: 'delivered', 0: 'transit', '-1': 'error' }[p.statusValue];
        li.querySelector('.ship-status-dot').classList.add('ship-status-dot--' + status);
      });
    });
  };
  renderShipTos();
  $('[data-ship-search]').addEventListener('input', e => renderShipTos(e.target.value));

  /* ── Tabs ── */
  document.querySelectorAll('[data-tab]').forEach(btn => btn.addEventListener('click', () => {
    document.querySelectorAll('[data-tab]').forEach(b => {
      b.classList.toggle('active', b === btn);
      b.setAttribute('aria-pressed', b === btn);
    });
    document.querySelectorAll('[data-tab-panel]').forEach(p => Proto.show(p, p.dataset.tabPanel === btn.dataset.tab));
    showConstruction(btn.dataset.tab === 'construction');
  }));

  /* ── Construction tab (NEW): the Integrated MCS ──
     The workspace markup is included (include.js) and runs its own script
     (window.IntegratedMcs). On this tab the header's main action is the
     MCS's Save (label from the 'mcs:stage' event) and Print Ticket steps
     down to secondary.
     Angular: the IntegratedMcs component in the tab, Save bound to its service. */
  const mcsSave = document.querySelector('[data-mcs-save]');
  const mcsMenu = document.querySelector('[data-mcs-save-menu]');
  const mcsToggle = document.querySelector('[data-mcs-save-toggle]');
  const printBtn = document.getElementById('print-btn-simple');
  const mcs = () => window.IntegratedMcs;

  function showConstruction(on) {
    Proto.show(mcsSave, on);
    printBtn.classList.toggle('btn-primary', !on);
    printBtn.classList.toggle('btn-secondary', on);
    if (!on) { setMenu(false); return; }
    if (mcs()) {
      mcs().setJob(job.id);
      mcs().refresh();   // the preview measures itself now that the tab is visible
      document.querySelector('[data-mcs-save-main]').textContent = mcs().saveLabel();
    }
  }

  function setMenu(open) {
    mcsMenu.hidden = !open;
    mcsToggle.setAttribute('aria-expanded', String(open));
  }

  window.addEventListener('mcs:stage', e => {
    document.querySelector('[data-mcs-save-main]').textContent = e.detail.label;
  });
  document.querySelector('[data-mcs-save-main]').addEventListener('click', () => mcs() && mcs().saveDefault());
  mcsToggle.addEventListener('click', e => { e.stopPropagation(); setMenu(mcsMenu.hidden); });
  mcsMenu.querySelectorAll('[data-mcs-output]').forEach(item => item.addEventListener('click', () => {
    setMenu(false);
    if (mcs()) mcs().saveOutput(item.dataset.mcsOutput);
  }));
  document.addEventListener('click', e => { if (!mcsSave.contains(e.target)) setMenu(false); });

  /* ── Widgets collapse ── */
  document.querySelectorAll('[data-widget-toggle]').forEach(btn => btn.addEventListener('click', () => {
    const collapsed = btn.closest('.widget').classList.toggle('widget--collapsed');
    btn.setAttribute('aria-expanded', !collapsed);
  }));

  /* ── Asides ── */
  document.querySelectorAll('[data-open-aside]').forEach(el => el.addEventListener('click', () => openModal(el.dataset.openAside)));

  document.querySelectorAll('[data-copy-proofing]').forEach(el => el.addEventListener('click', () => {
    navigator.clipboard?.writeText(proofing.map(c => c.contactMethodVal).join('; '));
    Toastr.success('Proofing contacts copied');
  }));

  // Edit Job Information: options + current values
  document.querySelectorAll('#modal-editJob [data-options]').forEach(select => {
    db.all(select.dataset.options).forEach(o => select.add(new Option(o.description, o.id)));
  });
  document.querySelectorAll('#modal-editJob [data-input]').forEach(input => {
    const value = job[input.dataset.input];
    if (input.type === 'checkbox') input.checked = !!value; else input.value = value ?? '';
  });

  // Manage Notes: type filter + search
  const noteTypes = db.all('job-note-types');
  const filterBar = $('[data-note-filters]');
  let noteFilter = 0;
  const renderNotes = () => {
    const term = $('[data-notes-search]').value.toLowerCase();
    listIn($('[data-list="allNotes"]'), notes
      .filter(n => !noteFilter || n.noteTypeId === noteFilter)
      .filter(n => !term || n.noteText.toLowerCase().includes(term))
      .map(n => {
        const type = noteTypes.find(t => t.id === n.noteTypeId);
        const detail = n.detailId ? db.find('job-details', n.detailId) : null;
        return { ...n, typeLabel: type.description + (type.detailSpecific && detail ? ' ' + detail.detailNum : '') };
      }), (card, n) => { card.dataset.id = n.id; });
  };
  listIn(filterBar, noteTypes, (pill, type) => { pill.dataset.noteFilter = type.id; });

  // Manage Notes: list mode ↔ edit mode (Core: editingJobNote)
  const notesAside = $('#modal-notes');
  noteTypes.forEach(t => notesAside.querySelector('[data-note-type-options]').add(new Option(t.description, t.id)));
  details.forEach(d => notesAside.querySelector('[data-note-detail-options]').add(new Option(`Detail ${d.detailNum}`, d.id)));
  const showNoteDetailField = () => {
    const type = noteTypes.find(t => String(t.id) === notesAside.querySelector('[data-note-type-options]').value);
    Proto.show(notesAside.querySelector('[data-note-detail-field]'), !!type?.detailSpecific);
  };
  const setNotesMode = (mode, note) => {
    notesAside.querySelectorAll('[data-notes-mode]').forEach(el => Proto.show(el, el.dataset.notesMode === mode));
    if (mode === 'edit') {
      Proto.fillInputs(notesAside.querySelector('#notesEditorPane'), note);
      showNoteDetailField();
    }
  };
  notesAside.querySelector('[data-note-type-options]').addEventListener('change', showNoteDetailField);
  notesAside.querySelector('[data-add-note]').addEventListener('click', () => setNotesMode('edit', { noteTypeId: noteTypes[0].id, noteText: '' }));
  notesAside.querySelector('[data-close-note]').addEventListener('click', () => setNotesMode('list'));
  $('[data-list="allNotes"]').addEventListener('click', e => {
    const card = e.target.closest('[data-edit-note]')?.closest('.notes-card');
    if (card) setNotesMode('edit', notes.find(n => String(n.id) === card.dataset.id));
  });
  document.querySelectorAll('[data-open-aside="notes"]').forEach(el => el.addEventListener('click', () => setNotesMode('list')));
  filterBar.addEventListener('click', e => {
    const pill = e.target.closest('[data-note-filter]');
    if (!pill) return;
    noteFilter = Number(pill.dataset.noteFilter);
    filterBar.querySelectorAll('[data-note-filter]').forEach(p => p.classList.toggle('active', p === pill));
    renderNotes();
  });
  $('[data-notes-search]').addEventListener('input', renderNotes);
  renderNotes();

  // Job Contacts: one group per contact type
  listIn($('[data-list="contactGroups"]'), db.all('job-contact-types'), (group, type) => {
    listIn(group.querySelector('[data-group-contacts]'), contactsOfType(type.id));
  });

  // Edit Job Detail: tabs, add-on fields, fill from the clicked card
  const detailAside = $('#modal-editDetail');
  const showDetailTab = tab => {
    detailAside.querySelectorAll('[data-detail-tab]').forEach(b => b.classList.toggle('active', b.dataset.detailTab === tab));
    detailAside.querySelectorAll('[data-detail-panel]').forEach(p => Proto.show(p, p.dataset.detailPanel === tab));
  };
  // An add-on shows while any control that names it is checked / on
  // (Core: *ngIf on lamination, uvCoat, roundedCorners, clip, showColorInputField, showBindingTypeInputField)
  const refreshAddons = () => detailAside.querySelectorAll('[data-addon]').forEach(addon => {
    const owners = [...detailAside.querySelectorAll('[data-reveal]')].filter(el => el.dataset.reveal.split(' ').includes(addon.dataset.addon));
    Proto.show(addon, owners.some(el => el.checked));
  });
  detailAside.querySelectorAll('[data-detail-tab]').forEach(b => b.addEventListener('click', () => showDetailTab(b.dataset.detailTab)));
  detailAside.addEventListener('change', refreshAddons);
  $('[data-list="details"]').addEventListener('click', e => {
    const card = e.target.closest('[data-edit-detail]')?.closest('.detail-card');
    if (!card) return;
    const detail = details.find(d => String(d.id) === card.dataset.id);
    Proto.fillInputs(detailAside, detail);
    listIn(detailAside.querySelector('[data-list="editDetailNotes"]'), numbered(notes.filter(n => n.detailId === detail.id)));
    showDetailTab('general');
    refreshAddons();
    openModal('editDetail');
  });

  document.addEventListener('modal:saved', e => {
    if (e.detail.name === 'editJob') Toastr.success('Job updated');
    if (e.detail.name === 'editDetail') Toastr.success('Job detail saved');
    if (e.detail.name === 'notes') Toastr.success('Job note saved');
    if (e.detail.name === 'jobContacts') Toastr.success('Job contacts saved');
  });
});
