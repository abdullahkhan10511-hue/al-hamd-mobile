# Phase 2 — Safe Cleanup Report (`al-hamd-app`, branch `release-1`)

## 1. Actions Performed

1. **Archived `SAFE TO REMOVE` Files to `_security_backups/step30_cleanup/`** (zero hard deletes):
   - `scripts/add-route-permissions.mjs`
   - `scripts/add-server-only.mjs`
   - `scripts/apply-fixes.js`
   - `scripts/clean-remaining-firebase.mjs`
   - `scripts/remove-firebase.mjs`
   - `scripts/step6b-patch.mjs`
   - `scripts/backup-step1.js`
   - `lib/db/admins.ts` (legacy wrapper with hardcoded `'admin123'` fallback; callers updated to import `canAccessAdminRoute` directly from `@/lib/permissions`)
2. **Consolidated Duplicate Utilities**:
   - Extracted `sanitizeCustomer` and `SanitizedCustomer` into canonical client-safe helper `lib/customerSanitizer.ts`.
   - Replaced 3 duplicate implementations in `lib/db/customers.ts`, `lib/db/customers-server.ts`, and `lib/db/repositories/customers.ts` with re-exports from `@/lib/customerSanitizer`.
3. **Gated Seed/Demo Fallbacks Behind `allowDevMockFallback()` / Non-Production**:
   - `app/api/orders/route.ts`: Gated `seedOrders` fallback when `!isDbConfigured()` behind `process.env.NODE_ENV !== 'production' && allowDevMockFallback()`; otherwise returns `503 Database is not configured`.
   - `app/api/admin/homepage-videos/route.ts`: Error catch no longer returns `seedHomepageVideos` in production.
   - `components/home/ShopByBrands.tsx`: Client catch no longer falls back to `seedBrands` in production.
4. **Removed Noisy `console.log`**:
   - Removed runtime `console.log` from `lib/security/password.ts` (kept `console.warn` and `console.error`).
5. **Consolidated Verification Runner**:
   - Created `scripts/verify-all.mjs` and added `"verify:all": "node scripts/verify-all.mjs"` to `package.json` without deleting any individual `scripts/verify-step*.mjs` file.

---

## 2. Before / After Metrics

| Metric | Before (Phase 1) | After (Phase 2) | Delta |
| --- | --- | --- | --- |
| Archived dead/one-off files | 0 | 8 moved to `_security_backups/step30_cleanup/` | -8 active files |
| Duplicate `sanitizeCustomer` definitions | 3 | 1 (`lib/customerSanitizer.ts`) | -2 duplicates |
| Ungated prod `seed*` fallbacks fixed | 3 | 0 | -3 |
| `npx tsc --noEmit` | 0 errors | 0 errors | PASS |
| `npm run verify:all` | N/A | **8/8 active checks passed** | PASS |
| `npm run build` | PASS | PASS | PASS |

### Client JS Bundle Sizes (Uncompressed)

| Route / Total | Before (Phase 1) | After (Phase 2) |
| --- | --- | --- |
| Total `.next/static/chunks` (248 files) | 3,814.2 KB | 3,814.0 KB |
| `/` | 622.8 KB (23 chunks) | 622.8 KB (23 chunks) |
| `/shop` | 654.3 KB (25 chunks) | 654.2 KB (25 chunks) |
| `/product/[slug]` | 632.5 KB (25 chunks) | 632.4 KB (25 chunks) |
| `/admin` | 706.9 KB (29 chunks) | 706.9 KB (29 chunks) |
| `/admin/dashboard` | 707.2 KB (30 chunks) | 707.2 KB (30 chunks) |
| `/admin/products` | 741.2 KB (31 chunks) | 741.2 KB (31 chunks) |

