# Review Pack – release-1 vs origin/main

Generated 2026-12-04 on branch `release-1` (not pushed). The owner runs all SQL manually in phpMyAdmin **after a backup**.

## 1. Commits (`git log --oneline origin/main..HEAD`)

```
35f2245 Admin legacy cleanup + rate limit tuning
6b2b554 Safety fixes: sqlite dev-only, zero-stock orders, media safety
be2accf WIP: Antigravity work before Claude Code
<this commit> Review pack
```

## 2. Diff summary (`git diff --stat origin/main..HEAD`, incl. this commit)

```
 204 files changed, 7556 insertions(+), 1841 deletions(-)
```

Changed files under lib/db, app/api, middleware.ts, package.json, scripts/migrations:

```
A	app/api/admin/best-sellers/flags/route.ts
M	app/api/admin/bill-settings/route.ts
A	app/api/admin/categories/unknown-products/route.ts
A	app/api/admin/customers/[id]/route.ts
A	app/api/admin/customers/route.ts
A	app/api/admin/dashboard/route.ts
M	app/api/admin/deals/route.ts
M	app/api/admin/inquiries/route.ts
M	app/api/admin/locations/route.ts
M	app/api/admin/login/route.ts
A	app/api/admin/media/route.ts
M	app/api/admin/products/route.ts
M	app/api/admin/promotions/route.ts
M	app/api/admin/settings/route.ts
M	app/api/admin/shop-bills/route.ts
M	app/api/admin/wholesale/route.ts
M	app/api/announcements/route.ts
M	app/api/auth/customer/login/route.ts
M	app/api/auth/customer/register/route.ts
M	app/api/auth/forgot-password/route.ts
M	app/api/auth/reset-password/route.ts
M	app/api/categories/route.ts
M	app/api/contact/route.ts
M	app/api/navigation/route.ts
M	app/api/orders/route.ts
A	app/api/orders/track/route.ts
M	app/api/products/route.ts
M	app/api/promotions/validate/route.ts
M	app/api/reviews/route.ts
M	lib/db/announcements.ts
M	lib/db/announcementsStorage.ts
M	lib/db/categories.ts
M	lib/db/mysql.ts
M	lib/db/navigation.ts
M	lib/db/repositories/activity.ts
M	lib/db/repositories/customers.ts
A	lib/db/repositories/dashboard.ts
M	lib/db/repositories/inquiries.ts
M	lib/db/repositories/inventory.ts
M	lib/db/repositories/orders.ts
M	lib/db/repositories/pos.ts
M	lib/db/repositories/products.ts
M	lib/db/repositories/settings.ts
M	lib/db/repositories/shopBills.ts
M	lib/db/seed.ts
M	lib/db/serverCatalog.ts
A	lib/db/sqliteTestPool.ts
M	middleware.ts
M	package.json
A	scripts/migrations/add_performance_indexes.sql
A	scripts/migrations/add_shop_bills.sql
A	scripts/migrations/add_store_settings_flags.sql
```

## 3. Part 1 / Part 2 status

The Part 1 (items 1–11) and Part 2 (items 1–11) checklists are **not stored in this repository**, so their per-item status could not be verified here. Paste the two lists and this section will be filled in. Status of the work done in the last three Claude Code tasks:

| Task item | Status |
|---|---|
| SQLite dev-only (built-in `node:sqlite`, no npm dep; dynamic import only when NODE_ENV≠production && LOCAL_SQLITE_TEST_DB; prod ignores it with a warning; 0 SQLite refs in `.next/server`) | DONE |
| Zero-stock orders ON by default (missing row/column → ON), In Stock on page/cards/JSON-LD, cart/checkout/order API accept, inactive/hidden blocked, stock clamps at 0 + backorder recorded | DONE |
| Media API list/upload only, blocks `..`/absolute/symlinks/_security_backups/data, DELETE/PUT/PATCH → 405, no delete button, unit test | DONE |
| `/placeholder.png` generic fallback, tracked in git, not ignored | DONE (category SVG placeholders kept for known categories) |
| Admin order detail via `/api/admin/orders/[id]`, same `updateOrderStatusInDb` as Orders list | DONE |
| Payments page verify/reject via admin API (was localStorage-first) | DONE |
| Product pickers (homepage/deals/promo) server search + pagination | DONE |
| Rate limits configurable via env, admin session bypasses public limit | DONE |
| Header/Footer/AnnouncementBar data loaded once on server | DONE (already the case; client fetch only when server data missing) |
| MariaDB syntax audit + fixes | DONE |

Remaining in admin (allowed): POS draft cart (`localStorage alhamd_pos_counter_cart`) + POS `getProducts()` cache for cart re-validation; admin auth UI cache in `AdminAuthContext`; stale-key cleanup in `app/admin/layout.tsx`; `filterAndSortOrders` (pure helper) imported from `lib/db/orders` in `app/admin/orders/page.tsx`.

## 4. SQL migrations to run (in this order)

`add_customer_inquiries.sql` and `add_order_sequences.sql` **exist and are already on origin/main** (not new, nothing to re-run if already applied).

New since origin/main, run in this order:

1. `scripts/migrations/add_store_settings_flags.sql`
2. `scripts/migrations/add_shop_bills.sql` (new: code used `shop_bills`/`shop_bill_items` with no migration file)
3. `scripts/migrations/add_performance_indexes.sql`

### add_store_settings_flags.sql

```sql
-- Additive, idempotent migration for StoreSettings online zero-stock ordering flag.
-- Run manually in phpMyAdmin after taking a database backup.

ALTER TABLE `store_settings`
  ADD COLUMN IF NOT EXISTS `allow_zero_stock_online_orders` TINYINT(1) NOT NULL DEFAULT 1;
```

### add_shop_bills.sql

```sql
-- Additive, idempotent migration: warehouse -> shop stock transfer bills (used by lib/db/repositories/shopBills.ts).
-- Safe if the tables already exist (CREATE TABLE IF NOT EXISTS / ADD COLUMN IF NOT EXISTS). No DROP, no data changes.
-- Run manually in phpMyAdmin after taking a database backup. MariaDB 10.3+.

CREATE TABLE IF NOT EXISTS `shop_bills` (
  `id` VARCHAR(100) NOT NULL,
  `bill_number` VARCHAR(50) NOT NULL,
  `status` VARCHAR(20) NOT NULL DEFAULT 'draft',
  `notes` TEXT NULL,
  `created_by` VARCHAR(255) NOT NULL,
  `finalized_by` VARCHAR(255) NULL,
  `voided_by` VARCHAR(255) NULL,
  `voided_at` DATETIME NULL,
  `void_reason` TEXT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_shop_bills_bill_number` (`bill_number`),
  KEY `idx_shop_bills_created_at` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `shop_bill_items` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `shop_bill_id` VARCHAR(100) NOT NULL,
  `product_id` VARCHAR(100) NOT NULL,
  `product_name` VARCHAR(255) NOT NULL,
  `sku` VARCHAR(100) NULL,
  `model_id` VARCHAR(100) NULL,
  `model_name` VARCHAR(255) NULL,
  `transfer_quantity` INT NOT NULL DEFAULT 0,
  `warehouse_stock_before` INT NOT NULL DEFAULT 0,
  `warehouse_stock_after` INT NOT NULL DEFAULT 0,
  `shop_stock_before` INT NOT NULL DEFAULT 0,
  `shop_stock_after` INT NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `idx_shop_bill_items_bill` (`shop_bill_id`),
  KEY `idx_shop_bill_items_product` (`product_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- If the tables were created earlier by hand, make sure every column the code uses exists.
ALTER TABLE `shop_bills`
  ADD COLUMN IF NOT EXISTS `finalized_by` VARCHAR(255) NULL,
  ADD COLUMN IF NOT EXISTS `voided_by` VARCHAR(255) NULL,
  ADD COLUMN IF NOT EXISTS `voided_at` DATETIME NULL,
  ADD COLUMN IF NOT EXISTS `void_reason` TEXT NULL;

ALTER TABLE `shop_bill_items`
  ADD COLUMN IF NOT EXISTS `model_id` VARCHAR(100) NULL,
  ADD COLUMN IF NOT EXISTS `model_name` VARCHAR(255) NULL,
  ADD COLUMN IF NOT EXISTS `warehouse_stock_before` INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS `warehouse_stock_after` INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS `shop_stock_before` INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS `shop_stock_after` INT NOT NULL DEFAULT 0;
```

### add_performance_indexes.sql

```sql
-- Additive, idempotent performance indexes for AL-HAMD SHOP (MySQL / MariaDB)
-- Run manually in phpMyAdmin after taking a database backup.

ALTER TABLE `products`
  ADD INDEX IF NOT EXISTS `idx_products_slug` (`slug`),
  ADD INDEX IF NOT EXISTS `idx_products_category_slug` (`category_slug`),
  ADD INDEX IF NOT EXISTS `idx_products_brand` (`brand`),
  ADD INDEX IF NOT EXISTS `idx_products_status_created` (`status`, `created_at`);

ALTER TABLE `order_items`
  ADD INDEX IF NOT EXISTS `idx_order_items_product_id` (`product_id`),
  ADD INDEX IF NOT EXISTS `idx_order_items_order_id` (`order_id`);

ALTER TABLE `orders`
  ADD INDEX IF NOT EXISTS `idx_orders_created_at` (`created_at`),
  ADD INDEX IF NOT EXISTS `idx_orders_invoice_number` (`invoice_number`),
  ADD INDEX IF NOT EXISTS `idx_orders_customer_id` (`customer_id`),
  ADD INDEX IF NOT EXISTS `idx_orders_status` (`status`);

ALTER TABLE `product_models`
  ADD INDEX IF NOT EXISTS `idx_product_models_product_id` (`product_id`);

ALTER TABLE `product_colors`
  ADD INDEX IF NOT EXISTS `idx_product_colors_product_id` (`product_id`);

ALTER TABLE `product_media`
  ADD INDEX IF NOT EXISTS `idx_product_media_product_id` (`product_id`);

```

## 5. Full diff vs origin/main: lib/db/mysql.ts and package.json

```diff
diff --git a/lib/db/mysql.ts b/lib/db/mysql.ts
index 3395eb2..6377171 100644
--- a/lib/db/mysql.ts
+++ b/lib/db/mysql.ts
@@ -2,8 +2,29 @@ import 'server-only';
 import mysql, { Pool, PoolConnection, RowDataPacket, ResultSetHeader } from 'mysql2/promise';
 
 let pool: Pool | null = null;
+let poolPromise: Promise<Pool> | null = null;
+let warnedSqliteInProd = false;
+
+function shouldUseSqliteTestDb(): boolean {
+  if (!process.env.LOCAL_SQLITE_TEST_DB) {
+    return false;
+  }
+  if (process.env.NODE_ENV === 'production') {
+    if (!warnedSqliteInProd) {
+      warnedSqliteInProd = true;
+      console.warn(
+        '[db] LOCAL_SQLITE_TEST_DB is set while NODE_ENV=production; ignoring it and using MariaDB.'
+      );
+    }
+    return false;
+  }
+  return true;
+}
 
 export function isDbConfigured(): boolean {
+  if (shouldUseSqliteTestDb()) {
+    return true;
+  }
   if (process.env.DATABASE_URL && process.env.DATABASE_URL.startsWith('mysql')) {
     return true;
   }
@@ -39,6 +60,71 @@ export function getDbConfig() {
   };
 }
 
+function createMariaDbPool(): Pool {
+  const config = getDbConfig();
+  return mysql.createPool({
+    host: config.host,
+    port: config.port,
+    user: config.user,
+    password: config.password,
+    database: config.database,
+    waitForConnections: true,
+    connectionLimit: Number(process.env.DB_CONNECTION_LIMIT) || 10,
+    maxIdle: Number(process.env.DB_CONNECTION_LIMIT) || 10,
+    idleTimeout: 60000,
+    queueLimit: 50,
+    connectTimeout: 10000,
+    enableKeepAlive: true,
+    keepAliveInitialDelay: 10000,
+    dateStrings: true,
+    supportBigNumbers: true,
+    charset: 'utf8mb4',
+  });
+}
+
+/**
+ * Dev/test only: loads the SQLite-backed pool (Node built-in `node:sqlite`, no npm dependency)
+ * via a runtime dynamic import that webpack never follows.
+ */
+async function loadDevSqlitePool(): Promise<Pool> {
+  if (process.env.NODE_ENV === 'production') {
+    throw new Error('SQLite test DB is not available in production.');
+  }
+  const pathMod = await import('node:path');
+  const urlMod = await import('node:url');
+  const targetPath = pathMod.resolve(process.cwd(), 'lib', 'db', ['sqlite', 'TestPool.ts'].join(''));
+  const mod = await import(/* webpackIgnore: true */ urlMod.pathToFileURL(targetPath).href);
+  const created = await mod.createSqliteTestPool(
+    pathMod.resolve(process.cwd(), process.env.LOCAL_SQLITE_TEST_DB!)
+  );
+  pool = created.pool;
+  return pool!;
+}
+
+async function getPoolAsync(): Promise<Pool> {
+  if (!isDbConfigured()) {
+    throw new Error(
+      'MySQL database is not configured. Please define DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, and DB_NAME in your environment variables (.env).'
+    );
+  }
+
+  if (pool) {
+    return pool;
+  }
+
+  // `process.env.NODE_ENV` is inlined at build time, so this whole branch (and the
+  // dev-only SQLite loader) is dead-code-eliminated from production bundles.
+  if (process.env.NODE_ENV !== 'production' && shouldUseSqliteTestDb()) {
+    if (!poolPromise) {
+      poolPromise = loadDevSqlitePool();
+    }
+    return poolPromise;
+  }
+
+  pool = createMariaDbPool();
+  return pool;
+}
+
 export function getPool(): Pool {
   if (!isDbConfigured()) {
     throw new Error(
@@ -47,25 +133,10 @@ export function getPool(): Pool {
   }
 
   if (!pool) {
-    const config = getDbConfig();
-    pool = mysql.createPool({
-      host: config.host,
-      port: config.port,
-      user: config.user,
-      password: config.password,
-      database: config.database,
-      waitForConnections: true,
-      connectionLimit: Number(process.env.DB_CONNECTION_LIMIT) || 25,
-      maxIdle: Number(process.env.DB_CONNECTION_LIMIT) || 25,
-      idleTimeout: 60000,
-      queueLimit: 0,
-      connectTimeout: 10000,
-      enableKeepAlive: true,
-      keepAliveInitialDelay: 10000,
-      dateStrings: true,
-      supportBigNumbers: true,
-      charset: 'utf8mb4',
-    });
+    if (shouldUseSqliteTestDb()) {
+      throw new Error('SQLite test pool must be initialized asynchronously via query/execute/withTransaction.');
+    }
+    pool = createMariaDbPool();
   }
 
   return pool;
@@ -75,7 +146,7 @@ export function getPool(): Pool {
  * Execute a parameterized SELECT query against MySQL.
  */
 export async function query<T = RowDataPacket[]>(sql: string, params: any[] = []): Promise<T> {
-  const p = getPool();
+  const p = await getPoolAsync();
   const [rows] = await p.query(sql, params);
   return rows as unknown as T;
 }
@@ -84,7 +155,7 @@ export async function query<T = RowDataPacket[]>(sql: string, params: any[] = []
  * Execute an INSERT, UPDATE, or DELETE statement against MySQL.
  */
 export async function execute(sql: string, params: any[] = []): Promise<ResultSetHeader> {
-  const p = getPool();
+  const p = await getPoolAsync();
   const [result] = await p.execute(sql, params);
   return result as ResultSetHeader;
 }
@@ -96,7 +167,7 @@ export async function execute(sql: string, params: any[] = []): Promise<ResultSe
 export async function withTransaction<T>(
   callback: (connection: PoolConnection) => Promise<T>
 ): Promise<T> {
-  const p = getPool();
+  const p = await getPoolAsync();
   const connection = await p.getConnection();
   await connection.beginTransaction();
 
@@ -124,7 +195,7 @@ export async function testConnection(): Promise<{ connected: boolean; error?: st
   }
 
   try {
-    const p = getPool();
+    const p = await getPoolAsync();
     const connection = await p.getConnection();
     try {
       await connection.ping();
@@ -140,9 +211,6 @@ export async function testConnection(): Promise<{ connected: boolean; error?: st
   }
 }
 
-/**
- * Gracefully close the connection pool (useful during test teardown or shutdown).
- */
 /**
  * Sets or overrides the connection pool (strictly for testing).
  * Forbidden in production unless ALLOW_TEST_POOL=1 is explicitly enabled.
@@ -152,6 +220,7 @@ export function setPool(newPool: any): void {
     throw new Error('setPool() is forbidden in production unless ALLOW_TEST_POOL=1 is explicitly set.');
   }
   pool = newPool;
+  poolPromise = null;
 }
 
 export async function closePool(): Promise<void> {
@@ -159,4 +228,16 @@ export async function closePool(): Promise<void> {
     await pool.end();
     pool = null;
   }
+  poolPromise = null;
+}
+
+/**
+ * Coerces a LIMIT/OFFSET value to a safe non-negative integer.
+ * mysql2 `query()` inlines parameters client-side, so NaN, negatives or decimals would
+ * produce `LIMIT NaN` / `LIMIT -1` / `LIMIT 2.5`, which MariaDB rejects (SQLite accepts them).
+ */
+export function toSqlInt(value: unknown, fallback: number, max = 10000, min = 1): number {
+  const n = Math.floor(Number(value));
+  if (!Number.isFinite(n)) return fallback;
+  return Math.min(max, Math.max(min, n));
 }
diff --git a/package.json b/package.json
index 7347f6c..4a60cc4 100644
--- a/package.json
+++ b/package.json
@@ -11,6 +11,7 @@
     "db:migrate": "node scripts/migrations/migrate.js",
     "db:import": "npx tsx scripts/migrations/import-data.ts",
     "db:test": "node scripts/migrations/test-db.js",
+    "db:seed:test": "npx tsx --conditions=react-server scripts/seed-local-test-db.ts",
     "verify:all": "node scripts/verify-all.mjs",
     "verify:step1": "node scripts/verify-step1.mjs",
     "verify:step2": "node scripts/verify-step2.mjs",
```

## 6. Rate limits (`lib/security/rateLimitConfig.ts`, all per client IP unless noted)

| Route group | Limit | Env var |
|---|---|---|
| Public cached GET: /api/products (list), categories, navigation, settings, announcements, pages, locations, homepage-settings, ui-settings, deals | 600 / min | RATE_LIMIT_PUBLIC_GET_PER_MIN |
| Same, with a valid admin session | no public limit | – |
| Product search (/api/products?q= or ?search=) | 60 / min | RATE_LIMIT_SEARCH_PER_MIN |
| /api/admin/* (valid admin session) | 300 / min | RATE_LIMIT_ADMIN_API_PER_MIN |
| POST /api/orders | 5 / 10 min | RATE_LIMIT_ORDERS_PER_10MIN |
| POST /api/orders per phone | 5 / 10 min | RATE_LIMIT_ORDER_PHONE_PER_10MIN |
| POST /api/contact | 3 / 10 min | RATE_LIMIT_CONTACT_PER_10MIN |
| POST /api/contact per contact id | 3 / hour | RATE_LIMIT_CONTACT_ID_PER_HOUR |
| Customer login | 10 / 15 min | RATE_LIMIT_CUSTOMER_LOGIN_PER_15MIN |
| Customer login per identifier | 5 / 15 min | RATE_LIMIT_CUSTOMER_LOGIN_ID_PER_15MIN |
| Customer register | 10 / 15 min | RATE_LIMIT_CUSTOMER_REGISTER_PER_15MIN |
| Forgot password | 10 / 15 min | RATE_LIMIT_FORGOT_PASSWORD_PER_15MIN |
| Reset password GET / POST | 15 / min, 10 / hour | RATE_LIMIT_RESET_PASSWORD_GET_PER_MIN, RATE_LIMIT_RESET_PASSWORD_POST_PER_HOUR |
| Admin login | 20 / 15 min | RATE_LIMIT_ADMIN_LOGIN_PER_15MIN |
| Admin login per email | 5 / 15 min | RATE_LIMIT_ADMIN_LOGIN_EMAIL_PER_15MIN |
| Order tracking | 15 / 10 min | RATE_LIMIT_TRACK_ORDER_PER_10MIN |
| Promo validate | 10 / min, 30 / hour | RATE_LIMIT_PROMO_VALIDATE_PER_MIN, RATE_LIMIT_PROMO_VALIDATE_PER_HOUR |
| Review submit | 10 / hour | RATE_LIMIT_REVIEWS_PER_HOUR |

## 7. hPanel environment variables (names only)

Required: DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME (or DATABASE_URL), ADMIN_SESSION_SECRET / SESSION_SECRET, NODE_ENV=production, APP_URL / NEXT_PUBLIC_APP_URL, PERSISTENT_UPLOADS_DIR (or MEDIA_STORAGE_PATH / UPLOADS_DIR), DATA_DIR.

Optional (existing): ALLOWED_ORIGINS, ADMIN_IP_ALLOWLIST, TRUST_PROXY, TRUSTED_PROXY_HOPS, DB_CONNECTION_LIMIT, IMAGE_REMOTE_HOSTS, CSP_ENFORCE, DISABLE_STRICT_CSP, SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS/SMTP_PASSWORD, SMTP_FROM (or MAIL_* equivalents), EMAIL_WEBHOOK_URL, TOTP_ENC_KEY, ADMIN_EMAIL, ADMIN_PASSWORD, ALLOW_ENV_ADMIN_LOGIN.

**NEW (all optional, defaults above):** all `RATE_LIMIT_*` variables in section 6.

**Must NOT be set in production:** LOCAL_SQLITE_TEST_DB (NEW; ignored with a warning in production), ALLOW_TEST_POOL, ALLOW_PRODUCTION_SEED, ALLOW_DATA_MIGRATION.

## 8. NEEDS_OWNER_DECISION.md (short)

1. Zero-stock online ordering – decided: allowed (implemented).
2. Compare-at price ≤ price on 11 products – recommend reviewed SQL cleanup after backup.
3. POS stock source – recommend keep `shop_stock` (POS) separate from `stock` (online).
4. POS void permission – recommend Manager/Owner only.
5. Wholesale tiers – recommend keep hidden from public.
6. ORD-/INV- numbering – recommend keep `ORD-YYYY-NNNNNN`.
7. Tax & shipping – keep flat/threshold rules.
8. `/admin/blog` redirect – recommend remove link next release.
9. 32 products in unknown categories – owner moves them via /admin/categories.
10. Media delete – recommend keep list+upload only.

## 9. MariaDB 10.11 syntax audit

Fixed in this commit: `LIMIT ?`/`OFFSET ?` values are now clamped to integers (`toSqlInt`) because mysql2 `query()` inlines them and MariaDB rejects `LIMIT NaN` / `LIMIT -1` / `LIMIT 2.5` (SQLite accepts them); double-quoted string literals in `pos.ts` and `customers.ts` changed to single quotes (would break under `ANSI_QUOTES`). No JSON_*, DATE_SUB/ADD, CONVERT_TZ, RETURNING, REGEXP or GROUP_CONCAT usage found. Note: `NOW()`/`DATE(created_at)` use the DB server time zone, while `pos.ts` compares against a UTC date string – correct only if the DB runs in UTC.

- `app/api/admin/customers/[id]/route.ts:83` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/db/migration.ts:139` – INSERT IGNORE – yes
- `lib/db/migration.ts:423` – ON DUPLICATE KEY – yes
- `lib/db/migration.ts:498` – ON DUPLICATE KEY – yes
- `lib/db/migration.ts:646` – ON DUPLICATE KEY – yes
- `lib/db/migration.ts:926` – INSERT IGNORE – yes
- `lib/db/mysql.ts:172` – beginTransaction() – yes – InnoDB
- `lib/db/repositories/activity.ts:53` – LIMIT ? – yes – value now clamped with toSqlInt() (NaN/negative/decimal LIMIT was invalid on MariaDB)
- `lib/db/repositories/customers.ts:346` – FOR UPDATE – yes – InnoDB row lock inside withTransaction (SQLite test pool strips it)
- `lib/db/repositories/dashboard.ts:396` – DATE( – yes
- `lib/db/repositories/dashboard.ts:402` – DATE( – yes
- `lib/db/repositories/deals.ts:230` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/db/repositories/deals.ts:230` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/db/repositories/deals.ts:260` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/db/repositories/deals.ts:340` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/db/repositories/deals.ts:374` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/db/repositories/deals.ts:448` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/db/repositories/deals.ts:449` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/db/repositories/homepageVideos.ts:154` – ON DUPLICATE KEY – yes
- `lib/db/repositories/homepageVideos.ts:166` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/db/repositories/homepageVideos.ts:174` – ON DUPLICATE KEY – yes
- `lib/db/repositories/homepageVideos.ts:183` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/db/repositories/homepageVideos.ts:212` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/db/repositories/inquiries.ts:182` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/db/repositories/inquiries.ts:182` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/db/repositories/inquiries.ts:314` – LIMIT ? OFFSET ? – yes – value now clamped with toSqlInt() (NaN/negative/decimal LIMIT was invalid on MariaDB)
- `lib/db/repositories/inquiries.ts:370` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/db/repositories/inventory.ts:81` – LIMIT ? – yes – value now clamped with toSqlInt() (NaN/negative/decimal LIMIT was invalid on MariaDB)
- `lib/db/repositories/loginPage.ts:88` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/db/repositories/loginPage.ts:89` – ON DUPLICATE KEY – yes
- `lib/db/repositories/loginPage.ts:95` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/db/repositories/loginPage.ts:174` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/db/repositories/loginPage.ts:175` – ON DUPLICATE KEY – yes
- `lib/db/repositories/loginPage.ts:183` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/db/repositories/loginPage.ts:223` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/db/repositories/orders.ts:256` – LIMIT ? – yes – value now clamped with toSqlInt() (NaN/negative/decimal LIMIT was invalid on MariaDB)
- `lib/db/repositories/orders.ts:349` – FOR UPDATE – yes – InnoDB row lock inside withTransaction (SQLite test pool strips it)
- `lib/db/repositories/orders.ts:359` – FOR UPDATE – yes – InnoDB row lock inside withTransaction (SQLite test pool strips it)
- `lib/db/repositories/orders.ts:376` – FOR UPDATE – yes – InnoDB row lock inside withTransaction (SQLite test pool strips it)
- `lib/db/repositories/orders.ts:396` – FOR UPDATE – yes – InnoDB row lock inside withTransaction (SQLite test pool strips it)
- `lib/db/repositories/orders.ts:462` – FOR UPDATE – yes – InnoDB row lock inside withTransaction (SQLite test pool strips it)
- `lib/db/repositories/orders.ts:476` – FOR UPDATE – yes – InnoDB row lock inside withTransaction (SQLite test pool strips it)
- `lib/db/repositories/orders.ts:507` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/db/repositories/orders.ts:542` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/db/repositories/orders.ts:562` – FOR UPDATE – yes – InnoDB row lock inside withTransaction (SQLite test pool strips it)
- `lib/db/repositories/orders.ts:581` – FOR UPDATE – yes – InnoDB row lock inside withTransaction (SQLite test pool strips it)
- `lib/db/repositories/orders.ts:611` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/db/repositories/orders.ts:646` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/db/repositories/orders.ts:667` – FOR UPDATE – yes – InnoDB row lock inside withTransaction (SQLite test pool strips it)
- `lib/db/repositories/orders.ts:704` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/db/repositories/orders.ts:743` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/db/repositories/orders.ts:788` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/db/repositories/orders.ts:788` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/db/repositories/orders.ts:899` – FOR UPDATE – yes – InnoDB row lock inside withTransaction (SQLite test pool strips it)
- `lib/db/repositories/orders.ts:939` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/db/repositories/orders.ts:1009` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/db/repositories/orders.ts:1038` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/db/repositories/orders.ts:1060` – FOR UPDATE – yes – InnoDB row lock inside withTransaction (SQLite test pool strips it)
- `lib/db/repositories/orders.ts:1081` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/db/repositories/orders.ts:1083` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/db/repositories/orders.ts:1126` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/db/repositories/orders.ts:1166` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/db/repositories/orders.ts:1207` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/db/repositories/orders.ts:1224` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/db/repositories/pages.ts:92` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/db/repositories/pages.ts:93` – ON DUPLICATE KEY – yes
- `lib/db/repositories/pages.ts:107` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/db/repositories/passwordReset.ts:306` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/db/repositories/passwordReset.ts:334` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/db/repositories/pos.ts:264` – DATE( – yes
- `lib/db/repositories/products.ts:664` – LIMIT ? OFFSET ? – yes – value now clamped with toSqlInt() (NaN/negative/decimal LIMIT was invalid on MariaDB)
- `lib/db/repositories/products.ts:799` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/db/repositories/products.ts:802` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/db/repositories/products.ts:812` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/db/repositories/products.ts:824` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/db/repositories/products.ts:1989` – FOR UPDATE – yes – InnoDB row lock inside withTransaction (SQLite test pool strips it)
- `lib/db/repositories/products.ts:2009` – FOR UPDATE – yes – InnoDB row lock inside withTransaction (SQLite test pool strips it)
- `lib/db/repositories/reviews.ts:88` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/db/repositories/reviews.ts:89` – ON DUPLICATE KEY – yes
- `lib/db/repositories/settings.ts:285` – ON DUPLICATE KEY – yes
- `lib/db/repositories/settings.ts:549` – ON DUPLICATE KEY – yes
- `lib/db/repositories/settings.ts:587` – ON DUPLICATE KEY – yes
- `lib/db/repositories/shopBills.ts:90` – LIMIT ? – yes – value now clamped with toSqlInt() (NaN/negative/decimal LIMIT was invalid on MariaDB)
- `lib/db/repositories/shopBills.ts:150` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/db/repositories/shopBills.ts:150` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/db/repositories/shopBills.ts:196` – FOR UPDATE – yes – InnoDB row lock inside withTransaction (SQLite test pool strips it)
- `lib/db/repositories/shopBills.ts:227` – FOR UPDATE – yes – InnoDB row lock inside withTransaction (SQLite test pool strips it)
- `lib/db/repositories/shopBills.ts:241` – FOR UPDATE – yes – InnoDB row lock inside withTransaction (SQLite test pool strips it)
- `lib/db/repositories/shopBills.ts:261` – FOR UPDATE – yes – InnoDB row lock inside withTransaction (SQLite test pool strips it)
- `lib/db/repositories/shopBills.ts:300` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/db/repositories/shopBills.ts:316` – FOR UPDATE – yes – InnoDB row lock inside withTransaction (SQLite test pool strips it)
- `lib/db/repositories/shopBills.ts:370` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/db/repositories/shopBills.ts:388` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/db/repositories/shopBills.ts:416` – FOR UPDATE – yes – InnoDB row lock inside withTransaction (SQLite test pool strips it)
- `lib/db/repositories/shopBills.ts:439` – FOR UPDATE – yes – InnoDB row lock inside withTransaction (SQLite test pool strips it)
- `lib/db/repositories/shopBills.ts:466` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/db/repositories/shopBills.ts:481` – FOR UPDATE – yes – InnoDB row lock inside withTransaction (SQLite test pool strips it)
- `lib/db/repositories/shopBills.ts:522` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/db/repositories/shopBills.ts:539` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/db/repositories/shopBills.ts:539` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/db/repositories/siteUiSettings.ts:141` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/db/repositories/siteUiSettings.ts:142` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/db/repositories/siteUiSettings.ts:142` – ON DUPLICATE KEY – yes
- `lib/db/repositories/siteUiSettings.ts:238` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/db/repositories/siteUiSettings.ts:239` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/db/repositories/siteUiSettings.ts:239` – ON DUPLICATE KEY – yes
- `lib/db/repositories/siteUiSettings.ts:328` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/db/repositories/siteUiSettings.ts:329` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/db/repositories/siteUiSettings.ts:329` – ON DUPLICATE KEY – yes
- `lib/db/repositories/staff.ts:313` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/rateLimit.ts:59` – ON DUPLICATE KEY – yes
- `lib/rateLimit.ts:83` – ON DUPLICATE KEY – yes
- `lib/security/password.ts:310` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/security/password.ts:317` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/security/password.ts:325` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `lib/security/password.ts:332` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `scripts/migrations/add_bill_template_config.sql:36` – INSERT IGNORE – yes
- `scripts/migrations/add_bill_template_config.sql:37` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `scripts/migrations/add_brand_ordering.sql:47` – INSERT IGNORE – yes
- `scripts/migrations/add_brand_ordering.sql:48` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `scripts/migrations/add_customer_email_unique.sql:40` – INSERT IGNORE – yes
- `scripts/migrations/add_customer_email_unique.sql:41` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `scripts/migrations/add_customer_inquiries.sql:44` – INSERT IGNORE – yes
- `scripts/migrations/add_customer_inquiries.sql:45` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `scripts/migrations/add_deals_order_support.sql:71` – INSERT IGNORE – yes
- `scripts/migrations/add_deals_order_support.sql:72` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `scripts/migrations/add_deals_system.sql:71` – INSERT IGNORE – yes
- `scripts/migrations/add_deals_system.sql:72` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `scripts/migrations/add_deals_tables_safe.sql:68` – INSERT IGNORE – yes
- `scripts/migrations/add_deals_tables_safe.sql:69` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `scripts/migrations/add_order_backorder_support.sql:71` – INSERT IGNORE – yes
- `scripts/migrations/add_order_backorder_support.sql:72` – NOW() – yes – server-local time; SQLite test pool rewrites to datetime(now)
- `scripts/seed-local-test-db.ts:149` – datetime(' – n/a – SQLite-only local test seeder, never runs on MariaDB

## 10. Latest check results

```
tsc --noEmit: PASS (0 errors)
unit: ℹ tests 27 ℹ pass 27 ℹ fail 0 
integration: ℹ tests 26 ℹ pass 26 ℹ fail 0 
lint:   1:1  warning  Unused eslint-disable directive (no problems were reported from '@typescript-eslint/no-explicit-any')
lint: ✖ 1448 problems (0 errors, 1448 warnings)
build: PASS (✓ Compiled successfully in 43s)
sqlite in .next/server: 0 files
```
