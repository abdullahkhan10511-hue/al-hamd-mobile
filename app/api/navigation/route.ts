import { NextRequest, NextResponse } from 'next/server';
import { readPersistentNavigation } from '@/lib/db/navigationStorage';
import { getPublicCacheHeaders } from '@/lib/cacheControl';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(request: NextRequest) {
  try {
    const rawItems = readPersistentNavigation();
    const items = rawItems.filter((n) => n.visible !== false);

    return NextResponse.json(
      { success: true, items, count: items.length },
      {
        headers: getPublicCacheHeaders(request),
      }
    );
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to read navigation items.' },
      { status: 500 }
    );
  }
}
