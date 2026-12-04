import { NextRequest, NextResponse } from 'next/server';
import { isDbConfigured } from '@/lib/db/mysql';
import { getCustomerSession } from '@/lib/db/customerSession';
import { getServerCustomerById } from '@/lib/db/customers-server';
import { priceOnlineOrder, PricingError, CustomerTier } from '@/lib/billing/orderPricing';
import { assertSameOrigin, createCsrfForbiddenResponse } from '@/lib/security/csrf';
import {
  checkSlidingWindowLimit,
  createSlidingRateLimitResponse,
  getRealClientIp,
} from '@/lib/security/slidingRateLimit';
import { getRateLimitConfig } from '@/lib/security/rateLimitConfig';

export const dynamic = 'force-dynamic';

/**
 * POST /api/orders/quote — read-only price preview for cart & checkout.
 * Uses exactly the same server pricing as POST /api/orders, so the customer sees the numbers
 * that will be billed. Creates nothing and never trusts client prices.
 */
export async function POST(request: NextRequest) {
  try {
    const csrfCheck = assertSameOrigin(request);
    if (!csrfCheck.ok) return createCsrfForbiddenResponse(csrfCheck.reason);

    const rate = checkSlidingWindowLimit(
      `order_quote_${getRealClientIp(request)}`,
      getRateLimitConfig().orderQuotePerMin,
      60_000
    );
    if (!rate.allowed) return createSlidingRateLimitResponse(rate.retryAfterSeconds);

    if (!isDbConfigured()) {
      return NextResponse.json({ success: false, error: 'Database is not configured.' }, { status: 503 });
    }

    const body = await request.json().catch(() => null);
    const items = Array.isArray(body?.items) ? body.items : [];
    if (items.length === 0 || items.length > 200) {
      return NextResponse.json({ success: false, error: 'Cart is empty or too large.' }, { status: 400 });
    }
    for (const item of items) {
      const qty = Number(item?.quantity);
      if (!item || (!item.productId && !item.dealId) || !Number.isInteger(qty) || qty <= 0 || qty > 100000) {
        return NextResponse.json({ success: false, error: 'Invalid cart item.' }, { status: 400 });
      }
    }

    // Customer tier only from the verified session (same as POST /api/orders)
    let customerType: CustomerTier = 'RETAIL';
    let customerId: string | undefined;
    let customerEmail: string | undefined;
    const session = await getCustomerSession(request);
    if (session) {
      const c = await getServerCustomerById(session.id);
      if (c && c.status !== 'suspended' && (c as any).status !== 'inactive') {
        const ct = c.customerType?.toUpperCase();
        if (ct === 'WHOLESALE' || ct === 'SUPER_WHOLESALE') customerType = ct;
        customerId = c.id;
        customerEmail = c.email;
      }
    }

    const quote = await priceOnlineOrder({
      items: items.map((i: any) => ({
        productId: i.productId,
        dealId: i.dealId,
        itemType: i.itemType,
        selectedModel: i.selectedModel,
        quantity: qty(i.quantity),
      })),
      customerType,
      customer: {
        id: customerId,
        email: customerEmail || body?.customer?.email,
        phone: body?.customer?.phone,
      },
      promoCode: body?.promoCode,
      shippingMethod: body?.shippingMethod,
      mode: 'quote',
    });

    return NextResponse.json(
      {
        success: true,
        quote: {
          items: quote.items.map((i) => ({
            productId: i.productId,
            dealId: i.dealId,
            selectedModel: i.selectedModel,
            quantity: i.quantity,
            price: i.price,
            total: i.total,
          })),
          subtotal: quote.subtotal,
          discount: quote.discount,
          shipping: quote.shipping,
          tax: quote.tax,
          total: quote.total,
          freeShippingThreshold: quote.freeShippingThreshold,
          promo: quote.promo || null,
          promoError: quote.promoError || null,
        },
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    if (err instanceof PricingError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    console.error('[POST /api/orders/quote] Error:', (err as any)?.message || err);
    return NextResponse.json({ success: false, error: 'Could not calculate totals.' }, { status: 500 });
  }
}

function qty(v: unknown): number {
  return Math.max(1, Math.floor(Number(v) || 1));
}
