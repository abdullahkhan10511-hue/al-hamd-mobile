import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  getAvailabilityDisplay,
  isProductAvailableForOnlineOrder,
} from '../../lib/catalog/availability';
import {
  resolveSafeUploadsSubpath,
  scanSafeUploadsDir,
  DiskMediaItem,
} from '../../lib/security/mediaSafety';

test('Item 8: Zero-stock active product shows as In Stock and is orderable by default', () => {
  const zeroStockProduct = { status: 'active', isActive: true, stock: 0, inStock: false };
  const disp = getAvailabilityDisplay(zeroStockProduct);
  assert.equal(disp.available, true);
  assert.equal(disp.inStock, true);
  assert.equal(disp.isOutOfStock, false);
  assert.equal(disp.schemaUrl, 'https://schema.org/InStock');
  assert.match(disp.label, /In Stock/i);
  assert.equal(isProductAvailableForOnlineOrder(zeroStockProduct), true);
});

test('Item 8: Inactive or hidden product is NOT orderable even when allowZeroStock is true', () => {
  assert.equal(
    isProductAvailableForOnlineOrder({ status: 'inactive', isActive: true, stock: 10 }),
    false
  );
  assert.equal(
    isProductAvailableForOnlineOrder({ status: 'active', isActive: false, stock: 10 }),
    false
  );
  const disp = getAvailabilityDisplay({ status: 'hidden', stock: 5 });
  assert.equal(disp.available, false);
  assert.equal(disp.isOutOfStock, true);
  assert.equal(disp.schemaUrl, 'https://schema.org/OutOfStock');
});

test('Item 5: Media safety blocks path traversal, absolute paths, and forbidden directories', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'alhamd-media-test-'));
  try {
    fs.mkdirSync(path.join(tmpRoot, 'general'), { recursive: true });
    fs.mkdirSync(path.join(tmpRoot, '_security_backups'), { recursive: true });
    fs.mkdirSync(path.join(tmpRoot, 'data'), { recursive: true });
    fs.writeFileSync(path.join(tmpRoot, 'general', 'ok.png'), 'png');
    fs.writeFileSync(path.join(tmpRoot, '_security_backups', 'secret.png'), 'png');
    fs.writeFileSync(path.join(tmpRoot, 'data', 'db.png'), 'png');

    // Path traversal & absolute paths blocked
    assert.equal(resolveSafeUploadsSubpath(tmpRoot, '../etc/passwd').ok, false);
    assert.equal(resolveSafeUploadsSubpath(tmpRoot, 'general/../../secret.png').ok, false);
    assert.equal(resolveSafeUploadsSubpath(tmpRoot, '/etc/passwd').ok, false);
    assert.equal(resolveSafeUploadsSubpath(tmpRoot, 'C:\\Windows\\System32').ok, false);
    assert.equal(resolveSafeUploadsSubpath(tmpRoot, '_security_backups/secret.png').ok, false);
    assert.equal(resolveSafeUploadsSubpath(tmpRoot, 'data/db.png').ok, false);

    // Valid relative path allowed
    const valid = resolveSafeUploadsSubpath(tmpRoot, 'general/ok.png');
    assert.equal(valid.ok, true);

    // Symlink escaping uploads root blocked
    const outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alhamd-outside-'));
    fs.writeFileSync(path.join(outsideDir, 'leak.png'), 'png');
    const symlinkPath = path.join(tmpRoot, 'escape-link');
    let symlinkCreated = false;
    try {
      fs.symlinkSync(outsideDir, symlinkPath, 'junction');
      symlinkCreated = true;
    } catch {
      // On Windows without Developer Mode, symlinkSync may require elevation; skip symlink assertion if EPERM
    }
    if (symlinkCreated) {
      assert.equal(resolveSafeUploadsSubpath(tmpRoot, 'escape-link/leak.png').ok, false);
    }

    // Scan only lists files inside uploads/general, never _security_backups, data, or symlinks
    const scanned: DiskMediaItem[] = [];
    scanSafeUploadsDir(tmpRoot, tmpRoot, '', scanned);
    const urls = scanned.map((i) => i.url);
    assert.deepEqual(urls, ['/uploads/general/ok.png']);

    fs.rmSync(outsideDir, { recursive: true, force: true });
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('Item 1: Production NODE_ENV ignores LOCAL_SQLITE_TEST_DB and warns', async () => {
  const prevNodeEnv = process.env.NODE_ENV;
  const prevSqlite = process.env.LOCAL_SQLITE_TEST_DB;
  const prevDbHost = process.env.DB_HOST;
  const prevDbUrl = process.env.DATABASE_URL;
  const prevMysqlHost = process.env.MYSQL_HOST;
  try {
    (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
    process.env.LOCAL_SQLITE_TEST_DB = '.tmp/local-test.db';
    delete process.env.DB_HOST;
    delete process.env.DATABASE_URL;
    delete process.env.MYSQL_HOST;

    const warnings: string[] = [];
    const origWarn = console.warn;
    console.warn = (...args: unknown[]) => {
      warnings.push(args.map(String).join(' '));
    };
    try {
      const { isDbConfigured } = await import('../../lib/db/mysql');
      assert.equal(isDbConfigured(), false);
      assert.ok(
        warnings.some((w) => w.includes('LOCAL_SQLITE_TEST_DB') && w.includes('production')),
        'Expected warning when LOCAL_SQLITE_TEST_DB is set in production'
      );
    } finally {
      console.warn = origWarn;
    }
  } finally {
    (process.env as Record<string, string | undefined>).NODE_ENV = prevNodeEnv;
    if (prevSqlite === undefined) delete process.env.LOCAL_SQLITE_TEST_DB;
    else process.env.LOCAL_SQLITE_TEST_DB = prevSqlite;
    if (prevDbHost !== undefined) process.env.DB_HOST = prevDbHost;
    if (prevDbUrl !== undefined) process.env.DATABASE_URL = prevDbUrl;
    if (prevMysqlHost !== undefined) process.env.MYSQL_HOST = prevMysqlHost;
  }
});

