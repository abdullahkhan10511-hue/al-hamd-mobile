import { NextRequest, NextResponse } from 'next/server';
import { isDbConfigured } from '@/lib/db/mysql';
import { getAllOrdersFromDb, createOrderInDb, getOrderByIdFromDb } from '@/lib/db/repositories/orders';
import { priceOnlineOrder, PricingError } from '@/lib/billing/orderPricing';
import { normalizeIdempotencyKey, runOnce, findRecentDuplicateOrderId } from '@/lib/billing/orderIdempotency';
import { getAdminSessionAsync, hasAdminPermission } from '@/lib/db/adminAuth';
import { getCustomerSession } from '@/lib/db/customerSession';
import { getServerCustomerById } from '@/lib/db/customers-server';
import { readPersistentPaymentConfig, computeAllowedCustomerTypes } from '@/lib/db/paymentMethodsStorage';
import { seedOrders } from '@/lib/db/seed';
import { allowDevMockFallback } from '@/lib/env';
import { checkRateLimit, getClientIp, createRateLimitResponse } from '@/lib/rateLimit';
import { getRateLimitConfig } from '@/lib/security/rateLimitConfig';
import { assertSameOrigin, createCsrfForbiddenResponse } from '@/lib/security/csrf';
import { validatePaymentEvidence } from '@/lib/orders/paymentEvidence';
import { paymentProofExists } from '@/lib/payments/paymentProofStorage';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(request: NextRequest) {
  try {
    const admin = await getAdminSessionAsync(request);
    const customer = await getCustomerSession(request);

    if (admin) {
      if (!hasAdminPermission(admin, ['orders.view', 'orders.manage'])) {
        return NextResponse.json({ success: false, error: 'Forbidden: Insufficient permissions to view orders.' }, { status: 403 });
      }
    } else if (!customer) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    if (!isDbConfigured()) {
      if (process.env.NODE_ENV !== 'production' && allowDevMockFallback()) {
        return NextResponse.json({ success: true, count: seedOrders.length, orders: seedOrders });
      }
      return NextResponse.json({ success: false, error: 'Database is not configured.' }, { status: 503 });
    }

    const { searchParams } = new URL(request.url);
    const orderSource = searchParams.get('orderSource') as 'ONLINE' | 'POS' | null;
    const status = searchParams.get('status') || undefined;

    let orders = await getAllOrdersFromDb({
      orderSource: orderSource || undefined,
      status,
      customerId: admin ? undefined : customer?.id,
    });

    if (!admin && customer) {
      // Task S5.6: Non-admins strictly only see orders matching verified customer.id (removes IDOR email/shop matching)
      orders = orders.filter(
        (o) => o.customer?.id === customer.id || (o as any).customerId === customer.id
      );
    }

    return NextResponse.json({ success: true, count: orders.length, orders });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message || 'Server error' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const csrfCheck = assertSameOrigin(request);
    if (!csrfCheck.ok) {
      return createCsrfForbiddenResponse(csrfCheck.reason);
    }

    const ip = getClientIp(request);
    const rateCheck = await checkRateLimit(`order_submit_${ip}`, getRateLimitConfig().ordersPer10Min, 600000); // 5 orders / 10 min per IP
    if (!rateCheck.allowed) {
      return createRateLimitResponse(rateCheck.retryAfterSeconds, 'Too many requests, please wait a moment.');
    }

    let body: any;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, error: 'Invalid JSON request payload.' },
        { status: 400 }
      );
    }
    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { success: false, error: 'Invalid JSON request payload.' },
        { status: 400 }
      );
    }

    if (!body.items || !Array.isArray(body.items) || body.items.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Cannot place order: Cart is empty.' },
        { status: 400 }
      );
    }

    if (body.items.length > 200) {
      return NextResponse.json(
        { success: false, error: 'Cannot place order: Cart contains too many items (maximum 200 items per order).' },
        { status: 400 }
      );
    }

    // Validate each cart item strictly
    for (const item of body.items) {
      if (!item || typeof item !== 'object') {
        return NextResponse.json(
          { success: false, error: 'Invalid cart item payload.' },
          { status: 400 }
        );
      }
      if (!item.productId && !item.dealId) {
        return NextResponse.json(
          { success: false, error: 'Every cart item must specify a valid product or deal ID.' },
          { status: 400 }
        );
      }
      const qty = Number(item.quantity);
      if (isNaN(qty) || !Number.isInteger(qty) || qty <= 0 || qty > 100000) {
        return NextResponse.json(
          {
            success: false,
            error: `Invalid quantity for "${item.productName || 'Product'}". Must be a positive integer (1-100,000).`,
          },
          { status: 400 }
        );
      }
    }

    if (!body.customer || (!body.customer.firstName && !body.customer.phone && !body.shopName)) {
      return NextResponse.json(
        { success: false, error: 'Customer contact information is required.' },
        { status: 400 }
      );
    }

    const rawPhoneDigits = String(body.customer?.phone || '').replace(/\D/g, '');
    if (rawPhoneDigits.length >= 7) {
      const phoneRate = await checkRateLimit(`order_phone_${rawPhoneDigits.slice(-10)}`, getRateLimitConfig().orderPhonePer10Min, 600000); // 5 orders / 10 min per phone
      if (!phoneRate.allowed) {
        return createRateLimitResponse(phoneRate.retryAfterSeconds, 'Too many requests, please wait a moment.');
      }
    }

    if (!isDbConfigured()) {
      return NextResponse.json(
        { success: false, error: 'Database is not configured. Please define DB_HOST, DB_USER, DB_NAME in .env.' },
        { status: 503 }
      );
    }

    // 1. Determine customer tier strictly from verified session and DB record
    const verifiedSession = await getCustomerSession(request);
    let customerType: 'RETAIL' | 'WHOLESALE' | 'SUPER_WHOLESALE' = 'RETAIL';
    let fullCustomer = null;

    if (verifiedSession) {
      fullCustomer = await getServerCustomerById(verifiedSession.id);
      if (
        fullCustomer &&
        fullCustomer.status !== 'suspended' &&
        (fullCustomer as any).status !== 'inactive'
      ) {
        const ct = fullCustomer.customerType?.toUpperCase();
        if (ct === 'WHOLESALE' || ct === 'SUPER_WHOLESALE') {
          customerType = ct;
        }
      }
    }

    // Ignore client-sent properties to prevent spoofing
    body.customerType = customerType;
    body.orderType = customerType === 'RETAIL' ? 'online' : (customerType === 'SUPER_WHOLESALE' ? 'super_wholesale' : 'wholesale');
    body.wholesaleAccountId = fullCustomer?.id ? (customerType !== 'RETAIL' ? fullCustomer.id : null) : null;

    if (fullCustomer) {
      body.customer = {
        ...body.customer,
        id: fullCustomer.id,
      };
      body.customerId = fullCustomer.id;
    } else {
      if (body.customer) delete body.customer.id;
      delete body.customerId;
    }

    // 2. Validate payment method: must exist, be enabled, and be allowed for that tier
    const paymentMethodId = String(body.paymentMethodId || '').trim();
    if (!paymentMethodId) {
      return NextResponse.json(
        { success: false, error: 'Payment method is required.' },
        { status: 400 }
      );
    }

    const paymentConfig = readPersistentPaymentConfig();
    const targetMethod = paymentConfig.methods.find((m) => m.id === paymentMethodId);

    if (!targetMethod || !targetMethod.enabled) {
      return NextResponse.json(
        { success: false, error: 'Invalid or disabled payment method.' },
        { status: 400 }
      );
    }

    const allowedTiers = computeAllowedCustomerTypes(targetMethod);
    if (!allowedTiers.includes(customerType)) {
      return NextResponse.json(
        { success: false, error: 'This payment method is not available for your account type' },
        { status: 400 }
      );
    }
    // Which customer types may use which method is decided by the admin per method (allowedCustomerTypes),
    // so COD can be switched off and retail customers can pay online.

    // Online payment: at least one of a payment screenshot or a Transaction ID
    const evidence = validatePaymentEvidence({
      isCod: targetMethod.type === 'cod',
      paymentReference: body.paymentReference,
      paymentProofId: body.paymentProofId,
      proofExists: paymentProofExists,
    });
    if (!evidence.ok) {
      return NextResponse.json({ success: false, error: evidence.error }, { status: 400 });
    }
    delete body.paymentProofId;
    body.paymentReference = evidence.paymentReference;

    // Store payment method NAME strictly from server config, never from browser
    body.paymentMethod = targetMethod.name;
    body.paymentMethodId = targetMethod.id;

    // 3. Server-side authoritative pricing (lib/billing/orderPricing.ts).
    // Never trust client-submitted prices, line totals, subtotal, discount, shipping, tax or total.
    let pricing;
    try {
      pricing = await priceOnlineOrder({
        items: body.items,
        customerType,
        customer: {
          id: body.customer?.id,
          email: body.customer?.email,
          phone: body.customer?.phone,
        },
        promoCode: body.promoCode,
        shippingMethod: body.shippingMethod ?? body.deliveryMethod,
        mode: 'bill',
      });
    } catch (err) {
      if (err instanceof PricingError) {
        return NextResponse.json({ success: false, error: err.message }, { status: err.status });
      }
      throw err;
    }

    body.items = pricing.items;
    body.subtotal = pricing.subtotal;
    body.discount = pricing.discount;
    body.shipping = pricing.shipping;
    body.tax = pricing.tax;
    body.total = pricing.total;
    body.orderSource = 'ONLINE';
    // Order / invoice numbers are always allocated server-side
    delete body.id;
    delete body.invoiceNumber;
    // Status fields are set by the server only (a customer can never submit a "Paid"/"Delivered" order).
    // COD starts in Packing; online payments wait in "Payment pending" until staff verify them.
    const isCod = targetMethod.type === 'cod';
    body.status = isCod ? 'Confirmed' : 'Pending';
    body.paymentStatus = isCod ? 'Pending' : 'Awaiting Verification';
    for (const k of [
      'cashierId', 'cashierName', 'cashierEmail', 'amountPaid', 'changeGiven',
      'posDiscountType', 'posDiscountValue', 'posDiscountReason',
      'voidedBy', 'voidedAt', 'voidReason', 'paymentVerification',
    ]) {
      delete body[k];
    }
    if (!isCod) {
      body.paymentVerification = {
        status: 'awaiting',
        ...(evidence.proofFile ? { proofFile: evidence.proofFile } : {}),
        proofSubmittedAt: new Date().toISOString(),
      };
    }
    // Drop any client-sent promo fields, then set them only from the server evaluation
    delete body.promoCode;
    delete body.promoDiscountType;
    delete body.promoDiscountValue;
    delete body.promoDiscountAmount;
    delete body.promoDetails;
    if (pricing.promo) {
      body.promoCode = pricing.promo.code;
      body.promoDiscountType = pricing.promo.discountType;
      body.promoDiscountValue = pricing.promo.discountValue;
      body.promoDiscountAmount = pricing.promo.discountAmount;
      body.promoDetails = { ...pricing.promo };
    }

    // 4. Double-submit protection: same idempotency key → same order; identical order seconds ago → that order
    const idempotencyKey = normalizeIdempotencyKey(body.idempotencyKey ?? request.headers.get('idempotency-key'));
    delete body.idempotencyKey;
    const { result: order, replayed } = await runOnce(idempotencyKey, async () => {
      const duplicateId = await findRecentDuplicateOrderId({
        phone: body.customer?.phone,
        customerId: body.customerId,
        total: body.total,
        items: body.items,
      });
      if (duplicateId) {
        const existing = await getOrderByIdFromDb(duplicateId);
        if (existing) return { ...existing, duplicate: true } as any;
      }
      return createOrderInDb(body);
    });
    const isDuplicate = replayed || Boolean((order as any)?.duplicate);
    if ((order as any)?.duplicate) delete (order as any).duplicate;
    return NextResponse.json(
      { success: true, order, ...(isDuplicate ? { duplicate: true } : {}) },
      { status: isDuplicate ? 200 : 201 }
    );

  } catch (err: any) {
    console.error('Error creating order in MySQL:', err?.message || err);
    return NextResponse.json(
      { success: false, error: 'Failed to place order. Please try again later.' },
      { status: 500 }
    );
  }
}
