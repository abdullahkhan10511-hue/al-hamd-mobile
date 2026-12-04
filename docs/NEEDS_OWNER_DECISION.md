# Items Requiring Owner Decision (`al-hamd-app`)

These business rules, pricing policies, permissions, and legacy-feature choices were observed during the Phase A–C audit and intentionally left unchanged per C2.

| # | Area | Current Behaviour | Options | Recommendation |
|---|---|---|---|---|
| 1 | **Zero-stock online ordering (`allow_zero_stock_orders`)** | **Decided by owner: allowed** (`ON` by default even if DB column/row is absent; stock=0 shows as In Stock and is orderable; inactive/hidden products remain blocked) | — | **Implemented** |
| 2 | **Compare-at price <= price (11 products)** | Admin shows a warning; storefront hides strike-through & `Save %` | **A**: Leave rows as-is / **B**: Run a reviewed SQL cleanup setting `compare_at_price = NULL` where `compare_at_price <= price` | **Option B** (run reviewed SQL after backup) |
| 3 | **POS stock source (`shop_stock` vs `stock`)** | POS deducts `shop_stock` when present; online orders deduct `stock` (warehouse) | **A**: Keep separate (`stock` online, `shop_stock` POS) / **B**: Unify into one shared `stock` pool | **Option A** if counter and warehouse are tracked separately |
| 4 | **POS discount & void permissions** | `CASHIER` has `pos.view`, `pos.create_sale`, `orders.view`; `pos.void_sale` is restricted | **A**: Keep `pos.void_sale` Manager/Owner-only / **B**: Grant `pos.void_sale` to Cashiers | **Option A** (prevents unauthorized bill voids) |
| 5 | **Wholesale & Super-Wholesale pricing tiers** | Only authenticated `WHOLESALE` / `SUPER_WHOLESALE` customers and staff with `pricing.*` see tier prices | **A**: Keep hidden from public / **B**: Show public "Wholesale available on login" badge without prices | **Option A** (or **B** for marketing without price leak) |
| 6 | **Invoice & Order numbering (`ORD-` / `INV-`)** | Atomic `order_sequences` table (`FOR UPDATE`) generates `ORD-YYYY-NNNNNN` and `INV-YYYY-NNNNNN` | **A**: Keep `ORD-YYYY-NNNNNN` / **B**: Reset or pad differently at year rollover | **Option A** |
| 7 | **Tax & Shipping fee rules** | Read from `store_settings` (`tax_percentage`, `standard_shipping_fee`, `free_shipping_threshold`) | **A**: Keep current flat/threshold rules / **B**: Add city/weight-based shipping tiers | **Option A** unless courier rates vary by weight |
| 8 | **Legacy `/admin/blog` redirect** | `/admin/blog` redirects to `/admin`; product pickers in `/admin/homepage`, `/admin/deals`, `/admin/promo-codes` and `/admin/orders/[id]` have been migrated to database APIs | **A**: Keep `/admin/blog` redirect / **B**: Remove `/admin/blog` link completely | **Option B** in next release |
| 9 | **Products in unknown categories (32 live rows)** | Listed in `/admin/categories` ("Products in Unknown Categories") with bulk "Move to Category" | **A**: Owner moves them in `/admin/categories` UI / **B**: Run bulk SQL update after backup | **Option A** via the new Admin UI |
| 10 | **Media library delete button removed** | `/api/admin/media` only lists and uploads inside `getUploadsRootDir()` and blocks delete/rename/overwrite on disk; the delete button was removed from `/admin/media` | **A**: Keep read+upload only (safest) / **B**: Add a DB-backed "Hide from library" flag without deleting files on disk | **Option A** (or **B** if library clutter grows) |

