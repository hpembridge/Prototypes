/* ==================================================================
   Proto — PROTOTYPE ONLY. Small helpers that stand in for Angular's
   template bindings and router. Nothing here goes to Core.

   Proto.fill(root, data)
     Sets text on every [data-field="path.to.value"] inside root
     (Angular: {{ path.to.value }}).

   Proto.fillInputs(root, data)
     Sets the value of every [data-input="path.to.value"] inside root
     (checkboxes get .checked; a .toggle-row around one gets .on)
     (Angular: [(ngModel)]="path.to.value").

   Proto.list(container, template, items, each?)
     Clones <template> once per item into container, fills it, then
     calls each(node, item, index) for anything more
     (Angular: *ngFor / @for). Re-running replaces the earlier clones.

   Proto.url(route, params?)   → URL of a page in this repo
   Proto.param(name)           → query string value, e.g. ?jobId=
   Proto.show(el, visible)     → toggles [hidden]   (Angular: @if)
   ================================================================== */
(function () {
  const root = new URL('../../', document.currentScript.src);

  /* Every page that links to another page goes through here, so a
     page can move without hunting down links. Angular: the router. */
  const ROUTES = {
    'dashboard':        'app/dashboard/dashboard-homepage/dashboard-homepage.html',
    'job':              'app/job/job-management/job-management-page.html',
    'job-shipping':     'app/shipping/job-shipping-page/job-shipping-page.html',
    'job-shipping-labels': 'app/shipping/job-shipping-labels-page/job-shipping-labels-page.html',
    'customer':         'app/customer/customer-management/customer-management-page.html',
    'customer-jobs':    'app/customer/customer-jobs-page/customer-jobs-page.html',
    'inventory':        'app/inventory/inventory-library-page/inventory-library-page.html',
    'inventory-catalog':'app/inventory/view-catalog-page/view-inventory-catalog-page.html',
    'tools':            'app/tools/tools-homepage/tools-homepage.html',
    'bindery-calculator': 'app/tools/bindery-calculator/bindery-calculator.html',
    'rollout-manager':  'app/tools/rollout-manager/index.html',
    'proof-desk':       'app/tools/proof-desk/proof-desk.html',
    'integrated-mcs':   'app/tools/integrated-mcs/integrated-mcs.html',
    'activity':         'app/activity/activity-page/index.html',
    'users-access':     'app/security/users-access-management/index.html',
  };

  function get(obj, path) {
    return path.split('.').reduce((v, key) => (v == null ? v : v[key]), obj);
  }

  // The root itself counts too (a cloned <button data-field> is its own root)
  const within = (rootEl, sel) => [...(rootEl.matches?.(sel) ? [rootEl] : []), ...rootEl.querySelectorAll(sel)];

  function fill(rootEl, data) {
    within(rootEl, '[data-field]').forEach(el => {
      const value = get(data, el.dataset.field);
      el.textContent = value == null ? '' : value;
    });
    return rootEl;
  }

  function fillInputs(rootEl, data) {
    within(rootEl, '[data-input]').forEach(el => {
      const value = get(data, el.dataset.input);
      if (el.type === 'checkbox') {
        el.checked = !!value;
        el.closest('.toggle-row')?.classList.toggle('on', el.checked);
      } else el.value = value == null ? '' : value;
    });
    return rootEl;
  }

  function list(container, template, items, each) {
    container.querySelectorAll('[data-proto-clone]').forEach(el => el.remove());
    const anchor = template.parentElement === container ? template : null;
    items.forEach((item, index) => {
      const fragment = template.content.cloneNode(true);
      const nodes = [...fragment.children];
      nodes.forEach(node => { node.dataset.protoClone = ''; fill(node, item); if (each) each(node, item, index); });
      container.insertBefore(fragment, anchor);
    });
  }

  function url(route, params) {
    const u = new URL(ROUTES[route] || route, root);
    Object.entries(params || {}).forEach(([k, v]) => u.searchParams.set(k, v));
    return u.href;
  }

  const param = name => new URLSearchParams(location.search).get(name);
  const show = (el, visible) => { if (el) el.hidden = !visible; };

  /* Links written as <a data-route="job" data-route-job-id="118392">
     get their href here, so markup never hard-codes a path. */
  function wireRoutes(scope) {
    (scope || document).querySelectorAll('[data-route]').forEach(a => {
      const params = {};
      Object.entries(a.dataset).forEach(([k, v]) => {
        if (k.startsWith('routeParam')) params[k.charAt(10).toLowerCase() + k.slice(11)] = v;
      });
      a.href = url(a.dataset.route, params);
    });
  }

  window.Proto = { fill, fillInputs, list, url, param, show, wireRoutes, ROUTES };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => wireRoutes(), { once: true });
  } else {
    wireRoutes();
  }
})();
