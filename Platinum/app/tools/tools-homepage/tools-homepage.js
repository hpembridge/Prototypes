/* ==================================================================
   ToolsHomepage — prototype behavior. PROTOTYPE ONLY.
   Core builds this from side-nav.json (each nav entry's toolLinks).
   TOOL_GROUPS below copies the entries from Core's side-nav.json and
   adds the prototype tools (marked NEW). Links with no page here go
   nowhere. Stars toggle favorites in memory.
   ================================================================== */
const TOOL_GROUPS = [
  { header: 'Job Management', links: [
    { label: 'Job Shipping/Distribution' }, { label: 'Scan History' }, { label: 'Detail History' },
    { label: 'Time Tracker' }, { label: 'Interior Boards' }, { label: 'Linked Jobs' } ] },
  { header: 'Shipping', links: [
    { label: 'Shipping Labels', route: 'job-shipping', favorite: true },   // NEW
    { label: 'TV Report' } ] },
  { header: 'Customer Management', links: [
    { label: 'Manage Customer Addresses' }, { label: 'Automated Billing Statements' } ] },
  { header: 'Production', links: [
    { label: 'Bindery Scheduler Request' },
    { label: 'Proof Desk', route: 'proof-desk', favorite: true },
    { label: 'Bindery Calculator', route: 'bindery-calculator', favorite: true },   // NEW
    { label: 'Rollout Manager', route: 'rollout-manager', favorite: true },          // NEW
    { label: 'Integrated MCS', route: 'integrated-mcs', favorite: true } ] },        // NEW
  { header: 'TV Reports', links: [ { label: 'TV (Print)' }, { label: 'TV (Bindery)' } ] },
  { header: 'Development', links: [ { label: 'Get Encrypted Values' }, { label: 'Update Log Editor' } ] },
  { header: 'Security', links: [ { label: 'Manage Roles and Permissions' }, { label: 'Manage User Access' } ] },
];

document.addEventListener('DOMContentLoaded', () => {
  const fillColumn = (column, groups) => Proto.list(column, column.querySelector(':scope > template'), groups, (box, group) => {
    const links = box.querySelector('[data-tool-links]');
    Proto.list(links, links.querySelector(':scope > template'), group.links, (row, link) => {
      const a = row.querySelector('.tool-link');
      if (link.route) a.href = Proto.url(link.route);
      const star = row.querySelector('.fa-star');
      star.classList.toggle('favorited-link-icon', !!link.favorite);
      star.addEventListener('click', () => star.classList.toggle('favorited-link-icon'));
    });
  });
  fillColumn(document.querySelector('[data-list="toolsOdd"]'), TOOL_GROUPS.filter((g, i) => i % 2 === 0));
  fillColumn(document.querySelector('[data-list="toolsEven"]'), TOOL_GROUPS.filter((g, i) => i % 2 === 1));
}, { once: true });
