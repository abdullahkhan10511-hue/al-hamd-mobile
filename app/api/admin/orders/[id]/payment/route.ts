import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/db/requireAdmin';
import { isDbConfigured } from '@/lib/db/mysql';
import { assertSameOrigin, createCsrfForbiddenResponse } from '@/lib/security/csrf';
import { verifyOrderPaymentInDb, rejectOrderPaymentInDb } from '@/lib/db/repositories/orders';
import { orderErrorResponse } from '@/lib/orders/apiErrors';

export const dynamic = 'force-dynamic';

/** POST { action: 'verify', note? } | { action: 'reject', reason } */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const csrf = assertSameOrigin(request);
    if (!csrf.ok) return createCsrfForbiddenResponse(csrf.reason);
    const auth = await requireAdmin(request, ['orders.process', 'orders.manage']);
    if (!auth.ok) return auth.response;

    const { id } = await params;
    if (!id || id.length > 100) {
      return NextResponse.json({ success: false, error: 'Invalid order ID.' }, { status: 400 });
    }
    let body: any;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ success: false, error: 'Invalid request payload.' }, { status: 400 });
    }
    if (!isDbConfigured()) {
      return NextResponse.json({ success: false, error: 'Database is not configured.' }, { status: 503 });
    }

    if (body?.action === 'verify') {
      const note = typeof body.note === 'string' ? body.note.trim().slice(0, 500) : undefined;
      const order = await verifyOrderPaymentInDb(id, auth.session.email, note || undefined);
      return NextResponse.json({ success: true, order });
    }
    if (body?.action === 'reject') {
      const order = await rejectOrderPaymentInDb(id, auth.session.email, typeof body.reason === 'string' ? body.reason : '');
      return NextResponse.json({ success: true, order });
    }
    return NextResponse.json({ success: false, error: 'Unknown action.' }, { status: 400 });
  } catch (err) {
    return orderErrorResponse(err, 'Failed to update payment.');
  }
}
