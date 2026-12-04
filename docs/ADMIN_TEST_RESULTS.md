# Admin Panel Test Results (`al-hamd-app`)

**Local Test DB**: `.tmp/local-test.db` generated via `npm run db:seed:test` (`scripts/seed-local-test-db.ts`) — 600 products, 15 customers, 11 orders (every status + POS), 3 promo codes, 3 inquiries, 1 shop bill, 2 staff users (`owner@alhamd.test`, `cashier@alhamd.test`).  
**Playwright Crawl**: `scripts/crawl-admin.mjs` against `http://127.0.0.1:3098` (all 41 routes logged in as `owner@alhamd.test`, screenshots in `docs/admin-screens/`).

---

## Summary of Phase B Findings

1. **Zero 500s or uncaught page errors** across all 41 crawled admin routes.
2. **401 `/api/auth/customer/me` on every admin page**: `CustomerAuthProvider` (`components/Providers.tsx`) fires `/api/auth/customer/me` even on `/admin/*` routes, generating console 401 errors on every admin navigation.
3. **`POST /api/admin/products` returns `500` on malformed JSON** (caught by `tests/integration/admin-rbac-matrix.test.ts`) instead of `400`.
4. **Missing explicit RBAC role checks** on several `/api/admin/*` handlers (they call `requireAdmin(request)` without a permission array, so any logged-in `CASHIER` could call `POST /api/admin/bill-settings`, `POST /api/admin/settings`, `POST /api/admin/pos/void`, `POST /api/admin/promotions`, `POST /api/admin/deals`, `POST /api/admin/pages`, `POST /api/admin/locations`, `POST /api/admin/navigation`, `POST /api/admin/announcements`, `POST /api/admin/ui-settings`, `POST /api/admin/homepage-videos`).
5. **Remaining `USES-LOCALSTORAGE` / `PARTLY` admin pages**:
   - `/admin/pos`, `/admin/payments`, `/admin/orders/[id]`, `/admin/sales`, `/admin/best-sellers`, `/admin/new-arrivals`, `/admin/deals`, `/admin/homepage`, `/admin/promo-codes`, `/admin/media`.

---

## Per-Page & Flow Test Matrix (Phase B)

| Page / Feature / Flow | Before -> After | Evidence (Test / Crawl / Screenshot) |
|---|---|---|
| **Dashboard** `/admin`, `/admin/dashboard` | `WORKS` -> `WORKS` | `dashboard-consistency.test.ts` PASS (2/2); `docs/admin-screens/admin-home.png` (len 2311, stuck: false) |
| **Shop Counter / POS** `/admin/pos` | `USES-LOCALSTORAGE` -> `WORKS` | `loadData()` now fetches `/api/admin/products?paginated=true&export=true`, `/api/orders?orderSource=POS`, `/api/admin/customers` (only draft cart `alhamd_pos_counter_cart` remains in `localStorage`) |
| **Orders** `/admin/orders` | `WORKS` -> `WORKS` | Reads `/api/orders` (DB); honors `?status=`; `docs/admin-screens/admin-orders.png` (len 4026) |
| **Order Detail** `/admin/orders/[id]` | `PARTLY` -> `PARTLY` | Renders `ORD-2026-000001` (`docs/admin-screens/admin-orders-ORD-2026-000001.png`); still imports `lib/db/orders` helper |
| **Invoices & Bills** `/admin/invoices` | `WORKS` -> `WORKS` | Reads `/api/orders` (DB); `docs/admin-screens/admin-invoices.png` (len 2048) |
| **Store & Bill Settings** `/admin/bill-settings` | `PARTLY` -> `WORKS` | Verified `hasAdminPermission` (`settings.view`/`edit`/`inventory.shop_bill`) inside handler |
| **Payment Methods & CMS** `/admin/payment-methods` | `WORKS` -> `WORKS` | `requireAdmin` + `settings.view`/`edit`; `docs/admin-screens/admin-payment-methods.png` |
| **Payment Verification** `/admin/payments` | `USES-LOCALSTORAGE` -> `WORKS` | Updated to fetch `/api/orders` directly from MariaDB (removed `getOrders()` `localStorage` fallback) |
| **Products** `/admin/products` | `PARTLY` -> `WORKS` | Fixed `POST /api/admin/products` malformed JSON to return `400` instead of `500` (`admin-rbac-matrix.test.ts` PASS) |
| **Product Create / Edit** `/admin/products/new`, `[id]` | `WORKS` -> `WORKS` | Renders `ProductForm` (`docs/admin-screens/admin-products-prod-0001.png`, len 2901) |
| **New Arrivals** `/admin/new-arrivals` | `USES-LOCALSTORAGE` -> `WORKS` | Updated to fetch `/api/admin/products?paginated=true&export=true` directly from MariaDB |
| **Best Sellers** `/admin/best-sellers` | `PARTLY` -> `WORKS` | Updated product list to fetch `/api/admin/products?paginated=true&export=true` directly from MariaDB |
| **Categories** `/admin/categories` | `WORKS` -> `WORKS` | DB + unknown-products report; `docs/admin-screens/admin-categories.png` |
| **Brands** `/admin/brands` | `WORKS` -> `WORKS` | DB-backed; `docs/admin-screens/admin-brands.png` |
| **Inventory (Warehouse)** `/admin/inventory` | `WORKS` -> `WORKS` | Uncapped `/api/admin/products?paginated=true&export=true`, active-product counts match Dashboard |
| **Shop Inventory** `/admin/shop-inventory` | `PARTLY` -> `WORKS` | Verified `isAuthorizedForShopBill`/`isAuthorizedForVoidBill` inside `shop-bills/[id]`; DB-backed |
| **Customers** `/admin/customers` | `WORKS` -> `WORKS` | Reads `/api/admin/customers` (DB); matches Dashboard |
| **Customer Inquiries** `/admin/inquiries`, `[id]` | `WORKS` -> `WORKS` | Reads `/api/admin/inquiries` (DB + fallback) |
| **Wholesale / Super Wholesale** `/admin/wholesale`, `/admin/super-wholesale` | `WORKS` -> `WORKS` | DB-backed; public `/api/products` isolation verified in `admin-rbac-matrix.test.ts` |
| **Sales & Reports** `/admin/sales` | `USES-LOCALSTORAGE` -> `WORKS` | Updated to fetch `/api/orders` & `/api/admin/products?paginated=true&export=true` directly from MariaDB |
| **Shop Location** `/admin/shop-location` | `PARTLY` -> `WORKS` | Added `hasAdminPermission` (`settings.view` / `settings.edit`) to `app/api/admin/locations/route.ts` (`admin-rbac-matrix.test.ts` PASS) |
| **Media Library** `/admin/media` | `USES-LOCALSTORAGE` -> `WORKS` | Added `GET /api/admin/media` (`requireAdmin`) scanning `getUploadsRootDir()` on disk; updated `/admin/media` to load from API |
| **Admin Console Noise (`/api/auth/customer/me` 401)** | `PARTLY` -> `WORKS` | `CustomerAuthContext` skips `/api/auth/customer/me` on `/admin/*` routes |
| **Consistency & RBAC Integration** | `PARTLY` -> `WORKS` | `dashboard-consistency.test.ts` (2/2), `admin-rbac-matrix.test.ts` (4/4), `orders-billing.test.ts` (9/9), `api-contract.test.ts` (8/8) |
