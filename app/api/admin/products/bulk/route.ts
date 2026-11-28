import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { requireAdmin } from '@/lib/db/requireAdmin';
import { assertSameOrigin, createCsrfForbiddenResponse } from '@/lib/security/csrf';
import { checkRateLimit, getClientIp, createRateLimitResponse } from '@/lib/rateLimit';
import { isDbConfigured } from '@/lib/db/mysql';
import { bulkUpdateAdminProductsInDb } from '@/lib/db/repositories/products';
import { serverCache } from '@/lib/cache/memoryCache';

export const dynamic = 'force-dynamic';

const MAX_BULK_PRODUCTS = 200;

export async function POST(request: NextRequest) {
  try {
    const csrfCheck = assertSameOrigin(request);
    if (!csrfCheck.ok) {
      return createCsrfForbiddenResponse(csrfCheck.reason);
    }

    const auth = await requireAdmin(request, ['products.edit', 'products.manage']);
    if (!auth.ok) return auth.response;

    const ip = getClientIp(request);
    const rateCheck = await checkRateLimit(`admin_products_bulk_${ip}`, 30, 15 * 60 * 1000);
    if (!rateCheck.allowed) {
      return createRateLimitResponse(rateCheck.retryAfterSeconds, 'Too many bulk product requests.');
    }

    const body = await request.json().catch(() => null);
    if (!body || !body.action) {
      return NextResponse.json({ success: false, error: 'Missing bulk action.' }, { status: 400 });
    }

    const allowedActions = new Set(['archive', 'restore', 'status', 'badge']);
    if (!allowedActions.has(String(body.action))) {
      return NextResponse.json(
        { success: false, error: 'Unsupported bulk action. Bulk hard delete is disabled.' },
        { status: 400 }
      );
    }

    if (!isDbConfigured()) {
      return NextResponse.json(
        { success: false, error: 'Database is not configured.' },
        { status: 503 }
      );
    }

    const scope = body.scope === 'all_matching' ? 'all_matching' : 'selected';
    const ids = Array.isArray(body.ids) ? body.ids : [];
    if (scope === 'selected' && ids.length > MAX_BULK_PRODUCTS) {
      return NextResponse.json(
        { success: false, error: `Maximum ${MAX_BULK_PRODUCTS} products allowed per bulk request.` },
        { status: 400 }
      );
    }

    const res = await bulkUpdateAdminProductsInDb({
      scope,
      ids,
      filters: body.filters || {},
      action: body.action,
      value: body.value || {},
      adminId: auth.session.id,
      adminEmail: auth.session.email,
    });

    serverCache.invalidate('products');
    revalidatePath('/', 'layout');
    revalidatePath('/');
    revalidatePath('/shop');
    revalidatePath('/new-arrivals');
    revalidatePath('/best-sellers');
    revalidatePath('/admin/products');

    return NextResponse.json({
      success: true,
      affected: res.affected,
      productIds: res.productIds,
    });
  } catch (err: any) {
    const msg = err?.message || 'Bulk operation failed.';
    const isLimitErr = msg.includes('Maximum 200');
    console.error('[Admin Bulk Products] Error:', err);
    return NextResponse.json({ success: false, error: msg }, { status: isLimitErr ? 400 : 500 });
  }
}
