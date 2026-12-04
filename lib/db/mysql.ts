import 'server-only';
import mysql, { Pool, PoolConnection, RowDataPacket, ResultSetHeader } from 'mysql2/promise';

let pool: Pool | null = null;
let poolPromise: Promise<Pool> | null = null;
let warnedSqliteInProd = false;

function shouldUseSqliteTestDb(): boolean {
  if (!process.env.LOCAL_SQLITE_TEST_DB) {
    return false;
  }
  if (process.env.NODE_ENV === 'production') {
    if (!warnedSqliteInProd) {
      warnedSqliteInProd = true;
      console.warn(
        '[db] LOCAL_SQLITE_TEST_DB is set while NODE_ENV=production; ignoring it and using MariaDB.'
      );
    }
    return false;
  }
  return true;
}

export function isDbConfigured(): boolean {
  if (shouldUseSqliteTestDb()) {
    return true;
  }
  if (process.env.DATABASE_URL && process.env.DATABASE_URL.startsWith('mysql')) {
    return true;
  }
  return Boolean(
    (process.env.DB_HOST || process.env.MYSQL_HOST || process.env.MYSQLHOST) &&
    (process.env.DB_USER || process.env.MYSQL_USER || process.env.MYSQLUSER) &&
    (process.env.DB_NAME || process.env.MYSQL_DATABASE || process.env.MYSQLDATABASE)
  );
}

export function getDbConfig() {
  if (process.env.DATABASE_URL && process.env.DATABASE_URL.startsWith('mysql')) {
    try {
      const u = new URL(process.env.DATABASE_URL);
      return {
        host: u.hostname || 'localhost',
        port: parseInt(u.port || '3306', 10),
        user: decodeURIComponent(u.username || ''),
        password: decodeURIComponent(u.password || ''),
        database: u.pathname.replace(/^\//, '') || '',
      };
    } catch {
      // fallback to env vars
    }
  }

  return {
    host: process.env.DB_HOST || process.env.MYSQL_HOST || process.env.MYSQLHOST || '',
    port: parseInt(process.env.DB_PORT || process.env.MYSQL_PORT || process.env.MYSQLPORT || '3306', 10),
    user: process.env.DB_USER || process.env.MYSQL_USER || process.env.MYSQLUSER || '',
    password: process.env.DB_PASSWORD || process.env.MYSQL_PASSWORD || process.env.MYSQLPASSWORD || '',
    database: process.env.DB_NAME || process.env.MYSQL_DATABASE || process.env.MYSQLDATABASE || '',
  };
}

function createMariaDbPool(): Pool {
  const config = getDbConfig();
  return mysql.createPool({
    host: config.host,
    port: config.port,
    user: config.user,
    password: config.password,
    database: config.database,
    waitForConnections: true,
    connectionLimit: Number(process.env.DB_CONNECTION_LIMIT) || 10,
    maxIdle: Number(process.env.DB_CONNECTION_LIMIT) || 10,
    idleTimeout: 60000,
    queueLimit: 50,
    connectTimeout: 10000,
    enableKeepAlive: true,
    keepAliveInitialDelay: 10000,
    dateStrings: true,
    supportBigNumbers: true,
    charset: 'utf8mb4',
  });
}

/**
 * Dev/test only: loads the SQLite-backed pool (Node built-in `node:sqlite`, no npm dependency)
 * via a runtime dynamic import that webpack never follows.
 */
async function loadDevSqlitePool(): Promise<Pool> {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('SQLite test DB is not available in production.');
  }
  const pathMod = await import('node:path');
  const urlMod = await import('node:url');
  const targetPath = pathMod.resolve(process.cwd(), 'lib', 'db', ['sqlite', 'TestPool.ts'].join(''));
  const mod = await import(/* webpackIgnore: true */ urlMod.pathToFileURL(targetPath).href);
  const created = await mod.createSqliteTestPool(
    pathMod.resolve(process.cwd(), process.env.LOCAL_SQLITE_TEST_DB!)
  );
  pool = created.pool;
  return pool!;
}

async function getPoolAsync(): Promise<Pool> {
  if (!isDbConfigured()) {
    throw new Error(
      'MySQL database is not configured. Please define DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, and DB_NAME in your environment variables (.env).'
    );
  }

  if (pool) {
    return pool;
  }

  // `process.env.NODE_ENV` is inlined at build time, so this whole branch (and the
  // dev-only SQLite loader) is dead-code-eliminated from production bundles.
  if (process.env.NODE_ENV !== 'production' && shouldUseSqliteTestDb()) {
    if (!poolPromise) {
      poolPromise = loadDevSqlitePool();
    }
    return poolPromise;
  }

  pool = createMariaDbPool();
  return pool;
}

export function getPool(): Pool {
  if (!isDbConfigured()) {
    throw new Error(
      'MySQL database is not configured. Please define DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, and DB_NAME in your environment variables (.env).'
    );
  }

  if (!pool) {
    if (shouldUseSqliteTestDb()) {
      throw new Error('SQLite test pool must be initialized asynchronously via query/execute/withTransaction.');
    }
    pool = createMariaDbPool();
  }

  return pool;
}

/**
 * Execute a parameterized SELECT query against MySQL.
 */
export async function query<T = RowDataPacket[]>(sql: string, params: any[] = []): Promise<T> {
  const p = await getPoolAsync();
  const [rows] = await p.query(sql, params);
  return rows as unknown as T;
}

/**
 * Execute an INSERT, UPDATE, or DELETE statement against MySQL.
 */
export async function execute(sql: string, params: any[] = []): Promise<ResultSetHeader> {
  const p = await getPoolAsync();
  const [result] = await p.execute(sql, params);
  return result as ResultSetHeader;
}

/**
 * Run a unit of work inside an isolated MySQL transaction.
 * Automatically commits on success and rolls back on error.
 */
export async function withTransaction<T>(
  callback: (connection: PoolConnection) => Promise<T>
): Promise<T> {
  const p = await getPoolAsync();
  const connection = await p.getConnection();
  await connection.beginTransaction();

  try {
    const result = await callback(connection);
    await connection.commit();
    return result;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

/**
 * Tests connection to MySQL database.
 */
export async function testConnection(): Promise<{ connected: boolean; error?: string }> {
  if (!isDbConfigured()) {
    return {
      connected: false,
      error: 'Database environment variables are missing (DB_HOST, DB_USER, DB_NAME).',
    };
  }

  try {
    const p = await getPoolAsync();
    const connection = await p.getConnection();
    try {
      await connection.ping();
    } finally {
      connection.release();
    }
    return { connected: true };
  } catch (err: any) {
    return {
      connected: false,
      error: err?.message || 'Failed to connect to MySQL database.',
    };
  }
}

/**
 * Sets or overrides the connection pool (strictly for testing).
 * Forbidden in production unless ALLOW_TEST_POOL=1 is explicitly enabled.
 */
export function setPool(newPool: any): void {
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_TEST_POOL !== '1') {
    throw new Error('setPool() is forbidden in production unless ALLOW_TEST_POOL=1 is explicitly set.');
  }
  pool = newPool;
  poolPromise = null;
}

export async function closePool(): Promise<void> {
  if (pool) {
    await pool.end();
    pool = null;
  }
  poolPromise = null;
}

/**
 * Coerces a LIMIT/OFFSET value to a safe non-negative integer.
 * mysql2 `query()` inlines parameters client-side, so NaN, negatives or decimals would
 * produce `LIMIT NaN` / `LIMIT -1` / `LIMIT 2.5`, which MariaDB rejects (SQLite accepts them).
 */
export function toSqlInt(value: unknown, fallback: number, max = 10000, min = 1): number {
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}
