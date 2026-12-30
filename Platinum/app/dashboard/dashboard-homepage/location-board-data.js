/**
 * Location Board — data adapter. PROTOTYPE ONLY.
 * ─────────────────────────────────────────────────────────────
 * The board was built on its own constants (JOBS, LOCATIONS, NOTES …).
 * Those now come from the shared mock data (shared/prototype/data),
 * reshaped here into the same globals so location-board.js didn't
 * have to change. location-board.js starts on LocationBoardData.ready.
 *
 * Source tables → globals:
 *   scan-locations, departments        → LOCATIONS, DEPARTMENTS
 *   jobs + customers + lookups         → JOBS
 *   job-details + job-notes (detail)   → DETAILS_BY_JOB
 *   job-notes (general)                → NOTES
 *   job-contacts (proofing)            → PROOF_CONTACTS
 *   job-scans, job-time-entries        → SCANS, TIME_ENTRIES
 *   users, current-user                → DESIGNERS, DESIGNER_BY_JOB, USERS, CURRENT_USER
 *   board-views                        → VIEWS, MY_VIEW_IDS
 */

/* Production type → card stripe class (presentation, not data). */
const PROD_CLASS = {
  'Bindery':       'prod-bindery',
  'Printing':      'prod-printing',
  'PDF Only':      'prod-pdf',
  'Paper':         'prod-paper',
  'Woodshop Only': 'prod-wood',
  'Menu Hardware': 'prod-hardware',
  'Press Proof':   'prod-pressproof',
};

window.LocationBoardData = {
  ready: MockData.ready.then(db => {
    const byJob = (rows, map) => rows.reduce((acc, r) => { (acc[r.jobId] ||= []).push(map(r)); return acc; }, {});
    const users = db.all('users');
    const userName = id => (users.find(u => u.id === id) || {}).displayName;

    window.DEPARTMENTS = Object.fromEntries(db.all('departments').map(d => [d.id, d.name]));
    window.LOCATIONS = db.all('scan-locations');

    window.JOBS = db.all('jobs').map(j => {
      const customer = db.find('customers', j.customerId);
      const group = customer.managementGroupId ? db.find('customers', customer.managementGroupId) : null;
      return {
        number: j.id,
        description: j.jobDescription,
        customerNumber: customer.id,
        customer: customer.name,
        mgmtGroupId: group ? group.id : null,
        mgmtGroup: group ? group.name : 'Independent',
        jobType: db.find('job-types', j.jobTypeId).description,
        prodType: db.find('production-types', j.productionTypeId).description,
        locationId: j.scanLocationId,
        targetDate: j.targetDate,
      };
    });

    /* Detail cards: same sections as the job page's Production tab. */
    const SECTIONS = [['General', 'detailGeneralData', ['description']], ['Paper', 'detailPaper', []],
      ['Print Finishing', 'detailPrintFinishing', []], ['Bindery Finishing', 'detailBinderyFinishing', []]];
    const formatName = p => p.replace(/([A-Z])/g, ' $1').replace(/^./, c => c.toUpperCase());
    const detailNotes = db.all('job-notes').filter(n => n.noteTypeId === 2);
    window.DETAILS_BY_JOB = byJob(db.all('job-details'), d => ({
      title: d.detailGeneralData.description,
      sections: SECTIONS.map(([name, key, skip]) => ({
        name,
        specs: Object.entries(d[key] || {})
          .filter(([p, v]) => v !== null && v !== false && !skip.includes(p))
          .map(([p, v]) => [formatName(p), v === true ? '✓' : v]),
      })).filter(s => s.specs.length),
      note: (detailNotes.find(n => n.detailId === d.id) || {}).noteText || '',
    }));

    window.NOTES = byJob(db.all('job-notes').filter(n => n.noteTypeId === 1),
      n => ({ text: n.noteText, author: n.noteName, date: n.lastModifiedOn }));
    window.PROOF_CONTACTS = byJob(db.all('job-contacts').filter(c => c.jobContactTypeId === 1), c => c.contactMethodVal);
    window.SCANS = byJob(db.all('job-scans'), s => ({ locationId: s.scanLocationId, who: s.who, via: s.via, at: s.at }));
    window.TIME_ENTRIES = byJob(db.all('job-time-entries'), t => ({ who: t.who, minutes: t.minutes, task: t.task, proof: t.proof, at: t.at }));

    window.DESIGNERS = users.filter(u => u.isDesigner).map(u => u.displayName);
    window.DESIGNER_BY_JOB = Object.fromEntries(db.all('jobs').filter(j => j.designerUserId).map(j => [j.id, userName(j.designerUserId)]));
    window.CURRENT_USER = db.currentUser().shortName;
    window.USERS = users.map(u => u.shortName);

    const views = db.all('board-views');
    window.VIEWS = views.map(v => ({ id: v.id, name: v.name, owner: v.owner, locationIds: v.locationIds }));
    window.MY_VIEW_IDS = views.filter(v => v.isMine).map(v => v.id);
  }),
};
