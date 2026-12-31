# Platinum prototypes

A static HTML/CSS copy of the Platinum app, for showing direction and feel. It is
built from Platinum Core's own templates and CSS, with new work layered on top.
It is not a handoff-ready build.

## Run it

Open the repo root in VS Code and start Live Server. The repo's root `index.html`
lists the projects; `Platinum/index.html` goes straight to the Dashboard. Use the
side nav from there. Pages fetch their data
and partials, so they don't work from `file://`.

## Structure

```
shared/
  styles/                 Core's design system (libs/shared/styles), verbatim
  components/             App frame, one folder per Core component
    app-shell/            page layout (app.component) + app-shell.html page template
    side-nav/             sidebar
    breadcrumb-bar/       breadcrumbs
    entity-search/        global search
    toastr/               toasts
    modal-shell/          centered modal + side flyout
    ship-to-table/        ship-to edit, bulk edit and delete (job page + labels page)
    plus-minus-number-input/
  prototype/              PROTOTYPE ONLY — never copied to Core
    data/*.csv            one shared set of mock data
    mock-data.js          loads the CSVs
    proto.js              tiny stand-ins for bindings + the router
    include.js            pulls HTML partials into a page
    prototype.css
app/                      mirrors apps/platinum/src/app/features
  dashboard/dashboard-homepage/     Core search row + Location Board (new)
  job/job-management/               Core job page (production + shipping tabs)
  job/create-new-job/               create / duplicate job flyout (new)
  customer/customer-management/     Core customer page
  customer/create-new-customer/     create customer flyout (new)
  shipping/job-shipping-page/       Shipping board (new; replaces the list on Jack's branch)
  shipping/job-shipping-labels-page/ packing labels page (redesign of Jack's branch)
  inventory/                        Core library + catalog pages
  tools/tools-homepage/             Core tools page
  tools/bindery-calculator/         new
  tools/rollout-manager/            new
  tools/integrated-mcs/             new (MCS + Cover Visualizer + Bindery Proofing + hardware)
  activity/activity-page/           Activity inbox (new)
prototypes/               older prototypes not yet folded in
experiments/
```

## What's Core and what's new

- **Core, translated:** any page or file whose header says "Translated from
  Platinum Core" or "Copied verbatim from Platinum Core". CSS copies are
  verbatim — update them by re-copying from Core.
- **New work:** Location Board, Activity, Bindery Calculator, Rollout Manager,
  the create flyouts, and anything flagged NEW or "prototype-only" in comments.
- **Prototype-only behavior:** everything in `shared/prototype/` and each page's
  `*.js`. Angular replaces it with stores, services and the router.

## Adding a page

1. Copy `shared/components/app-shell/app-shell.html` to `app/<feature>/<component>/`.
2. Set the side nav's active item and the page content. Drop the whole
   `.app-page-chrome` block (breadcrumbs + global search) if the page is
   reachable directly from the sidebar — keep it only on pages you reach
   by drilling in from another page (a detail view, a sub-page).
3. Read data with `MockData.ready.then(db => …)`; link with `Proto.url()`.
4. Add the route to `ROUTES` in `shared/prototype/proto.js`.

## Mock data

See `shared/prototype/data/README.md`.
