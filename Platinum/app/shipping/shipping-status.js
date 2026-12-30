/* ==================================================================
   ShippingStatus — PROTOTYPE ONLY. Remembers which shipping column a
   job is in while you click between the board and the labels page
   (this browser tab only). Angular: the job's shippingStatusId, saved
   through the API.
   ================================================================== */
(function () {
  const KEY = 'proto.shippingStatus';
  function saved() {
    try { return JSON.parse(sessionStorage.getItem(KEY)) || {}; } catch { return {}; }
  }
  window.ShippingStatus = {
    SHIPPING: 1, PRIORITY: 2, IN_PROGRESS: 3, SHIPPED: 4,
    get: (db, jobId) => saved()[jobId] ?? db.where('shipping-jobs', 'jobId', jobId)[0]?.shippingStatusId,
    set(jobId, statusId) {
      try { sessionStorage.setItem(KEY, JSON.stringify({ ...saved(), [jobId]: statusId })); } catch { /* not kept */ }
    },
  };
})();
