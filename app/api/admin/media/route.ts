import { NextRequest, NextResponse } from 'next/server';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { requireAdmin } from '@/lib/db/requireAdmin';
import { getUploadsRootDir, sanitizeFolderName, sanitizeFileName } from '@/lib/mediaStorage';
import {
  DiskMediaItem,
  ALLOWED_MEDIA_IMAGE_EXTS,
  ALLOWED_MEDIA_VIDEO_EXTS,
  resolveSafeUploadsSubpath,
  scanSafeUploadsDir,
} from '@/lib/security/mediaSafety';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const MAX_MEDIA_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

export async function GET(request: NextRequest) {
  try {
    const auth = await requireAdmin(request, ['products.view', 'content.homepage', 'settings.view']);
    if (!auth.ok) return auth.response;

    const rootDir = getUploadsRootDir();
    const { searchParams } = new URL(request.url);
    const requestedFolder = searchParams.get('folder') || searchParams.get('path');

    let scanRoot = rootDir;
    let prefix = '';
    if (requestedFolder) {
      const checked = resolveSafeUploadsSubpath(rootDir, requestedFolder);
      if (!checked.ok) {
        return NextResponse.json(
          { success: false, error: checked.reason },
          { status: 400, headers: { 'Cache-Control': 'no-store' } }
        );
      }
      scanRoot = checked.fullPath;
      prefix = checked.normalizedRel;
    }

    const items: DiskMediaItem[] = [];
    scanSafeUploadsDir(rootDir, scanRoot, prefix, items);
    items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    return NextResponse.json(
      { success: true, items, total: items.length },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    console.error('[GET /api/admin/media] Error:', err);
    return NextResponse.json(
      { success: false, error: 'Failed to scan media library.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireAdmin(request, ['products.manage', 'content.homepage', 'settings.manage']);
    if (!auth.ok) return auth.response;

    const formData = await request.formData();
    const file = formData.get('file');
    if (!(file instanceof File)) {
      return NextResponse.json(
        { success: false, error: 'Missing file in upload payload.' },
        { status: 400, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    if (file.size <= 0 || file.size > MAX_MEDIA_UPLOAD_BYTES) {
      return NextResponse.json(
        { success: false, error: 'File size must be between 1 byte and 10 MB.' },
        { status: 400, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const rawFolder = typeof formData.get('folder') === 'string' ? String(formData.get('folder')) : 'general';
    if (rawFolder.includes('..') || path.isAbsolute(rawFolder) || rawFolder.startsWith('/')) {
      return NextResponse.json(
        { success: false, error: 'Invalid upload folder path.' },
        { status: 400, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const ext = path.extname(file.name).toLowerCase();
    if (!ALLOWED_MEDIA_IMAGE_EXTS.has(ext) && !ALLOWED_MEDIA_VIDEO_EXTS.has(ext)) {
      return NextResponse.json(
        { success: false, error: 'Unsupported media file type.' },
        { status: 400, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const rootDir = getUploadsRootDir();
    fs.mkdirSync(rootDir, { recursive: true });

    const safeFolder = sanitizeFolderName(rawFolder);
    const uniquePrefix = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
    const safeFileName = `${uniquePrefix}-${sanitizeFileName(file.name)}`;
    const checked = resolveSafeUploadsSubpath(rootDir, `${safeFolder}/${safeFileName}`);
    if (!checked.ok) {
      return NextResponse.json(
        { success: false, error: checked.reason },
        { status: 400, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const targetDir = path.dirname(checked.fullPath);
    fs.mkdirSync(targetDir, { recursive: true });

    const buffer = Buffer.from(await file.arrayBuffer());
    // wx flag guarantees we NEVER overwrite an existing file on disk
    await fs.promises.writeFile(checked.fullPath, buffer, { flag: 'wx' });
    const stat = await fs.promises.stat(checked.fullPath);

    const item: DiskMediaItem = {
      id: checked.normalizedRel,
      name: safeFileName,
      url: `/uploads/${checked.normalizedRel}`,
      folder: safeFolder,
      type: ALLOWED_MEDIA_VIDEO_EXTS.has(ext) ? 'video' : 'image',
      size: stat.size,
      createdAt: stat.mtime.toISOString(),
    };

    return NextResponse.json(
      { success: true, item },
      { status: 201, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err: any) {
    if (err?.code === 'EEXIST') {
      return NextResponse.json(
        { success: false, error: 'File already exists; overwriting is disabled.' },
        { status: 409, headers: { 'Cache-Control': 'no-store' } }
      );
    }
    console.error('[POST /api/admin/media] Error:', err);
    return NextResponse.json(
      { success: false, error: 'Failed to upload media file.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}

function methodDisabled() {
  return NextResponse.json(
    { success: false, error: 'Deleting, renaming, or overwriting media files on disk is disabled for safety.' },
    { status: 405, headers: { 'Cache-Control': 'no-store' } }
  );
}

export async function DELETE() {
  return methodDisabled();
}

export async function PUT() {
  return methodDisabled();
}

export async function PATCH() {
  return methodDisabled();
}
