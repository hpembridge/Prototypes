/* ==================================================================
   ShipWiths — prototype behavior. PROTOTYPE ONLY.
   A ship-with is another job that ships together with this one wherever
   the two share an address.

   Core: job.shipWithJob holds one job; the old shipping labels tool
   checks a job number against this job's addresses
   (ShippingController ship-with-list → matchedAddresses). Here a job can
   have several, and a pair shows on both jobs. Kept for this browser tab.

   ShipWiths.list(db, jobId)                  → job ids, sorted
   ShipWiths.matches(db, shipTos, otherJobId) → the other job's ship-tos
                                                at addresses in shipTos
   ShipWiths.mount({ db, job, shipTos, onSave })  the Ship Withs aside
   ================================================================== */
(function () {
  const KEY = 'proto.shipWiths';
  const $ = sel => document.querySelector(sel);

  function pairs(db) {
    try {
      const saved = JSON.parse(sessionStorage.getItem(KEY));
      if (saved) return saved;
    } catch { /* fall through to the mock data */ }
    return db.all('jobs').filter(j => j.shippedWithJobId).map(j => [j.id, j.shippedWithJobId]);
  }

  const list = (db, jobId) => [...new Set(pairs(db)
    .filter(pair => pair.includes(jobId))
    .map(([a, b]) => (a === jobId ? b : a)))].sort();

  function save(db, jobId, others) {
    const kept = pairs(db).filter(pair => !pair.includes(jobId));
    try { sessionStorage.setItem(KEY, JSON.stringify([...kept, ...others.map(id => [jobId, id])])); } catch { /* not kept */ }
  }

  const matches = (db, shipTos, otherJobId) => db.where('job-ship-tos', 'jobId', otherJobId)
    .filter(other => shipTos.some(s => s.address.id === other.address.id));

  function mount({ db, job, shipTos, onSave }) {
    let draft = [];

    function render() {
      const listEl = $('[data-list="shipWithDraft"]');
      Proto.list(listEl, listEl.querySelector('template'), draft.map(id => ({
        id,
        name: db.find('jobs', id).jobDescription,
        matchLabel: `${matches(db, shipTos, id).length} of ${shipTos.length} addresses match`,
      })), (row, item) => {
        row.querySelector('[data-remove-ship-with]').dataset.removeShipWith = item.id;
        row.querySelector('[data-ship-with-job]').href = Proto.url('job', { jobId: item.id });
      });
      Proto.show($('[data-ship-withs-empty]'), draft.length === 0);
    }

    function showError(message) {
      $('[data-ship-with-error]').textContent = message;
      Proto.show($('[data-ship-with-error]'), !!message);
      $('#sw-job').classList.toggle('is-invalid', !!message);
    }

    function add() {
      const id = Number($('#sw-job').value.trim());
      const other = db.find('jobs', id);
      if (!other) return showError('Not a valid job number');
      if (id === job.id) return showError('This is the job you have open');
      if (draft.includes(id)) return showError(`Job ${id} is already added`);
      if (!matches(db, shipTos, id).length) return showError(`Job ${id} has no addresses in common with this job`);
      draft.push(id);
      $('#sw-job').value = '';
      showError('');
      render();
    }

    // On document because the aside loads after this script
    document.addEventListener('click', e => {
      if (e.target.closest('[data-open-ship-withs]')) {
        draft = list(db, job.id);
        $('#sw-job').value = '';
        showError('');
        render();
        openModal('shipWiths');
      } else if (e.target.closest('[data-add-ship-with]')) add();
      else if (e.target.closest('[data-remove-ship-with]')) {
        const id = Number(e.target.closest('[data-remove-ship-with]').dataset.removeShipWith);
        draft = draft.filter(d => d !== id);
        render();
      } else if (e.target.closest('[data-save-ship-withs]')) {
        save(db, job.id, draft);
        closeModal('shipWiths');
        Toastr.success('Ship Withs Updated');
        onSave();
      }
    });
    document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'sw-job') add(); });
  }

  window.ShipWiths = { list, matches, mount };
})();
