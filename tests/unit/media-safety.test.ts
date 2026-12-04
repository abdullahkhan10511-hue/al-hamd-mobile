import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolveSafeUploadsSubpath, scanSafeUploadsDir, DiskMediaItem } from '../../lib/security/mediaSafety';

describe('Media library safety', () => {
  it('lists only files inside uploads root and skips blocked dirs and symlinks', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'media-safety-'));
    const root = path.join(tmp, 'uploads');
    const outside = path.join(tmp, 'outside');
    fs.mkdirSync(path.join(root, 'general'), { recursive: true });
    fs.mkdirSync(path.join(root, '_security_backups'), { recursive: true });
    fs.mkdirSync(path.join(root, 'data'), { recursive: true });
    fs.mkdirSync(outside, { recursive: true });
    fs.writeFileSync(path.join(root, 'general', 'ok.png'), 'x');
    fs.writeFileSync(path.join(root, '_security_backups', 'secret.png'), 'x');
    fs.writeFileSync(path.join(root, 'data', 'db.png'), 'x');
    fs.writeFileSync(path.join(outside, 'leak.png'), 'x');
    let symlinkMade = false;
    try {
      fs.symlinkSync(outside, path.join(root, 'link'), 'junction');
      symlinkMade = true;
    } catch {
      // symlink creation may be unavailable on some systems
    }

    const items: DiskMediaItem[] = [];
    scanSafeUploadsDir(root, root, '', items);
    assert.deepEqual(items.map((i) => i.id), ['general/ok.png']);
    if (symlinkMade) {
      assert.equal(resolveSafeUploadsSubpath(root, 'link/leak.png').ok, false);
    }
    assert.equal(resolveSafeUploadsSubpath(root, '..\\outside\\leak.png').ok, false);
    assert.equal(resolveSafeUploadsSubpath(root, path.join(outside, 'leak.png')).ok, false);

    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it('media API route never deletes, renames or overwrites files on disk', () => {
    const src = fs.readFileSync(path.resolve('app/api/admin/media/route.ts'), 'utf8');
    for (const forbidden of ['unlink', 'rmSync', '.rm(', 'rename', 'rmdir', 'copyFile']) {
      assert.equal(src.includes(forbidden), false, `route must not use ${forbidden}`);
    }
    assert.match(src, /flag: 'wx'/);
    assert.match(src, /export async function DELETE\(\)\s*\{\s*return methodDisabled\(\);/);
  });
});
