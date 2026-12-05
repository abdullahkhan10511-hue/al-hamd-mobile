import fs from 'node:fs';
import path from 'node:path';

export const BLOCKED_MEDIA_DIRS = new Set([
  '_security_backups',
  'data',
  '.git',
  'node_modules',
  '.next',
  // Private customer payment screenshots: only served to admins via /api/admin/orders/[id]/payment-proof
  'payment-proofs',
]);

export const ALLOWED_MEDIA_IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.ico', '.svg']);
export const ALLOWED_MEDIA_VIDEO_EXTS = new Set(['.mp4', '.webm']);

export interface SafeMediaPathResult {
  ok: true;
  fullPath: string;
  normalizedRel: string;
}

export interface SafeMediaPathError {
  ok: false;
  reason: string;
}

/**
 * Validates that a relative media path is strictly inside `rootDir` with no traversal,
 * absolute paths, blocked directory names, or symlinks escaping `rootDir`.
 */
export function resolveSafeUploadsSubpath(
  rootDir: string,
  rawRelPath: string
): SafeMediaPathResult | SafeMediaPathError {
  if (typeof rawRelPath !== 'string') {
    return { ok: false, reason: 'Invalid media path.' };
  }
  const trimmed = rawRelPath.trim();
  if (!trimmed || trimmed.includes('\0')) {
    return { ok: false, reason: 'Empty or malformed media path.' };
  }
  if (path.isAbsolute(trimmed) || trimmed.startsWith('/') || trimmed.startsWith('\\') || /^[a-zA-Z]:/.test(trimmed)) {
    return { ok: false, reason: 'Absolute paths are not allowed.' };
  }

  const segments = trimmed.split(/[/\\]+/).filter(Boolean);
  if (segments.length === 0) {
    return { ok: false, reason: 'Empty media path.' };
  }

  for (const seg of segments) {
    if (seg === '.' || seg === '..' || seg.includes('..')) {
      return { ok: false, reason: 'Path traversal is not allowed.' };
    }
    if (BLOCKED_MEDIA_DIRS.has(seg.toLowerCase()) || seg.startsWith('.')) {
      return { ok: false, reason: `Directory "${seg}" is forbidden.` };
    }
  }

  const resolvedRoot = path.resolve(rootDir);
  const candidate = path.resolve(resolvedRoot, ...segments);
  if (candidate !== resolvedRoot && !candidate.startsWith(resolvedRoot + path.sep)) {
    return { ok: false, reason: 'Resolved path escapes uploads root.' };
  }

  // Check realpath on existing prefixes to block symlinks pointing outside uploads root
  let rootReal = resolvedRoot;
  if (fs.existsSync(resolvedRoot)) {
    rootReal = fs.realpathSync(resolvedRoot);
  }

  let checkPath = resolvedRoot;
  for (const seg of segments) {
    checkPath = path.join(checkPath, seg);
    if (fs.existsSync(checkPath)) {
      const lstat = fs.lstatSync(checkPath);
      if (lstat.isSymbolicLink()) {
        return { ok: false, reason: 'Symlinks are not allowed inside uploads.' };
      }
      const real = fs.realpathSync(checkPath);
      if (real !== rootReal && !real.startsWith(rootReal + path.sep)) {
        return { ok: false, reason: 'Symlink target escapes uploads root.' };
      }
    }
  }

  return {
    ok: true,
    fullPath: candidate,
    normalizedRel: segments.join('/'),
  };
}

export interface DiskMediaItem {
  id: string;
  name: string;
  url: string;
  folder: string;
  type: 'image' | 'video';
  size: number;
  createdAt: string;
}

/**
 * Recursively scans `currentDir` strictly within `rootDir`, skipping symlinks and blocked directories.
 */
export function scanSafeUploadsDir(
  rootDir: string,
  currentDir: string,
  relPrefix: string,
  out: DiskMediaItem[],
  maxItems = 500
): void {
  if (!fs.existsSync(currentDir)) return;
  const rootReal = fs.realpathSync(rootDir);
  const currentReal = fs.realpathSync(currentDir);
  if (currentReal !== rootReal && !currentReal.startsWith(rootReal + path.sep)) {
    return;
  }

  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  for (const entry of entries) {
    if (out.length >= maxItems) break;
    if (entry.isSymbolicLink()) continue;
    if (BLOCKED_MEDIA_DIRS.has(entry.name.toLowerCase()) || entry.name.startsWith('.')) {
      continue;
    }

    const full = path.join(currentDir, entry.name);
    const lstat = fs.lstatSync(full);
    if (lstat.isSymbolicLink()) continue;

    const real = fs.realpathSync(full);
    if (real !== rootReal && !real.startsWith(rootReal + path.sep)) {
      continue;
    }

    const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      scanSafeUploadsDir(rootDir, full, rel, out, maxItems);
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (!ALLOWED_MEDIA_IMAGE_EXTS.has(ext) && !ALLOWED_MEDIA_VIDEO_EXTS.has(ext)) continue;
      out.push({
        id: rel,
        name: entry.name,
        url: `/uploads/${rel}`,
        folder: relPrefix || 'root',
        type: ALLOWED_MEDIA_VIDEO_EXTS.has(ext) ? 'video' : 'image',
        size: lstat.size,
        createdAt: lstat.mtime.toISOString(),
      });
    }
  }
}

