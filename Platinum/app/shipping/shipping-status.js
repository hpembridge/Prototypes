/* ==================================================================
   ShippingStatus — PROTOTYPE ONLY. Which lane of the shipping board a
   job is in. While a job is on the board, its job status is the lane's
   name. Moves are kept for this browser tab.
   Angular: the job's status, saved through the API.

   ShippingStatus.get(db, jobId)       → lane id, or undefined if not on the board
   ShippingStatus.set(jobId, statusId)
   ShippingStatus.jobStatus(db, job)   → lane name, or the job's own status
   ShippingStatus.jobIds(db)           → every job on the board
   ================================================================== */
(function () {
  const KEY = 'proto.shippingStatus';
  function saved() {
    try { return JSON.parse(sessionStorage.getItem(KEY)) || {}; } catch { return {}; }
  }
  function get(db, jobId) {
    const id = saved()[jobId];
    // A saved lane that no longer exists goes back to the mock data's
    return db.find('shipping-statuses', id) ? id : db.where('shipping-jobs', 'jobId', jobId)[0]?.shippingStatusId;
  }
  window.ShippingStatus = {
    SHIPPED: 4,
    get,
    set(jobId, statusId) {
      try { sessionStorage.setItem(KEY, JSON.stringify({ ...saved(), [jobId]: statusId })); } catch { /* not kept */ }
    },
    jobStatus: (db, job) => db.find('shipping-statuses', get(db, job.id))?.description ?? job.statusDescription,
    jobIds: db => [...new Set([...db.all('shipping-jobs').map(row => row.jobId), ...Object.keys(saved()).map(Number)])]
      .filter(id => get(db, id)),
  };
})();
