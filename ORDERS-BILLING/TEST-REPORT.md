# Orders & Billing — Test Report (`al-hamd-app`, branch `release-1`)

## 1. Automated Test Results

| Suite | Command | Result | Details |
| --- | --- | --- | --- |
| **Unit Tests** | `npm run test:unit` | **PASS (13/13)** | `matching.test.ts` (6), `pricing.test.ts` (4), `security.test.ts` (3) |
| **Integration Tests (Local Test DB)** | `npm run test:integration` | **PASS (15/15)** | `api-contract.test.ts` (6) + `orders-billing.test.ts` (9) against local in-memory SQLite-backed MySQL pool initialized from `scripts/migrations/schema.sql` + additive migrations (`tests/helpers/localTestDb.ts`) |
| **Playwright E2E** | `npm run test:e2e` | **PASS (10/10)** | `storefront.spec.ts` across `desktop-1440` (`1440x900`) and `mobile-375` (`375x812`) against local `next start` |
| **Consolidated Checks** | `npm run verify:all` | **PASS (8/8)** | `verify-step17`, `20`, `21`, `22`, `23`, `24`, `27`, `28` |
| **TypeScript** | `npx tsc --noEmit` | **PASS (0 errors)** | Clean compilation |
| **ESLint** | `npm run lint` | **PASS (0 errors, 1,421 warnings)** | Zero errors |
| **Production Build** | `npm run build` | **PASS** | 111 static/dynamic routes compiled cleanly |

### Orders & Billing Integration Cases (`tests/integration/orders-billing.test.ts`)
1. **PASS**: Rejects tampered client `price`, `subtotal`, `discount`, `total`, and `posDiscountValue` on public `POST /api/orders`; forces `orderSource = 'ONLINE'`.
2. **PASS**: Applies `sale_price` for retail and `product_bulk_pricing` (`discount_percentage`) tier by quantity (`10+` units).
3. **PASS**: Rejects `price <= 0` (Price on request) and `archived` products with `400`.
4. **PASS**: Enforces payment method rules per customer type (`RETAIL` = COD only; `WHOLESALE`/`SUPER_WHOLESALE` = no COD).
5. **PASS**: Validates promo codes (`EXPIRED10` -> `400`, `USEDUP` -> `400`, `FLAT200` below min order -> `400`, `SAVE10` single-use per customer -> `201` then `400` on reuse).
6. **PASS**: `Promise.all` of 20 concurrent orders produces 20 unique `ORD-YYYY-NNNNNN` & `INV-YYYY-NNNNNN` IDs and deducts exact stock (`-20`).
7. **PASS**: Cancelling/voiding restores stock once; double-void rejects; invalid status transitions (`Cancelled` -> `Shipped`) reject.
8. **PASS**: `POST /api/admin/pos` rejects unauthenticated public calls (`401`); POS sale caps discount at 100% (`total >= 0`) and deducts `shop_stock` only (warehouse `stock` untouched).
9. **PASS**: Customer A reading Customer B's order (`GET /api/orders/[id]`) is rejected with `403`.

---

## 2. Additive `.sql` Migration Required for Owner
Run once (idempotent):
- `scripts/migrations/add_order_sequences.sql` (`CREATE TABLE IF NOT EXISTS order_sequences`)

---

## 3. Short Manual Localhost Checklist for Owner
1. **Retail Checkout (COD)**: Add an active product + check that only COD is offered on `/checkout`; place order; verify Order Number, Invoice Number, and Total on the order success screen match Admin Orders and `orders` row.
2. **Wholesale Checkout (No COD)**: Sign in as a Wholesale/Super Wholesale account; verify COD is hidden on `/checkout` and tier pricing matches DB; place order with bank transfer.
3. **Price-on-Request Product**: Open a `price = 0` product; verify `"Contact for Price"` / WhatsApp inquiry is shown and Add to Cart is disabled.
4. **Promo Code Apply/Remove**: Apply a valid promo on `/checkout`, verify discount and total update, remove it, and try an expired code (rejected).
5. **Admin POS Sale & Void**: Open `/admin/pos`, add an item, apply a valid discount, complete sale, print/view bill, then void it and verify `shop_stock` is restored once.
6. **Admin Order Cancel**: Cancel an online order in `/admin/orders` and verify warehouse `stock` is restored once and `inventory_logs` records the restock.

