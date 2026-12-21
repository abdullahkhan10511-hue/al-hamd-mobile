import { NextRequest, NextResponse } from 'next/server';
import { RowDataPacket } from 'mysql2/promise';
import { requireAdmin } from '@/lib/db/requireAdmin';
import { isDbConfigured, query } from '@/lib/db/mysql';
import { allowDevMockFallback } from '@/lib/env';
import {
  evaluatePricingCheck,
  PricingCheckFilter,
  PricingCheckModelInput,
  PricingCheckProductInput,
} from '@/lib/billing/pricingCheck';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

interface LightProductRow extends RowDataPacket {
  id: string;
  name: string;
  slug: string | null;
  category: string | null;
  category_slug: string | null;
  brand: string | null;
  sku: string | null;
  price: number | string | null;
  wholesale_price: number | string | null;
  super_wholesale_price: number | string | null;
  status: string | null;
  is_active: number | null;
  enable_model_selection: number | null;
}

interface LightModelRow extends RowDataPacket {
  product_id: string;
  name: string | null;
  price: number | string | null;
  wholesale_price: number | string | null;
  super_wholesale_price: number | string | null;
  is_active: number | null;
}

interface LightImageRow extends RowDataPacket {
  product_id: string;
  url: string | null;
  is_primary: number | null;
  sort_order: number | null;
}

const VALID_FILTERS = new Set<PricingCheckFilter>([
  'all',
  'missing_wholesale',
  'missing_super_wholesale',
  'missing_both',
]);

async function loadActiveProductsForPricingCheck(): Promise<PricingCheckProductInput[]> {
  if (isDbConfigured()) {
    // 3 lightweight read-only SELECT queries — fast even with 586+ products (no N+1, no heavy blobs)
    const [productRows, modelRows, imageRows] = await Promise.all([
      query<LightProductRow[]>(
        `SELECT id, name, slug, category, category_slug, brand, sku,
                price, wholesale_price, super_wholesale_price,
                status, is_active, enable_model_selection
         FROM products
         WHERE status = 'active' AND (is_active IS NULL OR is_active != 0)
         ORDER BY name ASC`
      ),
      query<LightModelRow[]>(
        `SELECT product_id, name, price, wholesale_price, super_wholesale_price, is_active
         FROM product_models`
      ).catch(() => [] as LightModelRow[]),
      query<LightImageRow[]>(
        `SELECT product_id, url, is_primary, sort_order
         FROM product_images
         ORDER BY is_primary DESC, sort_order ASC`
      ).catch(() => [] as LightImageRow[]),
    ]);

    const modelsByProduct = new Map<string, PricingCheckModelInput[]>();
    for (const m of modelRows) {
      let arr = modelsByProduct.get(m.product_id);
      if (!arr) {
        arr = [];
        modelsByProduct.set(m.product_id, arr);
      }
      arr.push({
        name: m.name,
        price: m.price,
        wholesalePrice: m.wholesale_price,
        superWholesalePrice: m.super_wholesale_price,
        isActive: m.is_active,
      });
    }

    const primaryImageByProduct = new Map<string, string>();
    for (const img of imageRows) {
      if (img.url && !primaryImageByProduct.has(img.product_id)) {
        primaryImageByProduct.set(img.product_id, img.url);
      }
    }

    return productRows.map((p) => ({
      id: p.id,
      name: p.name,
      slug: p.slug,
      image: primaryImageByProduct.get(p.id) || '/placeholders/general.svg',
      category: p.category,
      categorySlug: p.category_slug,
      brand: p.brand,
      sku: p.sku,
      price: p.price,
      wholesalePrice: p.wholesale_price,
      superWholesalePrice: p.super_wholesale_price,
      status: p.status,
      isActive: p.is_active,
      enableModelSelection: p.enable_model_selection,
      models: modelsByProduct.get(p.id) || [],
    }));
  }

  if (process.env.NODE_ENV !== 'production' && allowDevMockFallback()) {
    const { getDevProducts } = await import('@/lib/db/serverDevStorage');
    const devProducts = getDevProducts();
    return devProducts.map((p: any) => ({
      id: p.id,
      name: p.name,
      slug: p.slug,
      image: Array.isArray(p.images) && p.images[0] ? p.images[0] : '/placeholders/general.svg',
      category: p.category,
      categorySlug: p.categorySlug,
      brand: p.brand,
      sku: p.sku,
      price: p.price,
      wholesalePrice: p.wholesalePrice,
      superWholesalePrice: p.superWholesalePrice,
      status: p.status,
      isActive: p.isActive,
      enableModelSelection: p.enableModelSelection,
      models: Array.isArray(p.models) ? p.models : [],
    }));
  }

  return [];
}

/**
 * GET /api/admin/pricing-check
 * Read-only audit of active product wholesale & super-wholesale pricing coverage and warnings.
 * Strictly protected by the 'pricing.check' permission (always on for original owner).
 */
export async function GET(request: NextRequest) {
  try {
    const auth = await requireAdmin(request, 'pricing.check');
    if (!auth.ok) return auth.response;

    const { searchParams } = new URL(request.url);
    const rawFilter = (searchParams.get('filter') || 'all') as PricingCheckFilter;
    const filter: PricingCheckFilter = VALID_FILTERS.has(rawFilter) ? rawFilter : 'all';
    const search = searchParams.get('search') || '';
    const category = searchParams.get('category') || '';
    const page = parseInt(searchParams.get('page') || '1', 10) || 1;
    const pageSize = parseInt(searchParams.get('pageSize') || '50', 10) || 50;
    const summaryOnly = searchParams.get('summaryOnly') === '1';

    const products = await loadActiveProductsForPricingCheck();
    const result = evaluatePricingCheck(products, {
      filter,
      search,
      category,
      page,
      pageSize,
      summaryOnly,
    });

    return NextResponse.json(
      {
        success: true,
        ...result,
      },
      {
        headers: {
          'Cache-Control': 'no-store, max-age=0',
        },
      }
    );
  } catch (err: any) {
    console.error('[GET /api/admin/pricing-check] Error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to load pricing check report.' },
      { status: 500, headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  }
}

