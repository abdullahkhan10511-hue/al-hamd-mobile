import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setPool } from '../../lib/db/mysql';

function ensureTempTestDataDir(): string {
  const repoDataDir = path.resolve(process.cwd(), 'data');
  const current = process.env.DATA_DIR?.trim();
  if (current) {
    const resolved = path.resolve(current);
    const rel = path.relative(repoDataDir, resolved);
    const insideRepoData = rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
    if (!insideRepoData) {
      return resolved;
    }
  }
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alhamd-test-data-'));
  process.env.DATA_DIR = tmpDir;
  return tmpDir;
}

// Guarantee tests using localTestDb ALWAYS have a temporary DATA_DIR (never repo data/)
ensureTempTestDataDir();

// Node 24 built-in SQLite (not yet in @types/node v20)
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { DatabaseSync } = require('node:sqlite') as { DatabaseSync: new (path: string) => any };

function mysqlDdlToSqlite(sql: string): string[] {
  // Strip SQL comments and MySQL-specific clauses
  const cleaned = sql
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/--.*$/gm, '')
    .replace(/SET\s+NAMES\s+[^;]+;/gi, '')
    .replace(/SET\s+FOREIGN_KEY_CHECKS\s*=[^;]+;/gi, '');

  const statements = cleaned
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);

  const out: string[] = [];
  for (let stmt of statements) {
    if (/^CREATE\s+TABLE/i.test(stmt)) {
      stmt = stmt
        .replace(/`/g, '"')
        .replace(/\bINT\s+NOT\s+NULL\s+AUTO_INCREMENT\b/gi, 'INTEGER PRIMARY KEY AUTOINCREMENT')
        .replace(/\bBIGINT\s+NOT\s+NULL\s+AUTO_INCREMENT\b/gi, 'INTEGER PRIMARY KEY AUTOINCREMENT')
        .replace(/\bAUTO_INCREMENT\b/gi, '')
        .replace(/\bLONGTEXT\b/gi, 'TEXT')
        .replace(/\bMEDIUMTEXT\b/gi, 'TEXT')
        .replace(/\bTINYINT\(\d+\)/gi, 'INTEGER')
        .replace(/\bDECIMAL\([^)]+\)/gi, 'REAL')
        .replace(/\bENUM\([^)]+\)/gi, 'TEXT')
        .replace(/\bJSON\b/gi, 'TEXT')
        .replace(/\bTIMESTAMP\b/gi, 'TEXT')
        .replace(/\bDATETIME\b/gi, 'TEXT')
        .replace(/\bON\s+UPDATE\s+CURRENT_TIMESTAMP\b/gi, '')
        .replace(/\bCHARACTER\s+SET\s+\w+/gi, '')
        .replace(/\bCOLLATE\s+\w+/gi, '')
        .replace(/\)\s*ENGINE\s*=[\s\S]*$/i, ')');

      // Remove MySQL-only KEY / INDEX / CONSTRAINT lines inside CREATE TABLE
      const lines = stmt.split(/\r?\n/).filter((line) => {
        const t = line.trim();
        if (/^(PRIMARY\s+KEY|UNIQUE\s+KEY|KEY|INDEX|FULLTEXT\s+KEY|CONSTRAINT)\b/i.test(t)) {
          // Keep PRIMARY KEY only if not already INTEGER PRIMARY KEY AUTOINCREMENT
          if (/^PRIMARY\s+KEY/i.test(t) && !stmt.includes('INTEGER PRIMARY KEY AUTOINCREMENT')) {
            return true;
          }
          if (/^UNIQUE\s+KEY/i.test(t)) {
            return false;
          }
          return false;
        }
        return true;
      });

      // Fix trailing commas before closing paren
      let rebuilt = lines.join('\n').replace(/,(\s*\))/g, '$1');
      // If we stripped PRIMARY KEY on AUTOINCREMENT, ensure no double comma
      rebuilt = rebuilt.replace(/,(\s*,)/g, ',');
      out.push(rebuilt);
    }
  }
  return out;
}

function translateSql(sql: string, params: any[]): { sql: string; params: any[] } {
  const s = sql
    .replace(/"([^"]*)"/g, "'$1'")
    .replace(/`/g, '"')
    .replace(/\bNOW\(\)/gi, "datetime('now')")
    .replace(/\s+FOR\s+UPDATE\b/gi, '')
    .replace(/\bINSERT\s+IGNORE\b/gi, 'INSERT OR IGNORE');

  // Convert boolean/undefined params for SQLite
  const p = params.map((v) => {
    if (v === undefined) return null;
    if (typeof v === 'boolean') return v ? 1 : 0;
    return v;
  });
  return { sql: s, params: p };
}

export function createLocalTestDb(dbFilePath = ':memory:') {
  ensureTempTestDataDir();
  if (dbFilePath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbFilePath), { recursive: true });
  }
  const db = new DatabaseSync(dbFilePath);
  // Pre-create core tables if DDL conversion skips any edge syntax, then run schema.sql
  const schemaPath = path.resolve(process.cwd(), 'scripts/migrations/schema.sql');
  const schemaSql = fs.readFileSync(schemaPath, 'utf8');
  for (const stmt of mysqlDdlToSqlite(schemaSql)) {
    try {
      db.exec(stmt);
    } catch {
      // Ignore unsupported MySQL-specific index statements
    }
  }

  // Ensure additive columns/tables from migrations exist
  const extraDdls = [
    `CREATE TABLE IF NOT EXISTS "order_sequences" (
      "seq_key" TEXT PRIMARY KEY,
      "last_val" INTEGER NOT NULL DEFAULT 0,
      "updated_at" TEXT DEFAULT (datetime('now'))
    )`,
    `CREATE TABLE IF NOT EXISTS "deals" (
      "id" TEXT PRIMARY KEY,
      "name" TEXT NOT NULL,
      "slug" TEXT,
      "deal_price" REAL NOT NULL DEFAULT 0,
      "is_active" INTEGER NOT NULL DEFAULT 1
    )`,
    `CREATE TABLE IF NOT EXISTS "shop_bills" (
      "id" TEXT PRIMARY KEY,
      "bill_number" TEXT NOT NULL,
      "status" TEXT NOT NULL DEFAULT 'DRAFT',
      "notes" TEXT NULL,
      "created_by" TEXT NOT NULL,
      "finalized_by" TEXT NULL,
      "voided_by" TEXT NULL,
      "voided_at" TEXT NULL,
      "void_reason" TEXT NULL,
      "created_at" TEXT DEFAULT (datetime('now')),
      "updated_at" TEXT DEFAULT (datetime('now'))
    )`,
    `CREATE TABLE IF NOT EXISTS "shop_bill_items" (
      "id" INTEGER PRIMARY KEY AUTOINCREMENT,
      "shop_bill_id" TEXT NOT NULL,
      "product_id" TEXT NOT NULL,
      "product_name" TEXT NOT NULL,
      "sku" TEXT NULL,
      "model_id" TEXT NULL,
      "model_name" TEXT NULL,
      "transfer_quantity" INTEGER NOT NULL DEFAULT 0,
      "warehouse_stock_before" INTEGER NOT NULL DEFAULT 0,
      "warehouse_stock_after" INTEGER NOT NULL DEFAULT 0,
      "shop_stock_before" INTEGER NOT NULL DEFAULT 0,
      "shop_stock_after" INTEGER NOT NULL DEFAULT 0
    )`,
    `CREATE TABLE IF NOT EXISTS "site_ui_settings" (
      "setting_key" TEXT PRIMARY KEY,
      "setting_value" TEXT NOT NULL,
      "updated_at" TEXT DEFAULT (datetime('now'))
    )`,
  ];
  for (const d of extraDdls) db.exec(d);

  // Ensure additive columns on orders, order_items, products, customers
  const safeAlters = [
    `ALTER TABLE "products" ADD COLUMN "sale_price" REAL NULL`,
    `ALTER TABLE "products" ADD COLUMN "super_wholesale_price" REAL NULL`,
    `ALTER TABLE "products" ADD COLUMN "shop_stock" INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE "product_models" ADD COLUMN "shop_stock" INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE "inventory_logs" ADD COLUMN "timestamp" TEXT NULL`,
    `ALTER TABLE "activity_logs" ADD COLUMN "timestamp" TEXT NULL`,
    `ALTER TABLE "orders" ADD COLUMN "has_backorder" INTEGER DEFAULT 0`,
    `ALTER TABLE "orders" ADD COLUMN "stock_status" TEXT DEFAULT 'IN_STOCK'`,
    `ALTER TABLE "order_items" ADD COLUMN "item_type" TEXT DEFAULT 'PRODUCT'`,
    `ALTER TABLE "order_items" ADD COLUMN "deal_id" TEXT NULL`,
    `ALTER TABLE "order_items" ADD COLUMN "deal_details" TEXT NULL`,
    `ALTER TABLE "order_items" ADD COLUMN "fulfilled_quantity" INTEGER NULL`,
    `ALTER TABLE "order_items" ADD COLUMN "backordered_quantity" INTEGER NULL`,
    `ALTER TABLE "store_settings" ADD COLUMN "allow_zero_stock_orders" INTEGER DEFAULT 1`,
  ];
  for (const alt of safeAlters) {
    try {
      db.exec(alt);
    } catch {
      // Already exists
    }
  }

  let txLock: Promise<void> = Promise.resolve();

  function runSql(rawSql: string, rawParams: any[] = []) {
    const { sql, params } = translateSql(rawSql, rawParams);
    if (/SHOW\s+COLUMNS\s+FROM\s+products\s+LIKE\s+'shop_stock'/i.test(sql)) {
      return [[{ Field: 'shop_stock' }], []];
    }
    if (/INFORMATION_SCHEMA\.TABLES/i.test(sql)) {
      return [[{ 1: 1 }], []];
    }
    // Handle INFORMATION_SCHEMA.COLUMNS probe used by ensureOrderItemsDealSchema
    if (/INFORMATION_SCHEMA\.COLUMNS/i.test(sql)) {
      return [[
        { COLUMN_NAME: 'item_type' },
        { COLUMN_NAME: 'deal_id' },
        { COLUMN_NAME: 'deal_details' },
        { COLUMN_NAME: 'fulfilled_quantity' },
        { COLUMN_NAME: 'backordered_quantity' },
        { COLUMN_NAME: 'has_backorder' },
        { COLUMN_NAME: 'stock_status' },
      ], []];
    }

    // Handle rate_limits UPSERT syntax cleanly in local test DB
    if (/\brate_limits\b/i.test(sql)) {
      if (/^\s*SELECT\b/i.test(sql)) {
        return [[{ count: 1, reset_at: Date.now() + 60000 }], []];
      }
      return [{ affectedRows: 1, insertId: 1 }, []];
    }

    const stmt = db.prepare(sql);
    if (/^\s*(SELECT|PRAGMA|WITH)\b/i.test(sql)) {
      const rows = stmt.all(...params);
      return [rows, []];
    }
    const info = stmt.run(...params);
    return [{ affectedRows: info.changes, insertId: Number(info.lastInsertRowid || 0) }, []];
  }

  const fakePool = {
    async query(sql: string, params: any[] = []) {
      return runSql(sql, params);
    },
    async execute(sql: string, params: any[] = []) {
      return runSql(sql, params);
    },
    async getConnection() {
      let releaseLock: (() => void) | null = null;
      return {
        async beginTransaction() {
          let resolveNext!: () => void;
          const prev = txLock;
          txLock = new Promise<void>((res) => { resolveNext = res; });
          await prev;
          releaseLock = resolveNext;
          db.exec('BEGIN IMMEDIATE');
        },
        async commit() {
          db.exec('COMMIT');
          if (releaseLock) { releaseLock(); releaseLock = null; }
        },
        async rollback() {
          try { db.exec('ROLLBACK'); } catch {}
          if (releaseLock) { releaseLock(); releaseLock = null; }
        },
        release() {
          if (releaseLock) { releaseLock(); releaseLock = null; }
        },
        async ping() { return true; },
        async query(sql: string, params: any[] = []) { return runSql(sql, params); },
        async execute(sql: string, params: any[] = []) { return runSql(sql, params); },
      };
    },
    async end() {
      db.close();
    },
  };

  process.env.DB_HOST = 'localhost';
  process.env.DB_USER = 'test_user';
  process.env.DB_NAME = 'alhamd_test_local';
  setPool(fakePool);

  return { db, pool: fakePool };
}

export function seedSyntheticMoneyFixtures(db: any) {
  // Customers
  const insertCust = db.prepare(`
    INSERT INTO customers (id, customer_type, shop_name, first_name, last_name, full_name, email, phone, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active')
  `);
  insertCust.run('cust-retail-1', 'RETAIL', null, 'Ali', 'Raza', 'Ali Raza', 'ali@test.local', '03001111111');
  insertCust.run('cust-retail-2', 'RETAIL', null, 'Bilal', 'Khan', 'Bilal Khan', 'bilal@test.local', '03002222222');
  insertCust.run('cust-ws-1', 'WHOLESALE', 'City Mobile', 'Usman', 'Tariq', 'Usman Tariq', 'ws@test.local', '03003333333');
  insertCust.run('cust-sws-1', 'SUPER_WHOLESALE', 'Mega Distributors', 'Zain', 'Malik', 'Zain Malik', 'sws@test.local', '03004444444');

  // Products
  const insertProd = db.prepare(`
    INSERT INTO products (id, name, slug, sku, category_slug, category, description, brand, price, sale_price, wholesale_price, super_wholesale_price, stock, shop_stock, status)
    VALUES (?, ?, ?, ?, 'chargers', 'Chargers', 'Synthetic test product', 'Al-Hamd', ?, ?, ?, ?, ?, ?, ?)
  `);
  insertProd.run('prod-normal', 'Normal Charger', 'normal-charger', 'SKU-NORM', 1000, null, 750, 650, 50, 20, 'active');
  insertProd.run('prod-sale', 'Sale Cable', 'sale-cable', 'SKU-SALE', 2000, 1500, 1200, 1000, 30, 10, 'active');
  insertProd.run('prod-zero', 'Price On Request Item', 'price-on-request', 'SKU-ZERO', 0, null, 0, 0, 10, 5, 'active');
  insertProd.run('prod-oos', 'Out Of Stock Item', 'oos-item', 'SKU-OOS', 500, null, 400, 350, 0, 0, 'active');
  insertProd.run('prod-archived', 'Archived Item', 'archived-item', 'SKU-ARCH', 800, null, 600, 500, 10, 10, 'archived');
  insertProd.run('prod-bulk', 'Bulk Adapter', 'bulk-adapter', 'SKU-BULK', 500, null, 450, 420, 100, 40, 'active');

  // Bulk pricing tier for prod-bulk (10+ qty -> 20% off 500 = Rs. 400)
  db.prepare(`INSERT INTO product_bulk_pricing (id, product_id, min_qty, max_qty, discount_percentage) VALUES (?, ?, ?, ?, ?)`).run('bulk-1', 'prod-bulk', 10, 999999, 20);

  // Promo codes
  const insertPromo = db.prepare(`
    INSERT INTO promotions (
      id, code, description, discount_type, discount_value, maximum_discount, minimum_order_amount,
      start_date, expiry_date, usage_limit, per_customer_limit, is_active, applicable_type,
      customer_restrictions, pos_allowed, online_allowed, used_count
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'all', 'all', ?, ?, ?)
  `);
  insertPromo.run('pr-save10', 'SAVE10', '10% Off', 'percentage', 10, 500, 0, null, '2099-12-31T23:59:59.000Z', 50, 1, 1, 1, 1, 0);
  insertPromo.run('pr-flat200', 'FLAT200', 'Rs 200 Off', 'fixed', 200, null, 1000, null, '2099-12-31T23:59:59.000Z', 50, 2, 1, 1, 1, 0);
  insertPromo.run('pr-expired', 'EXPIRED10', 'Expired', 'percentage', 10, null, 0, null, '2020-01-01T00:00:00.000Z', 50, 1, 1, 1, 1, 0);
  insertPromo.run('pr-usedup', 'USEDUP', 'Used up', 'percentage', 10, null, 0, null, '2099-12-31T23:59:59.000Z', 1, 1, 1, 1, 1, 1);
}
