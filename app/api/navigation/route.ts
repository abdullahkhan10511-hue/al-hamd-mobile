import { NextRequest, NextResponse } from 'next/server';
import { readPersistentNavigation } from '@/lib/db/navigationStorage';
import { getPublicCacheHeaders } from '@/lib/cacheControl';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(request: NextRequest) {
  try {
    // All items WITH their visible flag: the storefront hides visible=false items itself
    // (lib/navigation/headerNav.ts). Returning only visible items let browser copies lose hidden
    // entries, and a page whose menu entry is hidden could reappear as an automatic page link.
    const items = readPersistentNavigation();

    return NextResponse.json(
      { success: true, items, count: items.length },
      {
        headers: getPublicCacheHeaders(request, { fresh: true }),
      }
    );
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to read navigation items.' },
      { status: 500 }
    );
  }
}
