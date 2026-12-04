import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/db/requireAdmin';
import { assertSameOrigin, createCsrfForbiddenResponse } from '@/lib/security/csrf';
import { execute, isDbConfigured } from '@/lib/db/mysql';
import { getCustomerByIdFromDb } from '@/lib/db/repositories/customers';
import { getAllOrdersFromDb } from '@/lib/db/repositories/orders';
import { logActivity } from '@/lib/db/repositories/activity';
import { serverCache } from '@/lib/cache/memoryCache';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const ALLOWED_STATUSES = new Set(['active', 'suspended', 'deactivated', 'inactive']);

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAdmin(request, ['customers.view', 'customers.manage', 'orders.view']);
    if (!auth.ok) return auth.response;

    if (!isDbConfigured()) {
      return NextResponse.json({ success: false, error: 'Database is not configured.' }, { status: 503 });
    }

    const { id } = await params;
    const customer = await getCustomerByIdFromDb(id);
    if (!customer) {
      return NextResponse.json({ success: false, error: 'Customer not found.' }, { status: 404 });
    }

    const allOrders = await getAllOrdersFromDb({ customerId: id });
    const emailLower = customer.email?.toLowerCase().trim();
    const matched = emailLower
      ? await (async () => {
          const byAll = await getAllOrdersFromDb({});
          return byAll.filter(
            (o) =>
              o.customer?.id === id ||
              (o.customer?.email && o.customer.email.toLowerCase().trim() === emailLower)
          );
        })()
      : allOrders;

    return NextResponse.json(
      { success: true, orders: matched },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    console.error('[GET /api/admin/customers/[id]] Error:', err);
    return NextResponse.json({ success: false, error: 'Failed to load customer orders.' }, { status: 500 });
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const csrf = assertSameOrigin(request);
    if (!csrf.ok) return createCsrfForbiddenResponse(csrf.reason);

    const auth = await requireAdmin(request, ['customers.manage']);
    if (!auth.ok) return auth.response;

    if (!isDbConfigured()) {
      return NextResponse.json({ success: false, error: 'Database is not configured.' }, { status: 503 });
    }

    const { id } = await params;
    const body = await request.json();
    const status = typeof body?.status === 'string' ? body.status.trim().toLowerCase() : '';
    if (!ALLOWED_STATUSES.has(status)) {
      return NextResponse.json({ success: false, error: 'Invalid customer status.' }, { status: 400 });
    }

    const existing = await getCustomerByIdFromDb(id);
    if (!existing) {
      return NextResponse.json({ success: false, error: 'Customer not found.' }, { status: 404 });
    }

    await execute('UPDATE customers SET status = ?, updated_at = NOW() WHERE id = ?', [status, id]);
    await logActivity({
      adminEmail: auth.session.email,
      action: 'Updated Customer Status',
      target: id,
      details: `Customer status changed to ${status}`,
    });
    serverCache.invalidate('admin:dashboard');

    return NextResponse.json({ success: true, status }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('[PATCH /api/admin/customers/[id]] Error:', err);
    return NextResponse.json({ success: false, error: 'Failed to update customer status.' }, { status: 500 });
  }
}

