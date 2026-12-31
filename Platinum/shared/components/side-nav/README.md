# SideNav

Shared sidebar for every Platinum prototype page. Mirrors Platinum Core's
`apps/platinum/src/app/shared/components/side-nav/`.

| File | Holds | Angular equivalent |
| --- | --- | --- |
| `side-nav.html` | All markup | `side-nav.component.html` |
| `side-nav.css` | Section 1: Core CSS, verbatim. Section 2: prototype-only additions | `side-nav.component.css` |
| `side-nav.js` | Prototype behavior only: mount, active state, collapse | `side-nav.component.ts` + router |

## Add it to a page

```html
<!-- Inside the app shell (see shared/components/app-shell/app-shell.html) -->
<aside class="app-sidenav">
  <div class="side-nav-slot" data-side-nav="inventory"></div>
</aside>
...
<script src="../../../shared/components/side-nav/side-nav.js"></script>
```

`data-side-nav` names the active item: `activity`, `dashboard`, `insights`,
`inventory`, `tools`, `bindery-calculator`, `rollout-manager`.
Leave it empty when no item matches (job and customer pages).

Start new pages from `shared/components/app-shell/app-shell.html`; it already has the slot.
Open pages through Live Server: `fetch()` doesn't work on `file://`.

## Nav map

| Item | Opens |
| --- | --- |
| Activity (new, not in Core) | `app/activity/activity-page/index.html` |
| Dashboard | `app/dashboard/dashboard-homepage/dashboard-homepage.html` |
| Insights | `prototypes/reports-page-refactor/index.html` |
| Inventory | `app/inventory/inventory-library-page/inventory-library-page.html` |
| Tools | `app/tools/tools-homepage/tools-homepage.html` |
| Bindery Calculator | `app/tools/bindery-calculator/bindery-calculator.html` |
| Rollout Manager | `app/tools/rollout-manager/index.html` |
| Help, Logout | `#` (no pages yet) |

## Differences from Core (review before handoff)

- Items are `<a href>` links; Core uses `(click)` on `<div>`s.
- Activity item is new.
- `.sb-hr--nav` replaces Core's inline `style="margin:6px 4px"` (no token for those values).
- Collapse button toggles `.collapsed`; Core's `toggleSidebar()` is currently a no-op. The state is saved in `localStorage` (`platinum.sideNav.collapsed`) and shared by every page. `window.SideNav` and the `sidenav:collapsed` event let a page follow it (the Integrated MCS options rail does).
- Icons are 16px in a 20px box (Core: 12px in 16px).
- Sidebar hides when printing.
