import { NextResponse } from 'next/server';
import { readValidPublicAnnouncements } from '@/lib/db/announcementsStorage';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET() {
  try {
    const rawItems = await readValidPublicAnnouncements();
    const items = rawItems.filter((a) => a.active !== false);

    return NextResponse.json(
      { success: true, items, count: items.length },
      {
        headers: {
          'Cache-Control': 'no-cache, no-store, must-revalidate, max-age=0',
        },
      }
    );
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to read announcements.' },
      { status: 500 }
    );
  }
}
