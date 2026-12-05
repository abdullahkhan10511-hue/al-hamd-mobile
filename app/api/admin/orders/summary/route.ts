import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/db/requireAdmin';
import { isDbConfigured } from '@/lib/db/mysql';
import { getOrderTabCountsFromDb, autoCancelUnverifiedPaymentsInDb } from '@/lib/db/repositories/orders';
import { readPersistentPaymentConfig } from '@/lib/db/paymentMethodsStorage';

export const dynamic = 'force-dynamic';

/** Orders tab counts (sidebar badge + dashboard tile). Also runs the optional auto-cancel sweep (default OFF). */
export async function GET(request: NextRequest) {
  const auth = await requireAdmin(request, ['orders.view', 'orders.manage', 'orders.process']);
  if (!auth.ok) return auth.response;
  if (!isDbConfigured()) {
    return NextResponse.json({ success: false, error: 'Database is not configured.' }, { status: 503 });
  }
  try {
    const hours = Number(readPersistentPaymentConfig().security?.autoCancelUnverifiedHours || 0);
    let autoCancelled: string[] = [];
    if (hours > 0) {
      autoCancelled = await autoCancelUnverifiedPaymentsInDb(hours).catch(() => []);
    }
    const counts = await getOrderTabCountsFromDb();
    return NextResponse.json(
      { success: true, counts, autoCancelHours: hours > 0 ? hours : 0, autoCancelled },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json({ success: false, error: 'Failed to load order counts.' }, { status: 500 });
  }
}
