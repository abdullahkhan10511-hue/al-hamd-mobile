import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getDataDir, writeAtomicJsonFile } from '../../lib/storage/dataDir';

describe('DATA_DIR test-safety guard (unit)', () => {
  const origDataDir = process.env.DATA_DIR;
  const origSqlite = process.env.LOCAL_SQLITE_TEST_DB;

  afterEach(() => {
    if (origDataDir === undefined) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = origDataDir;
    if (origSqlite === undefined) delete process.env.LOCAL_SQLITE_TEST_DB;
    else process.env.LOCAL_SQLITE_TEST_DB = origSqlite;
  });

  it('fails fast in test mode when DATA_DIR is unset', () => {
    process.env.LOCAL_SQLITE_TEST_DB = '.tmp/local-test.db';
    delete process.env.DATA_DIR;
    assert.throws(() => getDataDir(), /Refusing to use repo data\//);
  });

  it('fails fast in test mode when DATA_DIR points to repo data/', () => {
    process.env.LOCAL_SQLITE_TEST_DB = '.tmp/local-test.db';
    process.env.DATA_DIR = path.resolve(process.cwd(), 'data');
    assert.throws(() => getDataDir(), /Refusing to point DATA_DIR/);
  });

  it('refuses writeAtomicJsonFile into repo data/ during tests', () => {
    process.env.LOCAL_SQLITE_TEST_DB = '.tmp/local-test.db';
    const target = path.resolve(process.cwd(), 'data', 'should-never-write.json');
    assert.throws(() => writeAtomicJsonFile(target, { bad: true }), /Refusing to write to repo data\//);
    assert.equal(fs.existsSync(target), false);
  });

  it('allows temp DATA_DIR outside repo data/ during tests', () => {
    process.env.LOCAL_SQLITE_TEST_DB = '.tmp/local-test.db';
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'alhamd-datadir-guard-'));
    try {
      process.env.DATA_DIR = tmp;
      assert.equal(getDataDir(), path.resolve(tmp));
      const out = path.join(tmp, 'probe.json');
      writeAtomicJsonFile(out, { ok: true });
      assert.equal(JSON.parse(fs.readFileSync(out, 'utf8')).ok, true);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

