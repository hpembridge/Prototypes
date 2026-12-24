/* ==================================================================
   SideNav — prototype behavior
   PROTOTYPE ONLY. In Angular this is <app-side-nav> + the router.

   What it does:
     1. Loads side-nav.html (the markup lives there, not in this file)
        and puts it in place of the page's mount point:
          <div class="side-nav-slot" data-side-nav="inventory"></div>
        The slot must be the first child of <body>.
     2. Rebases each link's href (written from the repo root) so it
        works from whatever folder the page is in.
     3. Marks the item named by data-side-nav as active
        (Angular: [class.active]="currentRoute === navLink.route").
     4. Wires the collapse button to toggle .collapsed
        (Angular: toggleSidebar()). The choice is saved in localStorage,
        so the sidebar stays collapsed from page to page.
        Pages can follow it: SideNav.isCollapsed(), SideNav.setCollapsed(),
        and the 'sidenav:collapsed' event on window.

   Page setup:
     <link rel="stylesheet" href="../../shared/styles/index.css" />
     <link rel="stylesheet" href="../../shared/components/side-nav/side-nav.css" />
     ...
     <body>
       <div class="side-nav-slot" data-side-nav="inventory"></div>
       ...
       <script src="../../shared/components/side-nav/side-nav.js"></script>

   Needs a local server (Live Server): browsers block fetch() on file://.
   ================================================================== */
(function () {
  if (window.__sideNavLoaded) return; // guard: some pages load scripts twice
  window.__sideNavLoaded = true;

  const scriptUrl = document.currentScript.src;
  const repoRoot = new URL('../../../', scriptUrl);
  const markupUrl = new URL('side-nav.html', scriptUrl);

  // Storage can be blocked (private windows); the sidebar still works without it
  const COLLAPSED_KEY = 'platinum.sideNav.collapsed';
  function wasCollapsed() {
    try { return localStorage.getItem(COLLAPSED_KEY) === 'true'; } catch { return false; }
  }
  let collapsed = wasCollapsed();
  function setCollapsed(value) {
    collapsed = value;
    try { localStorage.setItem(COLLAPSED_KEY, String(value)); } catch { /* not saved */ }
    document.getElementById('sidebar')?.classList.toggle('collapsed', value);
    window.dispatchEvent(new CustomEvent('sidenav:collapsed', { detail: { collapsed: value } }));
  }
  window.SideNav = { isCollapsed: () => collapsed, setCollapsed };

  // Before the markup loads, so the empty slot doesn't hold the full width
  const applySlot = () => document.querySelector('[data-side-nav]')?.classList.toggle('is-collapsed', collapsed);

  function mount(markup) {
    const slot = document.querySelector('[data-side-nav]');
    if (!slot) return;

    const activeName = slot.dataset.sideNav;
    const template = document.createElement('template');
    template.innerHTML = markup; // markup comes from side-nav.html
    const sidebar = template.content.querySelector('.sidebar');

    sidebar.querySelectorAll('a[href]').forEach(link => {
      const href = link.getAttribute('href');
      if (href !== '#') link.href = new URL(href, repoRoot).href;
    });

    sidebar.querySelectorAll('[data-nav]').forEach(item => {
      const isActive = item.dataset.nav === activeName;
      item.classList.toggle('active', isActive);
      if (isActive) item.setAttribute('aria-current', 'page');
    });

    sidebar.querySelector('[data-side-nav-toggle]').addEventListener('click', () => {
      setCollapsed(!collapsed);
    });
    sidebar.classList.toggle('collapsed', collapsed);

    slot.replaceWith(sidebar);
  }

  function load() {
    applySlot();
    fetch(markupUrl)
      .then(response => response.text())
      .then(mount)
      .catch(() => console.warn('[side-nav] Could not load side-nav.html. Open the page through Live Server, not file://.'));
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', load, { once: true });
  } else {
    load();
  }
})();
