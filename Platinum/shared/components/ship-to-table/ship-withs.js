/* ==================================================================
   ShipWith — prototype behavior. PROTOTYPE ONLY.
   A job can ship with one other job (Core: job.shipWithJob; Gold's
   field). Items going to the same address ship together.

   A ship-with goes both ways: entering job B on job A also shows A on B,
   so both jobs open the same shipping labels page. Kept for this
   browser tab.

   ShipWith.get(db, jobId)                 → job number or null
   ShipWith.set(db, jobId, otherJobId | null)
   ShipWith.place(db, shipTo)              → text that is equal for two
                                             ship-tos at the same address
   ShipWith.matches(db, shipTos, otherId)  → the other job's ship-tos at
                                             addresses in shipTos
   ShipWith.errorFor(db, jobId, text)      → error message, or ''
   ShipWith.toastSaved(db, jobId, otherId)
   ShipWith.mountField({ db, job, input, onSave })  the Ships with field
                                             (job page)
   ================================================================== */
(function () {
  const KEY = 'proto.shipWith';

  function saved() {
    try { return JSON.parse(sessionStorage.getItem(KEY)) || {}; } catch { return {}; }
  }

  function get(db, jobId) {
    const entered = saved();
    if (jobId in entered) return entered[jobId];
    return db.find('jobs', jobId).shippedWithJobId
      ?? db.where('jobs', 'shippedWithJobId', jobId).find(other => !(other.id in entered))?.id
      ?? null;
  }

  function set(db, jobId, otherJobId) {
    const entered = saved();
    // Jobs either one was paired with before no longer have a ship-with
    [jobId, otherJobId].filter(Boolean).forEach(id => {
      const before = get(db, id);
      if (before) entered[before] = null;
    });
    entered[jobId] = otherJobId;
    if (otherJobId) entered[otherJobId] = jobId;
    try { sessionStorage.setItem(KEY, JSON.stringify(entered)); } catch { /* not kept */ }
  }

  // Street, suite and zip rather than the address id: two customers each
  // have their own address record for the same building
  function place(db, shipTo) {
    const a = db.find('addresses', shipTo.address.id) || shipTo.address;
    return [a.streetAddr, a.aptSuiteUnit, a.zipCode].map(v => String(v ?? '').trim().toLowerCase()).join('|');
  }

  function matches(db, shipTos, otherJobId) {
    const places = new Set(shipTos.map(s => place(db, s)));
    return db.where('job-ship-tos', 'jobId', otherJobId).filter(other => places.has(place(db, other)));
  }

  // What's wrong with a typed job number, or '' if job jobId can ship with it
  function errorFor(db, jobId, text) {
    const other = db.find('jobs', text);
    if (!other) return 'Not a valid job number';
    if (other.id === jobId) return 'A job can’t ship with itself';
    const taken = get(db, other.id);
    return taken && taken !== jobId ? `${other.id} already ships with ${taken}` : '';
  }

  function toastSaved(db, jobId, otherId) {
    if (matches(db, db.where('job-ship-tos', 'jobId', jobId), otherId).length) Toastr.success(`Ships with ${otherId}`);
    else Toastr.warning(`Saved, but job ${otherId} has no addresses in common with this job`);
  }

  function mountField({ db, job, input, onSave }) {
    input.value = get(db, job.id) ?? '';
    input.addEventListener('change', () => {
      const text = input.value.trim();
      if (text === String(get(db, job.id) ?? '')) { input.classList.remove('is-invalid'); return; }
      const error = text ? errorFor(db, job.id, text) : '';
      input.classList.toggle('is-invalid', !!error);
      if (error) { Toastr.error(error); return; }
      set(db, job.id, text ? Number(text) : null);
      onSave();
      if (text) toastSaved(db, job.id, Number(text));
      else Toastr.success('Ship-with removed');
    });
  }

  window.ShipWith = { get, set, place, matches, errorFor, toastSaved, mountField };
})();
