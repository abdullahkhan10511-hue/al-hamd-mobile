import { NextRequest, NextResponse } from 'next/server';
import { isDbConfigured } from '@/lib/db/mysql';
import { getAllOrdersFromDb, createOrderInDb } from '@/lib/db/repositories/orders';
import { getAdminSessionAsync, hasAdminPermission } from '@/lib/db/adminAuth';
import { getCustomerSession } from '@/lib/db/customerSession';
import { getServerCustomerById } from '@/lib/db/customers-server';
import { readPersistentPaymentConfig, computeAllowedCustomerTypes } from '@/lib/db/paymentMethodsStorage';
import { seedOrders } from '@/lib/db/seed';
import { allowDevMockFallback } from '@/lib/env';
import { checkRateLimit, getClientIp, createRateLimitResponse } from '@/lib/rateLimit';
import { getRateLimitConfig } from '@/lib/security/rateLimitConfig';
import { assertSameOrigin, createCsrfForbiddenResponse } from '@/lib/security/csrf';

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
    if (customerType === 'RETAIL' && targetMethod.type !== 'cod') {
      return NextResponse.json(
        { success: false, error: 'Retail orders only support Cash on Delivery (COD).' },
        { status: 400 }
      );
    }
    if (customerType !== 'RETAIL' && targetMethod.type === 'cod') {
      return NextResponse.json(
        { success: false, error: 'Cash on Delivery (COD) is not available for Wholesale accounts.' },
        { status: 400 }
      );
    }

    // Store payment method NAME strictly from server config, never from browser
    body.paymentMethod = targetMethod.name;
    body.paymentMethodId = targetMethod.id;

    const round2 = (n: number) => Math.round(n * 100) / 100;

    // 3. Server-side authoritative price and total recomputation
    // Never trust client-submitted line prices, line totals, subtotal, discount, or order total
    let computedSubtotal = 0;
    if (isDbConfigured()) {
      const { query: dbQuery } = await import('@/lib/db/mysql');

      for (const item of body.items) {
        const qty = Math.max(1, Math.floor(Number(item.quantity) || 1));
        let authoritativeUnitPrice = 0;

        if (item.itemType === 'DEAL' || item.dealId) {
          const dealId = item.dealId || item.productId;
          const dealRows: any = await dbQuery(
            'SELECT id, name, deal_price, is_active FROM deals WHERE id = ? OR slug = ? LIMIT 1',
            [dealId, dealId]
          );
          if (!dealRows || dealRows.length === 0 || Number(dealRows[0].is_active) === 0) {
            return NextResponse.json(
              { success: false, error: `Deal "${item.productName || dealId}" is no longer available.` },
              { status: 400 }
            );
          }
          if (Number(dealRows[0].deal_price) > 0) {
            authoritativeUnitPrice = round2(Number(dealRows[0].deal_price));
            item.productName = dealRows[0].name;
          }
        } else if (item.productId) {
          const prodRows: any = await dbQuery(
            'SELECT id, name, sku, status, category_slug, price, sale_price, wholesale_price, super_wholesale_price FROM products WHERE id = ? LIMIT 1',
            [item.productId]
          );
          if (!prodRows || prodRows.length === 0) {
            return NextResponse.json(
              { success: false, error: `Product "${item.productName || item.productId}" was not found.` },
              { status: 400 }
            );
          }
          const p = prodRows[0];
          if (String(p.status || 'active').toLowerCase() !== 'active') {
            return NextResponse.json(
              { success: false, error: `Product "${p.name}" is inactive or archived and cannot be ordered.` },
              { status: 400 }
            );
          }

          let retailP = Number(p.price) || 0;
          const saleP = Number(p.sale_price) || 0;
          const wholesaleP = Number(p.wholesale_price) || 0;
          const superWholesaleP = Number(p.super_wholesale_price) || 0;
          let resolvedSku = p.sku;

          if (item.selectedModel) {
            const mRows: any = await dbQuery(
              'SELECT id, name, sku, price FROM product_models WHERE product_id = ? AND (name = ? OR id = ?) LIMIT 1',
              [item.productId, item.selectedModel, item.selectedModel]
            );
            if (mRows && mRows.length > 0) {
              if (Number(mRows[0].price) > 0) {
                retailP = Number(mRows[0].price);
              }
              if (mRows[0].sku) {
                resolvedSku = mRows[0].sku;
              }
            }
          }

          const effectiveRetail = (saleP > 0 && saleP < retailP) ? saleP : retailP;
          if (customerType === 'SUPER_WHOLESALE') {
            authoritativeUnitPrice = superWholesaleP > 0 ? superWholesaleP : (wholesaleP > 0 ? wholesaleP : effectiveRetail);
          } else if (customerType === 'WHOLESALE') {
            authoritativeUnitPrice = wholesaleP > 0 ? wholesaleP : effectiveRetail;
          } else {
            authoritativeUnitPrice = effectiveRetail;
          }

          // Apply product_bulk_pricing tier if applicable
          try {
            const bulkRows: any = await dbQuery(
              'SELECT min_qty, max_qty, discount_percentage FROM product_bulk_pricing WHERE product_id = ? AND min_qty <= ? AND (max_qty >= ? OR max_qty = 0) ORDER BY min_qty DESC LIMIT 1',
              [item.productId, qty, qty]
            );
            if (bulkRows && bulkRows.length > 0 && Number(bulkRows[0].discount_percentage) > 0) {
              const pct = Math.min(100, Math.max(0, Number(bulkRows[0].discount_percentage)));
              authoritativeUnitPrice = round2(authoritativeUnitPrice * (1 - pct / 100));
            }
          } catch {}

          authoritativeUnitPrice = round2(authoritativeUnitPrice);
          item.productName = p.name;
          item.sku = resolvedSku;
          (item as any).categorySlug = p.category_slug;
        }

        if (authoritativeUnitPrice <= 0) {
          return NextResponse.json(
            {
              success: false,
              error: `"${item.productName || 'Item'}" has no valid price configured (Price on request) and cannot be ordered online. Please contact us on WhatsApp for pricing.`,
            },
            { status: 400 }
          );
        }

        item.price = authoritativeUnitPrice;
        item.total = round2(authoritativeUnitPrice * qty);
        item.quantity = qty;
        computedSubtotal = round2(computedSubtotal + item.total);
      }
    } else {
      return NextResponse.json(
        { success: false, error: 'Database is not configured.' },
        { status: 503 }
      );
    }

    body.subtotal = computedSubtotal;

    // Validate and recompute promo discounts server-side
    let computedDiscount = 0;
    if (body.promoCode && isDbConfigured()) {
      const { getPromoCodeByCodeFromDb } = await import('@/lib/db/repositories/promotions');
      const { query: dbQuery } = await import('@/lib/db/mysql');
      const normalizedCode = String(body.promoCode).trim().toUpperCase();
      const promo = await getPromoCodeByCodeFromDb(normalizedCode);

      if (!promo || !promo.isActive || !promo.onlineAllowed) {
        return NextResponse.json(
          { success: false, error: `Promo code "${normalizedCode}" is invalid or inactive.` },
          { status: 400 }
        );
      }

      const now = Date.now();
      if (promo.startDate && new Date(promo.startDate).getTime() > now) {
        return NextResponse.json(
          { success: false, error: `Promo code "${promo.code}" is not active yet.` },
          { status: 400 }
        );
      }
      if (promo.expiryDate && new Date(promo.expiryDate).getTime() < now) {
        return NextResponse.json(
          { success: false, error: `Promo code "${promo.code}" has expired.` },
          { status: 400 }
        );
      }
      if (promo.minimumOrderAmount && computedSubtotal < promo.minimumOrderAmount) {
        return NextResponse.json(
          { success: false, error: `Minimum order of Rs. ${promo.minimumOrderAmount} required for promo "${promo.code}".` },
          { status: 400 }
        );
      }
      if (promo.usageLimit !== null && promo.usageLimit !== undefined && promo.usedCount >= promo.usageLimit) {
        return NextResponse.json(
          { success: false, error: `Promo code "${promo.code}" has reached its usage limit.` },
          { status: 400 }
        );
      }
      if (promo.perCustomerLimit && promo.perCustomerLimit > 0) {
        const custKey = body.customer?.id || body.customer?.email || body.customer?.phone;
        if (custKey) {
          const usageRows: any = await dbQuery(
            `SELECT COUNT(*) as cnt FROM promo_code_usages
             WHERE LOWER(code) = LOWER(?) AND (customer_id = ? OR customer_email = ? OR customer_phone = ?)`,
            [promo.code, body.customer?.id || '', body.customer?.email || '', body.customer?.phone || '']
          );
          const usedByCustomer = Number(usageRows?.[0]?.cnt || 0);
          if (usedByCustomer >= promo.perCustomerLimit) {
            return NextResponse.json(
              { success: false, error: `You have already used promo code "${promo.code}".` },
              { status: 400 }
            );
          }
        }
      }

      if (promo.discountType === 'percentage') {
        computedDiscount = round2((computedSubtotal * Number(promo.discountValue)) / 100);
      } else {
        computedDiscount = round2(Number(promo.discountValue) || 0);
      }
      if (promo.maximumDiscount && computedDiscount > Number(promo.maximumDiscount)) {
        computedDiscount = round2(Number(promo.maximumDiscount));
      }
      computedDiscount = Math.min(computedSubtotal, Math.max(0, computedDiscount));
      body.promoCode = promo.code;
      body.promoDiscountType = promo.discountType;
      body.promoDiscountValue = promo.discountValue;
      body.promoDiscountAmount = computedDiscount;
      body.promoDetails = {
        code: promo.code,
        discountType: promo.discountType,
        discountValue: promo.discountValue,
        discountAmount: computedDiscount,
      };
    }
    body.orderSource = 'ONLINE';

    computedDiscount = round2(Math.min(computedSubtotal, Math.max(0, computedDiscount)));
    body.discount = computedDiscount;

    // Compute shipping and tax strictly on the server from store_settings
    const storeSettings = await import('@/lib/db/repositories/settings')
      .then((m) => m.getStoreSettingsFromDb())
      .catch(() => null);
    const freeThreshold = Number(storeSettings?.freeShippingThreshold ?? 5000);
    const standardFee = Number(storeSettings?.standardShippingFee ?? 250);
    const expressFee = Number(storeSettings?.expressShippingFee ?? standardFee);
    const taxPct = Number(storeSettings?.taxPercentage ?? 0);

    const shippingMethod = String(body.shippingMethod || '').toLowerCase();
    const baseShippingFee = shippingMethod === 'express' ? expressFee : standardFee;
    const computedShipping =
      freeThreshold > 0 && computedSubtotal >= freeThreshold
        ? 0
        : round2(Math.max(0, baseShippingFee));
    body.shipping = computedShipping;

    const taxableAmount = Math.max(0, computedSubtotal - computedDiscount);
    const computedTax = taxPct > 0 ? round2((taxableAmount * taxPct) / 100) : 0;
    body.tax = computedTax;
    body.total = round2(Math.max(0, computedSubtotal - computedDiscount + computedShipping + computedTax));

    const order = await createOrderInDb(body);
    return NextResponse.json({ success: true, order }, { status: 201 });
  } catch (err: any) {
    console.error('Error creating order in MySQL:', err?.message || err);
    return NextResponse.json(
      { success: false, error: 'Failed to place order. Please try again later.' },
      { status: 500 }
    );
  }
}
