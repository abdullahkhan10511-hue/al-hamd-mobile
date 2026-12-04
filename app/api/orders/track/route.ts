import { NextRequest, NextResponse } from 'next/server';
import { isDbConfigured } from '@/lib/db/mysql';
import { getOrderByIdFromDb } from '@/lib/db/repositories/orders';
import { allowDevMockFallback } from '@/lib/env';
import { checkRateLimit, getClientIp, createRateLimitResponse } from '@/lib/rateLimit';
import { getRateLimitConfig } from '@/lib/security/rateLimitConfig';

function normalizePhoneDigits(phone: string): string {
  return String(phone || '').replace(/\D/g, '');
}

function phonesMatch(stored: string, provided: string): boolean {
  const a = normalizePhoneDigits(stored);
  const b = normalizePhoneDigits(provided);
  if (a.length < 7 || b.length < 7) return false;
  if (a === b) return true;
  // Compare last 10 digits (handles 03xx vs 923xx)
  return a.slice(-10) === b.slice(-10);
}

export async function POST(request: NextRequest) {
  try {
    const clientIp = getClientIp(request);
    const rate = await checkRateLimit(`track_order_ip_${clientIp}`, getRateLimitConfig().trackOrderPer10Min, 600000);
    if (!rate.allowed) {
      return createRateLimitResponse(rate.retryAfterSeconds, 'Too many order lookup attempts. Please wait a few minutes.');
    }

    let body: any;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ success: false, error: 'Invalid request body.' }, { status: 400 });
    }

    const orderNumber = String(body?.orderNumber || '').trim().toUpperCase();
    const phone = String(body?.phone || '').trim();

    if (!orderNumber || orderNumber.length < 4) {
      return NextResponse.json({ success: false, error: 'Please enter a valid order number.' }, { status: 400 });
    }
    if (normalizePhoneDigits(phone).length < 7) {
      return NextResponse.json({ success: false, error: 'Please enter the phone number used on the order.' }, { status: 400 });
    }

    let order: any = null;
    if (isDbConfigured()) {
      order = await getOrderByIdFromDb(orderNumber);
    } else if (allowDevMockFallback()) {
      const { getOrders } = await import('@/lib/db/orders');
      order = getOrders().find((o) => String(o.id).toUpperCase() === orderNumber) || null;
    } else {
      return NextResponse.json({ success: false, error: 'Order tracking is temporarily unavailable.' }, { status: 503 });
    }

    const storedPhone = order?.customer?.phone || '';
    if (!order || !phonesMatch(storedPhone, phone)) {
      return NextResponse.json(
        { success: false, error: 'No matching order was found for that order number and phone number.' },
        { status: 404 }
      );
    }

    // Return status fields ONLY (no personal data such as name, phone, email, address, or items)
    return NextResponse.json({
      success: true,
      tracking: {
        orderNumber: order.id,
        status: order.status,
        paymentStatus: order.paymentStatus || 'Pending',
        updatedAt: order.updatedAt || order.createdAt || null,
      },
    });
  } catch (err: any) {
    console.error('Error tracking order:', err);
    return NextResponse.json(
      { success: false, error: 'Unable to look up order status right now.' },
      { status: 500 }
    );
  }
}
