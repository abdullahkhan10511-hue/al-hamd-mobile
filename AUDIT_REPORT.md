# Security & Engineering Audit Report — `al-hamd-app`

**Scope**: Read-only codebase, dependency, and configuration audit on branch `release-1` (no application code modified for audit findings).  
**Date**: 2026-12-03

---

## Executive Summary

| Severity | Count |
| --- | --- |
| Critical | 0 (in production runtime) / 1 (`devDependencies` via `cross-spawn`) |
| High | 4 |
| Medium | 6 |
| Low | 4 |

---

## 1. Authentication & Authorization (Auth)

### Findings
- **[Low] Two `/api/admin/*` routes do not call `requireAdmin` (expected by design)**
  - **Location**: `app/api/admin/login/2fa/route.ts`, `app/api/admin/logout/route.ts`
  - **Evidence**: An auth grep across `app/api/admin/**` shows every admin endpoint except `login/2fa/route.ts` and `logout/route.ts` enforces `requireAdmin` / `getAdminSessionAsync`. Both routes are auth-lifecycle endpoints (2FA verification during login and session logout) and both enforce `assertSameOrigin(request)`.
  - **Suggested Fix**: No code bug; document these two routes as intentional exemptions in any automated auth-coverage check.

- **[Pass] Strict IDOR protection on order lookup**
  - **Location**: `app/api/orders/[id]/route.ts:69-78`
  - **Evidence**: Authenticated customer requests verify `custId === orderCustId`, and admin requests verify `getAdminSessionAsync` + `hasAdminPermission`.

---

## 2. SQL Injection & Query Safety (SQL)

### Findings
- **[Low] Direct integer interpolation in `LIMIT` / `OFFSET` in storefront product query**
  - **Location**: `lib/db/repositories/products.ts:1145-1146`
  - **Evidence**:
    ```ts
    `SELECT products.* FROM products ${salesJoin} ${whereClause} ORDER BY ${orderBy} LIMIT ${limit} OFFSET ${offset}`
    ```
    While `orderBy` is selected from an explicit allowlist (`lib/db/repositories/products.ts:1097-1139`) and `limit`/`offset` are numeric values, `LIMIT ? OFFSET ?` is used in `products.ts:663` and `inquiries.ts:314` via prepared parameters.
  - **Suggested Fix**: Clamp/coerce `limit` and `offset` with `Math.max(0, Math.trunc(Number(...)))` and pass them as `?` parameters (`LIMIT ? OFFSET ?`) consistently across `products.ts:1145-1146`.

- **[Pass] Parameterized queries & `ORDER BY` allowlists**
  - **Location**: `lib/db/repositories/products.ts:624-649`, `lib/db/repositories/products.ts:1097-1139`
  - **Evidence**: Dynamic `ORDER BY` clauses map strictly through `switch` statements to hardcoded column/direction strings.

---

## 3. File Uploads & Media Serving (Uploads)

### Findings
- **[Medium] Inline SVG serving with `style-src 'unsafe-inline'` in upload route**
  - **Location**: `app/uploads/[...path]/route.ts:67-71`, `lib/mediaStorage.ts:705,737`
  - **Evidence**: New `.svg` uploads are blocked in `lib/mediaStorage.ts:705,737`, and `next.config.ts:76-77` sets `dangerouslyAllowSVG: false` and `contentDispositionType: 'attachment'`. However, pre-existing `.svg` files served via `/uploads/[...path]` are returned with `Content-Type: image/svg+xml`, `Content-Disposition: inline`, and `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox`.
  - **Suggested Fix**: Serve `.svg` assets with `Content-Disposition: attachment` (or strip inline `style-src 'unsafe-inline'` from the SVG sandbox CSP) if inline SVG rendering is not strictly required.

- **[Pass] UUID filenames and binary magic-byte validation**
  - **Location**: `lib/mediaStorage.ts:983`, `app/uploads/[...path]/route.ts:77-90`
  - **Evidence**: Uploaded files are persisted with `${crypto.randomUUID()}${format.ext}` (`lib/mediaStorage.ts:983`), and image responses inspect the first 12 header bytes for `.ico`, `.png`, `.jpg`/`.jpeg`, and `.webp` magic numbers (`app/uploads/[...path]/route.ts:77-90`).

---

## 4. Secrets & Key Management (Secrets)

### Findings
- **[High] Hardcoded fallback encryption key for TOTP secrets**
  - **Location**: `lib/security/totp.ts:97`, `lib/security/totp.ts:117`
  - **Evidence**:
    ```ts
    const rawKey = keyHexOrString || process.env.TOTP_ENC_KEY || process.env.ADMIN_SESSION_SECRET || 'default-fallback-totp-key-32-chars-long!';
    ```
    If `TOTP_ENC_KEY` and `ADMIN_SESSION_SECRET` are unset, TOTP secrets are encrypted/decrypted with a publicly known static string instead of failing closed.
  - **Suggested Fix**: Remove the hardcoded fallback string and throw an error in production when `TOTP_ENC_KEY` (or `ADMIN_SESSION_SECRET`) is missing, matching `lib/db/sessionToken.ts:236-244`.

- **[Pass] Session secret fails closed in production & no `.env` files tracked**
  - **Location**: `lib/db/sessionToken.ts:236-244`
  - **Evidence**: `lib/db/sessionToken.ts:236-244` throws if `SESSION_SECRET` is missing or `< 32` chars in production. Git tracks only `.env.example` (no `.env*` secrets committed).

---

## 5. Cross-Site Scripting & CSP (XSS)

### Findings
- **[High] Unsanitized `dangerouslySetInnerHTML` for CMS rich-text blocks**
  - **Location**: `components/ui/PageRenderer.tsx:116`
  - **Evidence**:
    ```tsx
    dangerouslySetInnerHTML={{ __html: block.richTextHtml || '' }}
    ```
    Raw HTML from `block.richTextHtml` is injected directly into the DOM without a sanitizer (e.g. DOMPurify / `sanitize-html`). If an admin account is compromised or a malicious page payload is imported, stored XSS executes in storefront visitors' browsers.
  - **Suggested Fix**: Sanitize `block.richTextHtml` with an allowlist HTML sanitizer on save and/or render before passing to `dangerouslySetInnerHTML`.

- **[High] Permissive CSP (`'unsafe-inline'` and `'unsafe-eval'`)**
  - **Location**: `next.config.ts:90`
  - **Evidence**:
    ```ts
    "script-src 'self' 'unsafe-inline' 'unsafe-eval' https:",
    ```
    Allowing both `'unsafe-inline'` and `'unsafe-eval'` weakens XSS mitigation. (Note: removing `'unsafe-eval'` during testing caused client runtime `[CSP VIOLATION] Blocked URI: "eval"` errors, so it was retained to preserve functionality.)
  - **Suggested Fix**: Migrate to nonce-based CSP in Next.js middleware for inline scripts and audit third-party/runtime dependencies that invoke `eval` / `new Function` so `'unsafe-eval'` can be removed.

- **[Medium] Unescaped `<` in JSON-LD `dangerouslySetInnerHTML`**
  - **Location**: `app/layout.tsx:329`, `app/product/[slug]/page.tsx:151`
  - **Evidence**: `dangerouslySetInnerHTML={{ __html: JSON.stringify(...) }}` does not escape `<` as `\u003c`. Any database string containing `</script>` inside structured data could break out of the `<script type="application/ld+json">` tag.
  - **Suggested Fix**: Replace `<` with `\u003c` after serialization: `JSON.stringify(data).replace(/</g, '\\u003c')`.

---

## 6. Cross-Site Request Forgery (CSRF)

### Findings
- **[Pass] Consistent same-origin enforcement on state-changing routes**
  - **Location**: `lib/security/csrf.ts:25-115`, `lib/db/requireAdmin.ts:45-47`, `app/api/orders/route.ts:61-63`, `app/api/auth/customer/login/route.ts:101-103`
  - **Evidence**: `assertSameOrigin` validates `Origin` against allowed hosts and falls back to `Sec-Fetch-Site`, rejecting authenticated mutating requests that lack both headers. `requireAdmin` enforces `verifyCsrfOrigin` by default on mutating HTTP methods.

---

## 7. Dependencies, `npm audit`, & Next.js Version

### Findings
- **[Medium] 1 Critical advisory in `devDependencies` (`cross-spawn`)**
  - **Location**: `package-lock.json` (`node_modules/cross-spawn` `7.0.0 - 7.0.6`)
  - **Evidence**:
    - `npm audit --omit=dev`: `found 0 vulnerabilities` (production dependencies are clean).
    - Full `npm audit --json`: `1 critical` in `cross-spawn` (`GHSA-ghv9-86vm-4v8m`, CWE-78: Command injection on Windows when spawning batch files, range `>=7.0.0 <7.1.0`, `fixAvailable: true`).
  - **Suggested Fix**: Run `npm audit fix` (after testing) to update `cross-spawn` to `>=7.1.0` in dev tooling.

- **[Medium] Outdated framework & database driver packages**
  - **Location**: `package.json`
  - **Evidence** (`npm outdated`):
    - `next`: `16.4.6` → `16.5.0`
    - `eslint-config-next`: `16.4.6` → `16.5.0`
    - `react` / `react-dom`: `19.2.8` / `19.2.8` → `19.3.1`
    - `mysql2`: `3.24.6` → `3.26.1`
    - `nodemailer`: `10.2.1` → `10.6.3`
    - Dev/build: `@playwright/test` (`1.65.1` → `1.65.2`), `eslint` (`9.39.5` → `10.16.0`), `typescript` (`5.9.3` → `7.0.2`), `tailwindcss` / `@tailwindcss/postcss` (`4.3.3` → `4.3.5`), `framer-motion` (`13.5.1` → `14.14.0`), `lucide-react` (`1.61.0` → `1.87.0`).
  - **Suggested Fix**: Schedule minor/patch upgrades for `next` (`16.5.0`), `mysql2` (`3.26.1`), and `nodemailer` (`10.6.3`) with full regression testing.

---

## 8. Error Handling & Information Disclosure

### Findings
- **[Medium] Raw `err.message` / `error.message` returned in HTTP 500 JSON responses**
  - **Location**:
    - `app/api/admin/staff/2fa/route.ts:50,137`
    - `app/api/admin/staff/logout-all/route.ts:59`
    - `app/api/admin/password-resets/route.ts:19`
    - `app/api/admin/password-resets/[id]/revoke/route.ts:27`
    - `app/api/auth/reset-password/route.ts:47,101`
    - `app/api/reviews/route.ts:63,134`
    - `app/api/reviews/[id]/route.ts:60`
  - **Evidence**: Catch blocks return `err.message` or `error.message` directly in JSON responses, which can expose internal database error strings or stack context to clients.
  - **Suggested Fix**: Log full error details server-side and return a generic client-safe error message (e.g. `'Internal server error'`) on 500 responses.

---

## 9. Performance & Scalability

### Findings
- **[Low] Synchronous `fs.readFileSync` on fallback JSONL file inside async admin API handler**
  - **Location**: `app/api/admin/inquiries/route.ts:15`
  - **Evidence**: `readFallbackInquiriesJsonl()` uses `fs.existsSync` and `fs.readFileSync` on every `GET /api/admin/inquiries` request, blocking the Node.js event loop if the fallback file grows large.
  - **Suggested Fix**: Switch to `fs.promises.readFile` and stream or tail recent lines if the file exceeds a size threshold.

- **[Low] Multi-query hydration per product page load**
  - **Location**: `lib/db/repositories/products.ts:367-383`, `lib/db/repositories/products.ts:677-685`, `lib/db/repositories/products.ts:1160-1179`
  - **Evidence**: Product listings execute batched secondary queries (`product_models`, `product_colors`, `product_media`, `product_bulk_pricing`, `product_reviews`) using `IN (...)` placeholders. While batched (not N+1), uncached high-traffic listing endpoints could benefit from short TTL caching or selective field loading (e.g., skipping reviews on list views).

---

## 10. Data Integrity

### Findings
- **[Pass] Transactional locking & idempotent schema migrations**
  - **Location**: `lib/db/repositories/orders.ts:662,894,1052`, `lib/db/repositories/products.ts:1988,2008`, `lib/db/repositories/shopBills.ts:227-481`, `scripts/migrations/*.sql`
  - **Evidence**: Stock adjustments, promotion `used_count` updates, and invoice/order updates use `FOR UPDATE` row locks inside transactions. Schema migrations are isolated in `scripts/migrations/` (`add_customer_inquiries.sql`, `add_order_sequences.sql`, `add_order_backorder_support.sql`, etc.).

---

## 11. Backups & Disaster Recovery

### Findings
- **[Medium] No automated database or uploads backup script tracked in `scripts/`**
  - **Location**: `scripts/` (`git ls-files "scripts/"`)
  - **Evidence**: The repository contains migration, smoke-test, lighthouse, and bundle-scan scripts, as well as `scripts/restore-clean-pos.mjs`, but no tracked automated backup script for MySQL dumps or `uploads/` / `persistent_uploads/` / `data/` snapshots.
  - **Suggested Fix**: Add a documented, non-destructive backup runbook or read-only `mysqldump` + `tar`/`rsync` backup script (run via cron/host scheduler) that stores encrypted offsite backups and tests periodic restores.

