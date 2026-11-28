# Phase 1 — Codebase Inventory (`al-hamd-app`, branch `release-1`)

Generated without modifying application code.

## 1. Static Check Baseline

| Check | Result | Notes |
| --- | --- | --- |
| `npx tsc --noEmit` | **PASS (0 errors)** | Clean TypeScript compilation across project |
| `npm run lint` | **FAIL (20 errors, 1,394 warnings)** | 6 auto-fixable `prefer-const`, React Hooks / Compiler errors in `AllProductsSection.tsx`, `ProductDetailClient.tsx`, `WishlistContext.tsx`, `@typescript-eslint/ban-ts-comment` in `tests/e2e/storefront.spec.ts` |
| `npm audit` | **PASS (0 vulnerabilities)** | `0` info/low/moderate/high/critical |
| `npx knip` | **21 unused files, 212 unused exports, 18 unused types, 0 unused deps** | `dependencies` and `devDependencies` have 0 unused packages |
| `npm run build` | **PASS** | 248 client JS chunks, 3,814.2 KB total uncompressed |

### ESLint Errors Breakdown (20 errors)
- `app/uploads/[...path]/route.ts:62` — `prefer-const` (`extraHeaders`)
- `components/home/AllProductsSection.tsx:198-199,286` — `react-hooks/refs` (cannot access refs during render)
- `components/home/ShopByBrands.tsx:141` — `prefer-const` (`loaded`)
- `components/products/ProductDetailClient.tsx:443` — `react-hooks/rules-of-hooks` (`useMemo` called conditionally after early return)
- `context/WishlistContext.tsx:26` — `react-hooks/set-state-in-effect`
- `lib/db/deals.ts:16` — `prefer-const` (`data`)
- `lib/db/homepage.ts:233,320` — `prefer-const` (`fallbackHero`, `fallbackFlash`)
- `lib/db/sessionToken.ts:141` — `prefer-const` (`key`)
- `tests/e2e/storefront.spec.ts:1` — `@typescript-eslint/ban-ts-comment` (`// @ts-nocheck`)

---

## 2. Unused Files (`knip` — 21 files)

| File | Classification | Reason |
| --- | --- | --- |
| `scripts/add-route-permissions.mjs` | **SAFE TO REMOVE** | One-off historical codemod script |
| `scripts/add-server-only.mjs` | **SAFE TO REMOVE** | One-off historical codemod script |
| `scripts/apply-fixes.js` | **SAFE TO REMOVE** | One-off historical patch script (reads legacy `alhamd_admin_token`) |
| `scripts/clean-remaining-firebase.mjs` | **SAFE TO REMOVE** | One-off Firebase removal script (Firebase already removed) |
| `scripts/remove-firebase.mjs` | **SAFE TO REMOVE** | One-off Firebase removal script |
| `scripts/step6b-patch.mjs` | **SAFE TO REMOVE** | One-off Step 6b patch script |
| `scripts/backup-step1.js` | **SAFE TO REMOVE** | One-off Step 1 backup script |
| `scripts/restore-clean-pos.mjs` | **UNSURE** | One-off POS restore helper; check before archiving |
| `scripts/audit-full-site.ts` | **KEEP** | Reusable audit script |
| `scripts/audit-lighthouse.js` | **KEEP** | Performance audit script |
| `scripts/audit-unsplash.js` | **KEEP** | External image URL audit script |
| `scripts/generate-placeholders.js` | **KEEP** | Asset placeholder generator |
| `scripts/k6-test.js` | **KEEP** | Load test script |
| `scripts/run-staged-load-test.js` | **KEEP** | Load test runner |
| `scripts/list-prods.js` | **UNSURE** | Ad-hoc product listing script |
| `scripts/list-tracked-sensitive.mjs` | **KEEP** | Security check for tracked sensitive files |
| `scripts/replace-unsplash.js` | **UNSURE** | One-off Unsplash replacement script |
| `scripts/reset-admin-password.js` | **KEEP** | Admin recovery CLI utility |
| `scripts/scan-client-bundle.mjs` | **KEEP** | Client bundle security scanner (used by `verify-step1`) |
| `scripts/test_super_wholesale.ts` | **KEEP** | Feature test script |
| `tests/e2e/storefront.spec.ts` | **KEEP** | Playwright E2E test suite (expanded in Phase 4) |

> Note: Additional one-off `scripts/patch-*.mjs` / `scripts/fix-*.mjs` files exist in `scripts/` (104 total files in `scripts/`). They are untracked by `knip` only if excluded or matched by package scripts; one-off `patch-*` and `fix-*` scripts should be reviewed in Phase 2, while `scripts/verify-step*.mjs` will be consolidated into `npm run verify:all` without deleting individual checks.

---

## 3. Unused Dependencies (`knip`)

- **Unused `dependencies`**: `0`
- **Unused `devDependencies`**: `0`
- **Unlisted dependencies**: `0`

---

## 4. Unused Exports & Types (`knip` — 212 exports, 18 types)

### Classification Summary
- **KEEP (Test hooks / Internal API / Barrel helpers)**:
  - `lib/db/repositories/siteUiSettings.ts`: `_resetSiteUiTableCheckForTest`
  - `lib/db/repositories/homepageVideos.ts`: `_resetHeroMobileColumnsCacheForTest`
  - `lib/mediaStorage.ts`: `_resetUploadsWarnedForTest`, `syncFallbackMediaToPersistent`, `isPrivateOrReservedIp`, `validateHostSSRF`, `detectMediaFormat`, `isSvgOrHtmlContent`, `DANGEROUS_UPLOAD_EXTENSIONS`
  - `lib/storage/dataDir.ts`: `_resetDataDirWarnedForTest`
  - `lib/db/mysql.ts`: `getPool`, `setPool`, `closePool` (used by tests/scripts)
  - `lib/catalog/matching.ts`: `getBrandCanonicalSlug`, `getCategoryCanonicalSlug`, `buildCatalogMismatchReport` (canonical matching helpers)
  - `lib/security/password.ts`, `lib/security/totp.ts`, `lib/security/knownWeakHashes.ts`: security primitives & tests
- **SAFE TO REMOVE / UNEXPORT (in Phase 2)**:
  - Unused legacy exports in `lib/db/admins.ts` (`getAdmins`, `getAdminByEmail`, `deleteAdminUser`, `isSuperAdmin`, `isAdminOrSuper`, `isManager`, `createAdminUser`, `updateAdminUser`) — `canAccessAdminRoute` is the only symbol imported by `app/api/auth/customer/login/route.ts` and can be imported directly from `@/lib/permissions`.
  - Unused exports in `lib/db/blog.ts` (`getBlogPostBySlug`, `getBlogPostById`, `saveBlogPost`, `deleteBlogPost`), `lib/db/notifications.ts` (`markAllNotificationsAsRead`), `lib/db/orders.ts` (`getOrderByInvoice`), `lib/db/locations.ts` (`getShopLocationById`), `lib/db/reviews.ts` (`getAllReviews`), `lib/db/activity.ts` (`generateActivityLogId`, `sanitizeAndMigrateActivityLogs`, `syncActivityLogsFromApi`), `lib/db/deals.ts` (`DEALS_STORAGE_KEY`, `getDeletedDealIds`, `getPublicDeals`), `lib/db/brands.ts` (`getBrandById`, `getBrandBySlug`), `lib/db/categories.ts` (`getDeletedCategorySlugs`, `normalizeCategoryName`, `getCategoryById`, `getCategoryBySlug`), `lib/db/products.ts` (9 unused client/legacy exports), `lib/db/customers.ts` (10 unused client/legacy exports), `lib/db/staff.ts` (13 unused exports), `lib/db/loginPage.ts` (9 unused exports), `lib/db/adminLoginAppearance.ts` (8 unused exports), `lib/db/paymentMethods.ts` (6 unused exports), `lib/db/promotions.ts` (4 unused exports), `lib/db/homepage.ts` (`getDeals`, `saveDeal`, `deleteDeal`, `toggleDealStatus`).
  - Unused exported types (18 total across `types/admin.ts`, `types/index.ts`, `components/layout/PageHeader.tsx`, `lib/db/pos.ts`, `lib/db/repositories/pos.ts`, `lib/db/migration.ts`, `lib/db/promotions.ts`, `lib/db/repositories/customers.ts`, `lib/db/repositories/passwordReset.ts`, `lib/mediaStorage.ts`, `lib/catalog/matching.ts`, `lib/db/customerSession.ts`). Keep types that document public interfaces if used internally; unexport purely dead ones.
- **UNSURE**:
  - `lib/db/repositories/*` cache invalidation or helper exports (`invalidateDealCache`, `isDealsTableAvailable`, `invalidateProductCache`, `invalidateCategoryCache`, `invalidateBrandCache`, `ensureStoreSettingsColumns`, `ensureBrandOrderSchema`, `generateNextInquiryReference`, `generateNextOrderIdInDb`, `generateNextInvoiceNumberInDb`, `generateNextShopBillNumber`, `getPromoUsagesFromDb`) — keep if part of repository contract or verify callers before unexporting.

---

## 5. Duplicate Components & Utilities

| Item | Locations | Classification | Action |
| --- | --- | --- | --- |
| `sanitizeCustomer` | `lib/db/customers.ts:11`, `lib/db/customers-server.ts:28`, `lib/db/repositories/customers.ts:33` | **SAFE TO MERGE** | Consolidate into one shared sanitizer (e.g., `lib/db/repositories/customers.ts` or `lib/customerSanitizer.ts`) |
| `INITIAL_SYSTEM_ROLES` | `lib/client/staffApi.ts:11`, `lib/db/staff.ts:23` | **SAFE TO MERGE** | Share single constant definition |
| `PosCartItem` | `lib/db/pos.ts:12`, `lib/db/repositories/pos.ts:9` | **SAFE TO MERGE** | Share single type definition |
| Legacy `lib/db/admins.ts` | `lib/db/admins.ts` -> re-exports `lib/db/staff.ts` & `lib/permissions.ts` | **SAFE TO REMOVE** | Switch `app/api/auth/customer/login/route.ts` to `@/lib/permissions` and archive `lib/db/admins.ts` |
| `slugifyCatalogValue` & `formatPrice` | `lib/catalog/matching.ts:9`, `lib/utils.ts:1` | **KEEP** | Already single canonical definitions |

---

## 6. API Routes Audit (87 total in `app/api/`)

4 routes had zero string references inside `app/`, `components/`, `lib/`, `context/`:
- `/api/csp-report` (`app/api/csp-report/route.ts`) — **KEEP**: Browser CSP `report-uri` target configured in security headers.
- `/api/admin/migrate-data` (`app/api/admin/migrate-data/route.ts`) — **KEEP**: Owner-only DB migration status/runner, locked in production unless `ALLOW_DATA_MIGRATION=true`.
- `/api/admin/orders/[id]` (`app/api/admin/orders/[id]/route.ts`) — **KEEP**: Protected admin order GET/PATCH endpoint with `requireAdmin` & validation.
- `/api/admin/promotions/usages` (`app/api/admin/promotions/usages/route.ts`) — **UNSURE**: Admin promo usages GET endpoint; verify if used or can be wired/kept.

---

## 7. Leftover Demo / Seed / Mock Code Reachable in Production

| Location | Issue | Classification |
| --- | --- | --- |
| `app/api/orders/route.ts:28-30` | Returns `seedOrders` when `!isDbConfigured()` without `allowDevMockFallback()` check | **SAFE TO GATE** |
| `app/api/admin/homepage-videos/route.ts:86` | Error catch returns `items: seedHomepageVideos, videos: seedHomepageVideos` in production | **SAFE TO GATE** |
| `components/home/ShopByBrands.tsx:150` | Client catch falls back to `seedBrands` | **SAFE TO GATE** |
| `lib/db/announcements.ts:54` & `lib/db/announcementsStorage.ts:36` | Falls back to `seedAnnouncements` without `allowDevMockFallback()` | **UNSURE** (defaults for empty store vs seed) |
| `lib/db/admins.ts:24` | Hardcoded `'admin123'` fallback password in legacy wrapper | **SAFE TO REMOVE** |
| `components/ui/PolicyPageLayout.tsx:17` | Uses `seedPages` fallback | **KEEP** (static legal/policy page defaults if DB row absent) |
| `app/api/settings/route.ts` & `app/api/admin/settings/route.ts` | Uses `seedStoreSettings` as default schema object | **KEEP** (default store settings shape) |
| `components/login/CustomerLoginView.tsx:91-98` | `demoIdentifier`, `demoPassword`, etc. only active when `isPreview` prop is true (Admin Login Page customizer preview) | **KEEP** |

---

## 8. `console.log` Noise (`app/`, `components/`, `lib/`)

10 occurrences total (`console.error` / `console.warn` excluded):
- `lib/email.ts:217-224` (8 lines) — **KEEP**: Explicitly gated to local development mode when SMTP is unconfigured.
- `lib/security/password.ts:366` — **SAFE TO REMOVE**: `console.log('[SECURITY] Successfully auto-upgraded password hash to scrypt for account')` (noisy runtime log on login).
- `lib/storage/dataDir.ts:57` — **KEEP** (or gate to non-prod): One-time `DATA_DIR` seed notice on boot.

---

## 9. `TODO` / `FIXME` / `HACK` / `XXX`

- **0** actual `TODO`/`FIXME`/`HACK`/`XXX` comments in `app/`, `components/`, `lib/`. (6 matches for `03XX` Pakistani phone placeholder).

---

## 10. Client Bundle Sizes (`npm run build`)

- Total client JS chunks: **248 files**, **3,814.2 KB** uncompressed.
- **Key Routes (uncompressed client JS referenced by route)**:
  - `/` : **622.8 KB** (23 chunks)
  - `/shop` : **654.3 KB** (25 chunks)
  - `/product/[slug]` : **632.5 KB** (25 chunks)
  - `/admin` : **706.9 KB** (29 chunks)
  - `/admin/dashboard` : **707.2 KB** (30 chunks)
  - `/admin/products` : **741.2 KB** (31 chunks)
- **Largest Route**: `/admin/settings/login-appearance` (**840.1 KB**, 34 chunks).
- **Largest Individual Chunks**:
  1. `3794-2b9927d1ac7b6f51.js` (236.7 KB)
  2. `4bd1b696-8cd12253b448cc13.js` (199.0 KB)
  3. `framework-666c53740fc261c8.js` (185.2 KB)
  4. `main-cdaf5c559faeb308.js` (138.7 KB)
  5. `5786-28d27db78e7e8bc4.js` (119.2 KB)

---

## 11. `localStorage` & `sessionStorage` Inventory (98 lines total)

| File | Keys / Usage | Classification |
| --- | --- | --- |
| `app/admin/pos/page.tsx:230,289-291` | `alhamd_pos_counter_cart` (`localStorage`) — POS draft cart | **KEEP** |
| `app/checkout/page.tsx:123,572` | `al_hamd_buy_now` (`sessionStorage`) — Buy Now checkout item | **KEEP** |
| `context/CartContext.tsx` | `al_hamd_cart`, `al_hamd_promo` (`localStorage`), `al_hamd_buy_now` (`sessionStorage`) | **KEEP** |
| `context/SearchContext.tsx:32,50` | `al_hamd_recent_searches` (`localStorage`) | **KEEP** |
| `context/WishlistContext.tsx:24,37` | `al_hamd_wishlist` (`localStorage`) | **KEEP** |
| `lib/scrollRestoration.ts` | `RETURN_FLAG_KEY`, `LAST_LISTING_URL_KEY`, listing scroll state (`sessionStorage`) | **KEEP** |
| `context/AdminAuthContext.tsx` | Writes `ADMIN_STORAGE_KEY` (`localStorage` cache) & clears legacy keys; never trusts it for auth | **KEEP** (audit in Phase 3 to ensure no stale UI flash) |
| `context/CustomerAuthContext.tsx:119` | `localStorage.setItem('alhamd_current_admin', ...)` | **UNSURE** (why customer auth writes `alhamd_current_admin` — audit in Phase 3) |
| `lib/client/staffApi.ts:139-221` | `ROLES_STORAGE_KEY` (`localStorage`) | **UNSURE** (legacy client storage fallback) |
| `lib/db/products.ts:660-676` | Cleans stale items from `al_hamd_cart` and `al_hamd_wishlist` | **KEEP** |
| `lib/db/staff.ts:318-790` | `admin_users`, `alhamd_active_admin` (`localStorage`) | **SAFE TO REMOVE** (legacy client-side staff storage) |
| `lib/db/storage.ts:55-85` | Generic `STORAGE_PREFIX` `localStorage` wrapper | **KEEP** (used by legacy/dev fallbacks) |
| `scripts/apply-fixes.js:12-13` | `alhamd_admin_token` / `alhamd_admin_session` | **SAFE TO REMOVE** (file is unused) |

