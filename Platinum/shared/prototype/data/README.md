# Mock data

One set of data for every page. Edit the CSVs in Excel, Numbers or Sheets
(keep them as CSV). `mock-data.js` loads all of them; pages read them with
`db.all('jobs')`, `db.find('jobs', 118392)` and `db.where('job-notes', 'jobId', 118392)`.

Column names follow Platinum Core's domain models (`libs/domain/models`).
A column named `a.b` becomes a nested object (`detailPaper.size` →
`detail.detailPaper.size`). Columns ending in `Ids` hold `1|2|3` lists.

## Tables

| File | Core model | Notes |
| --- | --- | --- |
| customers.csv | Customer | Management groups are customers with `managementGroupFlag` true |
| customer-contacts.csv | CustomerContact | |
| customer-contact-methods.csv | CustomerContact_ContactMethod | `EM` email, `WK` work, `MO` mobile |
| addresses.csv | Address | |
| customer-shipping-accounts.csv | CustomerShippingAccount | |
| jobs.csv | Job | `scanLocationId`, `designerUserId`, `shippedWithJobId`, `commercialInvoice`, `targetDate` are prototype-only; target dates are made up. 118315 + 118326 are the ship-with example: different customers, 5 and 3 addresses, 2 shared |
| job-details.csv | JobDetail | General / Paper / Print Finishing / Bindery Finishing columns |
| job-notes.csv | JobNote | |
| job-contacts.csv | JobContact | |
| job-ship-tos.csv, job-ship-to-packages.csv | JobShipTo, JobShipToPackage | |
| job-types, production-types, job-note-types, job-contact-types, customer-types, shipping-* | lookups | |
| shipping-jobs.csv, shipping-statuses.csv | ShippingJob, ShippingStatus | which jobs show on the Shipping board; the picks are made up. Shipping, Shipping Priority and Shipped match scan locations 70, 96 and 97. A job on the board shows its lane as its job status instead of `jobs.statusDescription` |
| shipping-accounts.csv | ShippingAccount | company (CMP) accounts; made up |
| inventory-*.csv | InventoryLibrary, InventoryCatalog, InventoryStockType, InventoryItem | quantities are `onOrder / inHouse / allocated` per stock type |
| inventory-catalog-attributes.csv, inventory-item-attributes.csv | — | prototype-only. Which attributes a catalog has (Ring Size, End Style…) and each item's values. Hardware differs too much by catalog for product line / family / color |
| scan-locations.csv, departments.csv | — | real Loc_tab.xlsx contents (from the Location Board) |
| job-scans, job-time-entries, board-views | — | prototype-only, Location Board |
| users.csv, current-user.csv | PlatinumUser | `departmentId`, `position`, `authType`, `enableDUO2Factor`, `isSalesman`, `trelloUser`, `trelloBoardId` are prototype-only |
| roles.csv, user-roles.csv | PlatinumUserRole | |
| role-permissions.csv | PlatinumDefinedRole_PlatinumPermission | which permissions each role carries; the mappings are made up, the role and permission names are real |
| permissions.csv, user-permission-overrides.csv | PlatinumUserPermission, PlatinumUserRoleOverride | `addFlag`/`removeFlag` mirror the Core override model |

## Flags

- Lookup ids (note types 1–4, contact types 1–3, customer types) are assumed,
  not taken from the database. Core code shows 1 = General note, 3 = Shipping
  note, 1 = Proofing contact, 3 = Shipping notification; the rest are guesses.
- Catalog item counts (`numItems`) are display numbers; only Bookcloth and the
  Hardware catalogs have items.
- The Hardware library is the contents of hardware.xlsx, one catalog per tab.
  Ring binders are split into one item per finish. Barcodes are made up, and
  there are no quantities yet (they show N/A). The Integrated MCS reads it.
- The Rollout Manager and Bindery Calculator still use their own data files.
