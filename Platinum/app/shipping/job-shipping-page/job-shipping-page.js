/* ==================================================================
   JobShippingPage (Shipping board) — prototype behavior. PROTOTYPE ONLY.
   shipping-jobs.csv picks the jobs. Drag a card to change its status;
   printing a first label on the labels page moves it to In Progress.
   Angular: *ngFor per column + an API call that saves the status.
   ================================================================== */
MockData.ready.then(db => {
  const board = document.querySelector('.loc-board');
  const columns = [...board.querySelectorAll('.loc-column')];

  // Stripe colour by production type id (classes in jobs-dashboard.css)
  const STRIPES = { 1: 'prod-printing', 2: 'prod-bindery', 3: 'prod-paper', 4: 'prod-pdf', 5: 'prod-wood', 6: 'prod-hardware', 7: 'prod-pressproof' };
  const time = job => (job.targetDate ? new Date(job.targetDate).getTime() : Infinity);

  const jobs = db.all('shipping-jobs').map(row => {
    const job = db.find('jobs', row.jobId);
    const customer = db.find('customers', job.customerId);
    const addresses = db.where('job-ship-tos', 'jobId', job.id).length;
    const shipWiths = ShipWiths.list(db, job.id);
    return {
      ...job,
      addressLabel: `${addresses} ${addresses === 1 ? 'address' : 'addresses'}`,
      shipWithLabel: shipWiths.length ? `Ships with ${shipWiths.join(', ')}` : '',
      customerLabel: `(${customer.id}) ${customer.name}`,
    };
  }).sort((a, b) => time(a) - time(b));

  function render() {
    columns.forEach(column => {
      const cards = column.querySelector('.loc-column__cards');
      const inColumn = jobs.filter(job => ShippingStatus.get(db, job.id) === Number(column.dataset.statusId));
      column.querySelector('.loc-column__count').textContent = inColumn.length;
      Proto.show(column.querySelector('.loc-column__empty'), inColumn.length === 0);
      Proto.list(cards, document.getElementById('shipping-card-template'), inColumn, (card, job) => {
        card.dataset.jobId = job.id;
        card.classList.add(STRIPES[job.productionTypeId]);
        TargetDate.show(card.querySelector('[data-target-date]'), job.targetDate, Number(column.dataset.statusId) === ShippingStatus.SHIPPED);
        Proto.show(card.querySelector('[data-field="shipWithLabel"]'), !!job.shipWithLabel);
      });
    });
  }
  document.querySelector('.shipping-count').textContent = `${jobs.length} jobs`;
  render();

  /* ── Open a job ── */
  const open = card => { location.href = Proto.url('job-shipping-labels', { jobId: card.dataset.jobId }); };
  board.addEventListener('click', e => { const card = e.target.closest('.job-card'); if (card) open(card); });
  board.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('.job-card')) open(e.target); });

  /* ── Drag a card to another column ── */
  let dragging = null;
  const clear = name => board.querySelectorAll('.' + name).forEach(el => el.classList.remove(name));
  board.addEventListener('dragstart', e => {
    dragging = e.target.closest('.job-card');
    if (!dragging) return;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', dragging.dataset.jobId);
    dragging.classList.add('is-dragging');
    dragging.closest('.loc-column').classList.add('is-source');
    board.classList.add('is-dragging');
  });
  board.addEventListener('dragover', e => {
    const column = e.target.closest('.loc-column');
    clear('is-drop-target');
    if (!dragging || !column || column.classList.contains('is-source')) return;
    e.preventDefault();
    column.classList.add('is-drop-target');
  });
  board.addEventListener('drop', e => {
    const column = e.target.closest('.loc-column');
    if (!dragging || !column) return;
    e.preventDefault();
    ShippingStatus.set(dragging.dataset.jobId, Number(column.dataset.statusId));
    render();
  });
  board.addEventListener('dragend', () => {
    dragging = null;
    board.classList.remove('is-dragging');
    ['is-dragging', 'is-source', 'is-drop-target'].forEach(clear);
  });
});
