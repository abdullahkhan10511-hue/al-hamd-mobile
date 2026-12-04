import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/db/requireAdmin';
import { isDbConfigured } from '@/lib/db/mysql';
import { getAdminDashboardSummaryFromDb } from '@/lib/db/repositories/dashboard';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(request: NextRequest) {
  try {
    const auth = await requireAdmin(request, [
      'dashboard.view',
      'orders.view',
      'products.view',
      'inventory.view',
      'customers.view',
      'inquiries.view',
    ]);
    if (!auth.ok) return auth.response;

    if (!isDbConfigured()) {
      return NextResponse.json(
        { success: false, error: 'Database is not configured.' },
        { status: 503, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const { searchParams } = new URL(request.url);
    const forceFresh =
      searchParams.get('refresh') === '1' ||
      searchParams.get('fresh') === 'true';

    const summary = await getAdminDashboardSummaryFromDb(forceFresh);

    return NextResponse.json(
      { success: true, summary },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    console.error('[GET /api/admin/dashboard] Error:', err);
    return NextResponse.json(
      { success: false, error: 'Failed to load dashboard summary.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}

