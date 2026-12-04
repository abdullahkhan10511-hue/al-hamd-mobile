import fs from 'node:fs';
import path from 'node:path';

export async function createSqliteTestPool(dbFilePath: string) {
  const sqliteModuleName = 'node:sqlite';
  const { DatabaseSync } = (await import(/* webpackIgnore: true */ sqliteModuleName)) as unknown as {
    DatabaseSync: new (p: string) => any;
  };

  if (dbFilePath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbFilePath), { recursive: true });
  }
  const db = new DatabaseSync(dbFilePath);

  let txLock: Promise<void> = Promise.resolve();

  function translateSql(rawSql: string, rawParams: any[] = []) {
    const s = rawSql
      .replace(/`/g, '"')
      .replace(/\s+FOR\s+UPDATE\b/gi, '')
      .replace(/\bNOW\(\)/gi, "datetime('now')")
      .replace(/\bCURRENT_TIMESTAMP\(\)/gi, "datetime('now')")
      .replace(/\bDATABASE\(\)/gi, "'alhamd_test'");

    const p = rawParams.map((v) => {
      if (v === undefined) return null;
      if (typeof v === 'boolean') return v ? 1 : 0;
      return v;
    });
    return { sql: s, params: p };
  }

  function runSql(rawSql: string, rawParams: any[] = []) {
    const { sql, params } = translateSql(rawSql, rawParams);

    if (/SHOW\s+COLUMNS\s+FROM\s+products\s+LIKE\s+'shop_stock'/i.test(sql)) {
      return [[{ Field: 'shop_stock' }], []];
    }
    if (/INFORMATION_SCHEMA\.TABLES/i.test(sql)) {
      return [[{ 1: 1 }], []];
    }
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
    if (/\brate_limits\b/i.test(sql)) {
      if (/^\s*SELECT\b/i.test(sql)) {
        return [[{ count: 1, reset_at: Date.now() + 60000 }], []];
      }
      return [{ affectedRows: 1, insertId: 0 }, []];
    }

    const stmt = db.prepare(sql);
    const upper = sql.trim().toUpperCase();
    if (upper.startsWith('SELECT') || upper.startsWith('PRAGMA') || upper.startsWith('WITH')) {
      return [stmt.all(...params), []];
    }
    const info = stmt.run(...params);
    return [{ affectedRows: Number(info.changes ?? 0), insertId: Number(info.lastInsertRowid ?? 0) }, []];
  }

  const pool = {
    async query(sql: string, params: any[] = []) {
      return runSql(sql, params);
    },
    async execute(sql: string, params: any[] = []) {
      return runSql(sql, params);
    },
    async getConnection() {
      let releasePrev!: () => void;
      const prev = txLock;
      txLock = new Promise<void>((resolve) => {
        releasePrev = resolve;
      });
      await prev;
      return {
        async query(sql: string, params: any[] = []) {
          return runSql(sql, params);
        },
        async execute(sql: string, params: any[] = []) {
          return runSql(sql, params);
        },
        async beginTransaction() {
          db.exec('BEGIN IMMEDIATE');
        },
        async commit() {
          db.exec('COMMIT');
        },
        async rollback() {
          try {
            db.exec('ROLLBACK');
          } catch {
            // ignore
          }
        },
        async ping() {
          return true;
        },
        release() {
          releasePrev();
        },
      };
    },
    async end() {
      db.close();
    },
  };

  return { db, pool };
}

