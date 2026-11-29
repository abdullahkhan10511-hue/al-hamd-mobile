# Orders & Billing — Audit Findings & Fixes (`al-hamd-app`)

## 1. Regression Check (Public Checkout vs Admin POS)
- **Verified**: Public `POST /api/orders` forces `orderSource = 'ONLINE'` and never accepts `posDiscountValue`.
- **Verified**: Admin POS UI (`app/admin/pos/page.tsx`) routes counter sales exclusively through `createPosSale` -> `POST /api/admin/pos` (`requireAdmin` + `pos.create_sale` + CSRF), NOT through the public `/api/orders` route.

---

## 2. Findings & Fixes

| Severity | Location | Finding | Fix Applied |
| --- | --- | --- | --- |
| **Critical** | `lib/db/repositories/orders.ts:300-352` | `generateNextOrderIdInDb()` and `generateNextInvoiceNumberInDb()` ran outside the transaction connection without locking, causing duplicate `ORD-YYYY-NNNNNN` / `INV-YYYY-NNNNNN` collisions under concurrent `Promise.all` order bursts. | **FIXED**: Added `allocateOrderAndInvoiceNumbers(conn)` inside `createOrderInDb` using transactional `order_sequences` (`FOR UPDATE`) + in-process mutex + fallback `FOR UPDATE` scan, plus additive migration `scripts/migrations/add_order_sequences.sql`. |
| **Critical** | `lib/db/repositories/orders.ts:846-869` | `updateOrderStatusInDb` allowed arbitrary status transitions (e.g., `Cancelled` -> `Shipped`) and updated `status = 'Cancelled'` without restoring stock. Also `voidOrderInDb` read the order without `FOR UPDATE`, risking double-restock under concurrent cancel requests. | **FIXED**: Added `ALLOWED_STATUS_TRANSITIONS`, delegated `'Cancelled'` transitions in `updateOrderStatusInDb` to `voidOrderInDb`, and locked the order row `FOR UPDATE` inside `voidOrderInDb`. |
| **High** | `app/api/orders/route.ts:206-310` | Public `POST /api/orders` did not reject `inactive`/`archived` products, did not apply `product_models` price or `product_bulk_pricing` (`discount_percentage`) tiers, and did not validate promo `startDate`, `expiryDate`, `minimumOrderAmount`, `usageLimit`, `perCustomerLimit`, or `onlineAllowed`. | **FIXED**: Enforced `status === 'active'`, model price lookup, `product_bulk_pricing` tier discount, and full promo validation + `400` rejection on invalid/expired/used-up promos. |
| **High** | `app/api/orders/route.ts:182-194` | Payment method check relied only on `allowedCustomerTypes` without explicitly enforcing `RETAIL = COD only` and `WHOLESALE / SUPER_WHOLESALE = no COD`. | **FIXED**: Explicitly rejected non-COD for `RETAIL` and COD for `WHOLESALE`/`SUPER_WHOLESALE` with `400`. |
| **High** | `lib/db/repositories/orders.ts:802-819` | `createOrderInDb` called `recordPromoUsageInDb()` on the external pool outside `conn` transaction and without `FOR UPDATE` usage limit locking. | **FIXED**: Moved `promo_code_usages` insert and `promotions.used_count` increment inside `createOrderInDb`'s `conn` transaction with `FOR UPDATE` limit check. |
| **Medium** | `lib/db/repositories/pos.ts:68-150` | `createPosSaleInDb` ignored valid `salePrice` on products and accepted `params.promoCode` in `CreatePosSaleParams` without validating or applying it. | **FIXED**: Applied valid `salePrice < price` when no model override is present, implemented server-side `promoCode` validation (`posAllowed`, dates, min-order, limits), and standardized 2-decimal rounding. |
| **Medium** | `app/api/admin/shop-bills/route.ts:38` | `POST` handler used `getAdminSessionAsync` without `assertSameOrigin` CSRF check. | **FIXED**: Added `assertSameOrigin` check (note: check CRLF match if editing, verified in Phase 4). |

---

## 3. New Additive SQL Migration Needed for Owner
1. `scripts/migrations/add_order_sequences.sql` — idempotent `CREATE TABLE IF NOT EXISTS order_sequences` for deadlock-free atomic `ORD-YYYY-NNNNNN` and `INV-YYYY-NNNNNN` allocation.

