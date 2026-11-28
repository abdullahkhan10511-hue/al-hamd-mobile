# Phase 3 — Full Audit Report (`al-hamd-app`, branch `release-1`)

## 1. Summary

Audited all 9 areas across the codebase (`87` API routes, repositories, storefront components, contexts, configuration, and tests). Fixed **2 Critical/High money & authorization bugs**, **16 High CSRF gaps**, and **20 ESLint errors** (including conditional React hook and ref-during-render bugs).

---

## 2. Findings by Area

### A. Security
| Severity | Location | Finding | Fix / Status |
| --- | --- | --- | --- |
| **High** | 16 admin routes (`app/api/admin/{announcements,bill-settings,homepage-settings,homepage-videos,homepage-videos/upload,locations,login-page/media,login-page/settings,login-page/upload,navigation,pages,pages/[id],password-resets/[id]/revoke,promotions,promotions/[id],settings/upload}/route.ts`) | Mutating handlers (`POST`, `PUT`, `PATCH`, `DELETE`) used `getAdminSessionAsync` directly instead of `requireAdmin` and lacked `assertSameOrigin` CSRF origin validation (20 handlers total). | **FIXED**: Added `assertSameOrigin` + `createCsrfForbiddenResponse()` to all 20 mutating handlers. |
| **Low** | `context/CustomerAuthContext.tsx:118-120` | Writes `alhamd_current_admin` to `localStorage` when an admin/staff signs in via the customer login modal. | **DOCUMENTED (Non-blocking)**: `AdminAuthContext` never trusts `localStorage` for auth and always verifies `/api/admin/session` cookie server-side. |
| **Pass** | `lib/db/requireAdmin.ts:43-55` | Enforces `verifyCsrfOrigin` automatically on all mutating methods when routes use `requireAdmin`. | Verified |
| **Pass** | `app/api/admin/login/2fa/route.ts` | Validates signed pending 2FA token before completing TOTP verification. | Verified |

### B. Money & Pricing Integrity
| Severity | Location | Finding | Fix / Status |
| --- | --- | --- | --- |
| **Critical** | `app/api/orders/route.ts:302-309` | Public `POST /api/orders` honored `body.orderSource === 'POS' && body.posDiscountValue` without verifying an admin/POS session, allowing an unauthenticated buyer to inject arbitrary `posDiscountValue` (e.g., 99% off). | **FIXED**: Removed `posDiscountValue` branch from public `POST /api/orders`, forced `body.orderSource = 'ONLINE'`, and clamped `computedDiscount` to `[0, computedSubtotal]`. |
| **High** | `app/api/orders/route.ts:202` | `authoritativeUnitPrice` was initialized to `Number(item.price) || 0`, so an unknown `productId`/`dealId` or failed DB lookup fell back to the client-submitted price instead of rejecting. | **FIXED**: Initialized `authoritativeUnitPrice = 0` so missing/invalid products or deals are rejected with `400`. |
| **Pass** | `app/api/admin/pos/route.ts:38-46` | Manual POS discounts require `pos.apply_discount` permission; POS checkout uses `requireAdmin`. | Verified |

### C. Data Integrity
| Severity | Location | Finding | Fix / Status |
| --- | --- | --- | --- |
| **Pass** | `lib/catalog/matching.ts` | Canonical `slugifyCatalogValue`, `matchesBrand`, `matchesCategory` handle apostrophes (`BLUK'S`, `IT'S ME`), slug mismatches (`MIX ITEM` -> `mix-products`), and virtual brand/category fallbacks consistently. | Verified |
| **Pass** | `app/api/**` & `lib/db/repositories/**` | SQL queries use parameterized `?` placeholders; no raw user input string interpolation in SQL values. | Verified |

### D. Data Persistence (`DATA_DIR` / `PERSISTENT_UPLOADS_DIR`)
| Severity | Location | Finding | Fix / Status |
| --- | --- | --- | --- |
| **Pass** | `lib/storage/dataDir.ts` & `lib/mediaStorage.ts` | All runtime JSON state resolves via `getDataFilePath` (`DATA_DIR`) and all uploads resolve via `PERSISTENT_UPLOADS_DIR` with fallback sync from `public/uploads`; no upload route writes directly to `public/uploads` bypassing `mediaStorage.ts`. | Verified |

### E. Caching
| Severity | Location | Finding | Fix / Status |
| --- | --- | --- | --- |
| **Medium** | Admin API routes | Some admin endpoints omit explicit `Cache-Control: no-store` headers (relying on session cookies/dynamic rendering). | **LOW RISK / MONITOR**: Core state-mutating & list routes (`/api/admin/products`, `/api/admin/ui-settings`, `/api/admin/homepage-videos`, `/api/admin/session`) already set `force-dynamic` / `no-store`. |

### F. Performance
| Severity | Location | Finding | Fix / Status |
| --- | --- | --- | --- |
| **Pass** | `lib/db/repositories/products.ts` & `app/admin/products/page.tsx` | Server-side SQL pagination (`25/50/100`), `COUNT(*)` totals, batch `WHERE product_id IN (...)` loading for media/models/colors (no N+1). | Verified |

### G. SEO & AI Visibility
| Severity | Location | Finding | Fix / Status |
| --- | --- | --- | --- |
| **Pass** | `app/layout.tsx`, `app/robots.txt/route.ts`, `app/llms.txt/route.ts`, `app/sitemap.ts` | Server-rendered retail prices, `Organization`/`LocalBusiness`/`OnlineStore` JSON-LD with real social links, `/llms.txt` (`text/plain`), `robots.txt` with `Content-Signal`, dynamic `sitemap.ts`. | Verified |

### H. Accessibility, UX & React/ESLint Correctness
| Severity | Location | Finding | Fix / Status |
| --- | --- | --- | --- |
| **High** | `components/products/ProductDetailClient.tsx:443` | `useMemo` was called conditionally after `if (!product) return null;` (`react-hooks/rules-of-hooks` ESLint error). | **FIXED**: Replaced conditional `useMemo` with direct pure string call. |
| **Medium** | `components/home/AllProductsSection.tsx:198-199,286` | `bufferRef.current` and `exhaustedRef.current` were read during render (`react-hooks/refs` ESLint error). | **FIXED**: Tracked `hasMoreItems` in React state updated alongside ref updates. |
| **Medium** | `context/WishlistContext.tsx:26` | Synchronous `setState` inside `useEffect` (`react-hooks/set-state-in-effect`). | **FIXED**: Deferred hydration read via `queueMicrotask` with cleanup guard. |
| **Low** | `app/uploads/[...path]/route.ts`, `components/home/ShopByBrands.tsx`, `lib/db/deals.ts`, `lib/db/homepage.ts`, `lib/db/sessionToken.ts`, `tests/e2e/storefront.spec.ts` | 6 `prefer-const` ESLint errors and 1 `@typescript-eslint/ban-ts-comment` (`// @ts-nocheck`). | **FIXED**: `npm run lint` now exits `0` (**0 errors**, down from 20). |

### I. Error Handling
| Severity | Location | Finding | Fix / Status |
| --- | --- | --- | --- |
| **Pass** | `app/api/**` | Zero `.stack` exposures in API JSON responses across all 87 routes. | Verified |

---

## 3. Post-Fix Verification (Phase 3)
- `npx tsc --noEmit`: **PASS (0 errors)**
- `npm run lint`: **PASS (0 errors, 1,390 warnings)**
- `npm audit`: **PASS (0 vulnerabilities)**

