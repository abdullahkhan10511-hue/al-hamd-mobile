import 'server-only';
import { NextResponse } from 'next/server';
import { OrderWorkflowError } from '@/lib/db/repositories/orders';
import { PAYMENT_LOCK_MESSAGE } from '@/lib/orders/workflow';

/** Maps order workflow errors (payment lock, bad transition, not found) to clear HTTP responses. */
export function orderErrorResponse(err: unknown, fallback = 'Failed to update order.'): NextResponse {
  if (err instanceof OrderWorkflowError) {
    return NextResponse.json({ success: false, error: err.message, code: err.message.startsWith(PAYMENT_LOCK_MESSAGE) ? 'PAYMENT_LOCKED' : undefined }, { status: err.status });
  }
  const msg = err instanceof Error ? err.message : '';
  if (/^Invalid status transition/.test(msg) || /already been cancelled/.test(msg)) {
    return NextResponse.json({ success: false, error: msg }, { status: 409 });
  }
  if (/not found\.?$/i.test(msg)) {
    return NextResponse.json({ success: false, error: msg }, { status: 404 });
  }
  return NextResponse.json({ success: false, error: fallback }, { status: 500 });
}
