import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/db/requireAdmin';
import { isDbConfigured } from '@/lib/db/mysql';
import { getOrderByIdFromDb } from '@/lib/db/repositories/orders';
import { readPaymentProof, isValidProofFileName } from '@/lib/payments/paymentProofStorage';

export const dynamic = 'force-dynamic';

/** Payment screenshot for one order. Logged-in admins with orders permission only; never cached publicly. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin(request, ['orders.view', 'orders.manage', 'orders.process']);
  if (!auth.ok) return auth.response;

  const { id } = await params;
  if (!id || id.length > 100 || !isDbConfigured()) {
    return new NextResponse('Not found', { status: 404 });
  }
  const order = await getOrderByIdFromDb(id);
  const fileName = order?.paymentVerification?.proofFile;
  if (!order || !isValidProofFileName(fileName)) {
    return new NextResponse('Not found', { status: 404 });
  }
  const buf = await readPaymentProof(fileName);
  if (!buf) return new NextResponse('Not found', { status: 404 });

  return new NextResponse(new Uint8Array(buf), {
    status: 200,
    headers: {
      'Content-Type': 'image/webp',
      'Content-Length': String(buf.length),
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Disposition': `inline; filename="payment-${order.id.replace(/[^A-Za-z0-9_-]/g, '_')}.webp"`,
      'Content-Security-Policy': "default-src 'none'; sandbox",
    },
  });
}
