/* ==================================================================
   ShipWith — prototype behavior. PROTOTYPE ONLY.
   A job can ship with one other job (Core: job.shipWithJob; Gold's
   field). Items going to the same address ship together.

   Kept on the job it was entered on, for this browser tab. Entering it
   on job A does not fill in job B.

   ShipWith.get(db, jobId)                 → job number or null
   ShipWith.set(jobId, otherJobId | null)
   ShipWith.matches(db, shipTos, otherId)  → the other job's ship-tos at
                                             addresses in shipTos
   ================================================================== */
(function () {
  const KEY = 'proto.shipWith';

  function saved() {
    try { return JSON.parse(sessionStorage.getItem(KEY)) || {}; } catch { return {}; }
  }

  window.ShipWith = {
    get(db, jobId) {
      const entered = saved();
      return jobId in entered ? entered[jobId] : db.find('jobs', jobId).shippedWithJobId;
    },
    set(jobId, otherJobId) {
      try { sessionStorage.setItem(KEY, JSON.stringify({ ...saved(), [jobId]: otherJobId })); } catch { /* not kept */ }
    },
    matches: (db, shipTos, otherJobId) => db.where('job-ship-tos', 'jobId', otherJobId)
      .filter(other => shipTos.some(s => s.address.id === other.address.id)),
  };
})();
