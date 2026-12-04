import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { requireAdmin } from '@/lib/db/requireAdmin';
import { forbiddenResponse } from '@/lib/db/adminAuth';
import { isDbConfigured } from '@/lib/db/mysql';
import {
  insertProductToDb,
  getAllProductsFromDb,
  getAdminProductsPaginatedFromDb,
} from '@/lib/db/repositories/products';
import { allowDevMockFallback } from '@/lib/env';
import {
  sanitizeProductsForSession,
  sanitizeProductForSession,
  validateProductWritePermissions,
} from '@/lib/productSanitizer';
import { serverCache } from '@/lib/cache/memoryCache';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(request: NextRequest) {
  try {
    const auth = await requireAdmin(request, [
      'products.view',
      'products.manage',
      'pos.view',
      'pos.create_sale',
      'deals.view',
      'deals.manage',
      'promotions.view',
      'promotions.manage',
      'settings.view',
      'settings.manage',
      'shop_bills.view',
      'shop_bills.manage',
      'inventory.view',
    ]);
    if (!auth.ok) return auth.response;
    const session = auth.session;

    const { searchParams } = new URL(request.url);
    const isPaginated =
      searchParams.get('paginated') === 'true' ||
      searchParams.has('page') ||
      searchParams.has('limit') ||
      searchParams.get('export') === 'true';

    if (isPaginated) {
      if (!isDbConfigured()) {
        if (process.env.NODE_ENV !== 'production' && allowDevMockFallback()) {
          const { getDevProducts } = await import('@/lib/db/serverDevStorage');
          const devAll = sanitizeProductsForSession(getDevProducts(), session);
          return NextResponse.json({
            success: true,
            products: devAll,
            total: devAll.length,
            page: 1,
            limit: devAll.length || 50,
            totalPages: 1,
            hasMore: false,
          });
        }
        return NextResponse.json(
          { success: false, error: 'Database is not configured in production.' },
          { status: 503 }
        );
      }

      const page = parseInt(searchParams.get('page') || '1', 10);
      const limit = parseInt(searchParams.get('limit') || '50', 10);
      const minPriceRaw = searchParams.get('minPrice');
      const maxPriceRaw = searchParams.get('maxPrice');

      const res = await getAdminProductsPaginatedFromDb({
        search: searchParams.get('search') || searchParams.get('q') || undefined,
        category: searchParams.get('category') || undefined,
        brand: searchParams.get('brand') || undefined,
        status: searchParams.get('status') || undefined,
        stockStatus: searchParams.get('stockStatus') || undefined,
        minPrice: minPriceRaw ? parseFloat(minPriceRaw) : undefined,
        maxPrice: maxPriceRaw ? parseFloat(maxPriceRaw) : undefined,
        sortBy: searchParams.get('sort') || 'newest',
        page: isNaN(page) ? 1 : page,
        limit: isNaN(limit) ? 50 : limit,
        exportAll: searchParams.get('export') === 'true',
      });

      const products = sanitizeProductsForSession(res.products, session);
      return NextResponse.json({
        success: true,
        products,
        total: res.total,
        page: res.page,
        limit: res.limit,
        totalPages: res.totalPages,
        hasMore: res.hasMore,
      });
    }

    let rawProducts: any[] = [];
    if (isDbConfigured()) {
      rawProducts = await getAllProductsFromDb();
    } else if (process.env.NODE_ENV !== 'production' && allowDevMockFallback()) {
      const { getDevProducts } = await import('@/lib/db/serverDevStorage');
      rawProducts = getDevProducts();
    } else {
      return NextResponse.json(
        { success: false, error: 'Database is not configured in production.' },
        { status: 503 }
      );
    }

    // Sanitize prices and sensitive financial data according to session permissions
    const products = sanitizeProductsForSession(rawProducts, session);
    return NextResponse.json({ success: true, products });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to fetch products' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireAdmin(request, ['products.add', 'products.create', 'products.manage']);
    if (!auth.ok) return auth.response;
    const session = auth.session;

    let body: any;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, error: 'Invalid JSON request payload.' },
        { status: 400 }
      );
    }
    if (!body || typeof body !== 'object' || !body.name || !String(body.name).trim()) {
      return NextResponse.json(
        { success: false, error: 'Product name is required.' },
        { status: 400 }
      );
    }

    // Granular permission check for pricing, stock, media, and sku
    const writeError = validateProductWritePermissions(body, session);
    if (writeError) {
      return forbiddenResponse(writeError);
    }

    if (Array.isArray(body.images) && body.images.length > 50) {
      return NextResponse.json(
        { success: false, error: 'Maximum 50 images allowed per product.' },
        { status: 400 }
      );
    }

    if (Array.isArray(body.models) && body.models.length > 200) {
      return NextResponse.json(
        { success: false, error: 'Maximum 200 models/variants allowed per product.' },
        { status: 400 }
      );
    }

    let product: any = null;
    if (isDbConfigured()) {
      product = await insertProductToDb(body, session.email);
    } else if (process.env.NODE_ENV !== 'production' && allowDevMockFallback()) {
      const { insertDevProduct } = await import('@/lib/db/serverDevStorage');
      product = await insertDevProduct(body, session.email);
    } else {
      return NextResponse.json(
        { success: false, error: 'Database is not configured in production.' },
        { status: 503 }
      );
    }

    serverCache.invalidate('products');
    let revalidated = true;
    try {
      revalidatePath('/', 'layout');
      revalidatePath('/');
      revalidatePath('/new-arrivals');
      revalidatePath('/best-sellers');
      revalidatePath('/shop');
      revalidatePath('/search');
      revalidatePath('/categories');
      revalidatePath('/brands');
      if (product?.slug) {
        revalidatePath(`/product/${product.slug}`);
      }
      revalidatePath('/api/products');
      revalidatePath('/admin/products');
    } catch (revErr) {
      console.warn('Product create revalidation notice:', revErr);
      revalidated = false;
    }

    const safeProduct = sanitizeProductForSession(product, session);
    return NextResponse.json({
      success: true,
      product: safeProduct,
      revalidated,
      message: revalidated ? 'Saved and live' : 'Saved to server, but storefront revalidation is pending.',
    }, { status: 201 });
  } catch (err: any) {
    console.error('Error creating product:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to create product.' },
      { status: 500 }
    );
  }
}
