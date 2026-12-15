/* ==================================================================
   LinkedJobsFlyout — prototype behavior. PROTOTYPE ONLY.
   Same flow as ShipmentTrackerFlyout (customer-jobs-page/shipment-tracker.js),
   with linked-jobs wording and the page's job pinned to the group.
   Linked jobs are a general job group; later this may replace the
   shipment tracker creation flow and feed multi-job printing, ship
   tracking, BSR, etc.

   In Angular: linkedJobs, hostId and the pending review become
   component state; lookupJob() is the API call that resolves pasted
   job numbers; the job list is a @for over linkedJobs filtered by the
   search query. Saving would POST the group.

   Data: shared/prototype/data (jobs, customers). "Current customer" is
   the page job's customer; for a management-group property, the other
   properties in that group count as current too.

   Opened by [data-open-linked-jobs] in the job header.
   ================================================================== */
MockData.ready.then(db => {
  const $ = id => document.getElementById(id);
  const pageJob = db.find('jobs', Proto.param('jobId')) || db.all('jobs')[0];
  const current = db.find('customers', pageJob.customerId);
  const groupId = current.managementGroupFlag ? current.id : current.managementGroupId;
  const currentIds = groupId
    ? db.where('customers', 'managementGroupId', groupId).map(c => c.id).concat(groupId)
    : [current.id];
  const label = c => `(${c.id}) ${c.name}`;

  document.querySelectorAll('[data-lj="currentName"]').forEach(el => { el.textContent = label(current); });
  document.querySelectorAll('[data-lj="currentShortName"]').forEach(el => { el.textContent = current.name; });

  const lj = {
    name: $('lj-name'), entry: $('lj-entry'), paste: $('lj-paste'), pasteCount: $('lj-paste-count'),
    pasteAdd: $('lj-paste-add'), pasteActions: $('lj-paste-actions'), review: $('lj-review'),
    multi: $('lj-multi'), noticeMulti: $('lj-notice-multi'), noticeSingle: $('lj-notice-single'),
    hostReview: $('lj-host-review'), toggleReady: $('lj-toggle-ready'), toggleOther: $('lj-toggle-other'),
    reviewAdd: $('lj-review-add'), hostBar: $('lj-host-bar'), hostName: $('lj-host-name'),
    hostMeta: $('lj-host-meta'), hostEdit: $('lj-host-edit'), hostBarSelect: $('lj-host-bar-select'),
    search: $('lj-job-search'), list: $('lj-job-list'), empty: $('lj-job-empty'),
    noMatch: $('lj-job-nomatch'), submit: $('lj-submit'), template: $('linkedJobTemplate'),
  };
  let linkedJobs = [];   // [{ number, name, customerId, customer }]
  let hostId = current.id;
  let pending = null;    // { ready, other, missing, dupes } while reviewing
  let saved = null;      // last saved group, restored on reopen (prototype stand-in for the API)

  function lookupJob(number) {
    const job = db.find('jobs', number);
    if (!job) return null;
    const owner = db.find('customers', job.customerId);
    const isCurrent = currentIds.includes(owner.id);
    return { number: String(job.id), name: job.jobDescription,
      customerId: isCurrent ? current.id : owner.id, customer: isCurrent ? current.name : owner.name };
  }

  const parseNumbers = text => [...new Set(text.split(/[\s,;]+/).map(s => s.trim()).filter(Boolean))];
  const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');
  const isPageJob = job => job.number === String(pageJob.id);

  function fillHostOptions(select, jobs) {
    const ids = [current.id, ...new Set(jobs.map(j => j.customerId).filter(id => id !== current.id))];
    select.replaceChildren(...ids.map(id => {
      const c = db.find('customers', id);
      return new Option(label(c) + (id === current.id ? ' · current' : ''), id);
    }));
    select.value = hostId;
  }

  /* ── Open ── */
  function open() {
    linkedJobs = saved ? saved.jobs.slice() : [lookupJob(pageJob.id)];
    hostId = saved ? saved.hostId : current.id;
    lj.name.value = saved ? saved.name : '';
    pending = null;
    lj.paste.value = '';
    lj.search.value = '';
    showEntry();
    updatePasteCount();
    renderJobs();
    openModal('linkedJobs');
    lj.name.focus();
  }
  document.querySelectorAll('[data-open-linked-jobs]').forEach(el => el.addEventListener('click', open));

  /* ── BulkJobEntry ── */
  function updatePasteCount() {
    const n = parseNumbers(lj.paste.value).length;
    lj.pasteCount.textContent = plural(n, 'job number');
    lj.pasteAdd.disabled = n === 0;
    lj.pasteActions.hidden = lj.paste.value.trim() === '';
  }
  lj.paste.addEventListener('input', updatePasteCount);
  $('lj-paste-clear').addEventListener('click', () => { lj.paste.value = ''; updatePasteCount(); lj.paste.focus(); });

  function showEntry() {
    lj.multi.hidden = true;
    lj.review.hidden = true;
    lj.entry.hidden = false;
  }

  // "Add All": add straight away when every number is the current customer's,
  // not linked yet and found; otherwise show the review
  lj.pasteAdd.addEventListener('click', () => {
    const result = { ready: [], other: [], missing: [], dupes: [] };
    parseNumbers(lj.paste.value).forEach(number => {
      if (linkedJobs.some(j => j.number === number)) { result.dupes.push(number); return; }
      const job = lookupJob(number);
      if (!job) result.missing.push(number);
      else if (job.customerId === current.id) result.ready.push(job);
      else result.other.push(job);
    });
    if (!result.other.length && !result.missing.length && !result.dupes.length) {
      addJobs(result.ready);
      Toastr.success('Added ' + plural(result.ready.length, 'job'));
      lj.paste.value = '';
      updatePasteCount();
      return;
    }
    pending = result;
    showReview();
  });

  /* ── BulkJobReview ── */
  function setSummaryRow(id, count, detail) {
    const row = $(id);
    row.hidden = count === 0;
    row.querySelector('[data-count]').textContent = count;
    const d = row.querySelector('[data-detail]');
    if (d) d.textContent = detail;
  }

  function showReview() {
    const byCustomer = {};
    pending.other.forEach(j => { byCustomer[j.customer] = (byCustomer[j.customer] || 0) + 1; });
    const otherDetail = Object.entries(byCustomer).map(([c, n]) => n + ' · ' + c).join(', ');

    setSummaryRow('lj-sum-ready', pending.ready.length, '');
    setSummaryRow('lj-sum-other', pending.other.length, otherDetail);
    setSummaryRow('lj-sum-missing', pending.missing.length, pending.missing.join(', ') + ' — won’t be linked');
    setSummaryRow('lj-sum-dupe', pending.dupes.length, pending.dupes.join(', ') + ' — skipped');

    lj.multi.hidden = pending.other.length === 0;
    fillHostOptions(lj.hostReview, linkedJobs.concat(pending.other));
    lj.toggleReady.checked = true;
    lj.toggleOther.checked = true;
    updateReviewAdd();
    updateHostNotice();

    lj.entry.hidden = true;
    lj.review.hidden = false;
  }

  const selectedFromReview = () => [
    ...(lj.toggleReady.checked ? pending.ready : []),
    ...(lj.toggleOther.checked ? pending.other : []),
  ];

  function updateReviewAdd() {
    const n = selectedFromReview().length;
    lj.reviewAdd.textContent = 'Add ' + n;
    lj.reviewAdd.disabled = n === 0;
  }

  function updateHostNotice() {
    const multi = lj.toggleOther.checked;
    lj.noticeMulti.classList.toggle('is-inactive', !multi);
    lj.noticeSingle.classList.toggle('is-inactive', multi);
    lj.noticeMulti.setAttribute('aria-hidden', String(!multi));
    lj.noticeSingle.setAttribute('aria-hidden', String(multi));
    lj.hostReview.disabled = !multi;
  }

  lj.toggleReady.addEventListener('change', updateReviewAdd);
  lj.toggleOther.addEventListener('change', () => { updateReviewAdd(); updateHostNotice(); });
  $('lj-review-edit').addEventListener('click', () => { pending = null; showEntry(); lj.paste.focus(); });

  lj.reviewAdd.addEventListener('click', () => {
    const jobs = selectedFromReview();
    const total = pending.ready.length + pending.other.length + pending.missing.length + pending.dupes.length;
    const notAdded = total - jobs.length;
    if (lj.toggleOther.checked && pending.other.length) hostId = Number(lj.hostReview.value);
    addJobs(jobs);
    Toastr.success('Added ' + plural(jobs.length, 'job') + (notAdded ? ' · ' + notAdded + ' not added' : ''));
    pending = null;
    lj.paste.value = '';
    updatePasteCount();
    showEntry();
  });

  /* ── GroupHostBar ── */
  $('lj-host-change').addEventListener('click', () => {
    lj.hostEdit.hidden = !lj.hostEdit.hidden;
    fillHostOptions(lj.hostBarSelect, linkedJobs);
    if (!lj.hostEdit.hidden) lj.hostBarSelect.focus();
  });
  lj.hostBarSelect.addEventListener('change', () => {
    hostId = Number(lj.hostBarSelect.value);
    lj.hostEdit.hidden = true;
    renderJobs();
  });

  /* ── LinkedJobList ── */
  function addJobs(jobs) {
    jobs.forEach(job => { if (!linkedJobs.some(j => j.number === job.number)) linkedJobs.push(job); });
    renderJobs();
  }

  function renderJobs() {
    const q = lj.search.value.trim().toLowerCase();
    lj.list.replaceChildren();
    let shown = 0;
    linkedJobs.forEach(job => {
      const hay = (job.number + ' ' + job.name + ' ' + job.customer).toLowerCase();
      if (q && !hay.includes(q)) return;
      shown++;
      const row = lj.template.content.firstElementChild.cloneNode(true);
      row.querySelector('[data-job-number]').textContent = job.number;
      const name = row.querySelector('[data-job-name]');
      name.textContent = job.name;
      name.title = job.name;
      // "This job" pill + no remove button for the page's job (Angular: @if)
      row.querySelector('[data-job-current]').hidden = !isPageJob(job);
      const tag = row.querySelector('[data-job-customer]');
      tag.hidden = job.customerId === hostId;
      tag.textContent = job.customer;
      const remove = row.querySelector('[data-job-remove]');
      remove.hidden = isPageJob(job);
      remove.setAttribute('aria-label', 'Unlink job ' + job.number);
      remove.addEventListener('click', () => {
        linkedJobs = linkedJobs.filter(j => j.number !== job.number);
        renderJobs();
      });
      lj.list.appendChild(row);
    });

    // Only the page's job is in the group
    lj.empty.hidden = linkedJobs.length > 1;
    lj.noMatch.hidden = !(q && shown === 0);
    lj.noMatch.querySelector('[data-query]').textContent = lj.search.value.trim();

    const spansCustomers = linkedJobs.some(j => j.customerId !== current.id);
    if (!spansCustomers) { hostId = current.id; lj.hostEdit.hidden = true; }
    const others = linkedJobs.filter(j => j.customerId !== hostId);
    const otherCustomers = new Set(others.map(j => j.customerId));
    lj.hostBar.hidden = !spansCustomers;
    lj.hostName.textContent = label(db.find('customers', hostId));
    lj.hostMeta.textContent = 'Includes ' + plural(others.length, 'job') + ' from ' + plural(otherCustomers.size, 'other customer');

    // A group needs at least one job besides this one
    lj.submit.disabled = linkedJobs.length < 2;
  }
  lj.search.addEventListener('input', renderJobs);

  /* ── Save ── */
  lj.submit.addEventListener('click', () => {
    const name = lj.name.value.trim() || 'Untitled group';
    saved = { name, hostId, jobs: linkedJobs.slice() };
    const where = hostId === current.id ? '' : ' under ' + label(db.find('customers', hostId));
    Toastr.success('Linked ' + plural(linkedJobs.length, 'job') + ' as “' + name + '”' + where);
    closeModal('linkedJobs');
  });
});
