import { NextRequest, NextResponse } from 'next/server';
import { RowDataPacket } from 'mysql2/promise';
import { requireAdmin } from '@/lib/db/requireAdmin';
import { isDbConfigured, query } from '@/lib/db/mysql';
import { allowDevMockFallback } from '@/lib/env';
import {
  evaluatePricingCheck,
  normalizePricingCheckImageUrl,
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
  images: unknown;
}

interface LightMediaRow extends RowDataPacket {
  product_id: string;
  url: string | null;
  media_type: string | null;
  sort_order: number | null;
}

const VALID_FILTERS = new Set<PricingCheckFilter>([
  'all',
  'missing_retail',
  'missing_wholesale',
  'missing_super_wholesale',
  'missing_both',
]);

function parseImagesJson(raw: unknown): string[] {
  if (!raw) return [];
  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(parsed)) return [];
  const out: string[] = [];
  for (const item of parsed) {
    const clean = normalizePricingCheckImageUrl(item);
    if (clean && !out.includes(clean)) out.push(clean);
  }
  return out;
}

async function loadActiveProductsForPricingCheck(): Promise<PricingCheckProductInput[]> {
  if (isDbConfigured()) {
    // 3 lightweight read-only SELECT queries — fast even with 586+ products (no N+1, no heavy blobs)
    const [productRows, modelRows, mediaRows] = await Promise.all([
      query<LightProductRow[]>(
        `SELECT id, name, slug, category, category_slug, brand, sku,
                price, wholesale_price, super_wholesale_price,
                status, is_active, enable_model_selection
         FROM products
         WHERE status = 'active' AND (is_active IS NULL OR is_active != 0)
         ORDER BY name ASC`
      ),
      query<LightModelRow[]>(
        `SELECT product_id, name, price, wholesale_price, super_wholesale_price, is_active, images
         FROM product_models
         ORDER BY sort_order ASC`
      ).catch(() => [] as LightModelRow[]),
      query<LightMediaRow[]>(
        `SELECT product_id, url, media_type, sort_order
         FROM product_media
         ORDER BY sort_order ASC`
      ).catch(() => [] as LightMediaRow[]),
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
        images: parseImagesJson(m.images),
      });
    }

    // Match storefront ProductCard / mapRowToProduct image priority:
    // 1. product_media image rows ordered by sort_order ASC
    // 2. product_models.images (handled via models[].images fallback in evaluateProductPricing)
    const mediaImagesByProduct = new Map<string, string[]>();
    for (const med of mediaRows) {
      if (med.media_type && med.media_type !== 'image') continue;
      const clean = normalizePricingCheckImageUrl(med.url);
      if (!clean) continue;
      let arr = mediaImagesByProduct.get(med.product_id);
      if (!arr) {
        arr = [];
        mediaImagesByProduct.set(med.product_id, arr);
      }
      if (!arr.includes(clean)) arr.push(clean);
    }

    return productRows.map((p) => {
      const images = mediaImagesByProduct.get(p.id) || [];
      return {
        id: p.id,
        name: p.name,
        slug: p.slug,
        image: images[0] || null,
        images,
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
      };
    });
  }

  if (process.env.NODE_ENV !== 'production' && allowDevMockFallback()) {
    const { getDevProducts } = await import('@/lib/db/serverDevStorage');
    const devProducts = getDevProducts();
    return devProducts.map((p: any) => {
      const images: string[] = [];
      const push = (src: unknown) => {
        const clean = normalizePricingCheckImageUrl(src);
        if (clean && !images.includes(clean)) images.push(clean);
      };
      if (Array.isArray(p.images)) p.images.forEach(push);
      if (Array.isArray(p.media)) {
        p.media.forEach((m: any) => {
          if (m && (m.type === 'image' || !m.type)) {
            push(typeof m === 'string' ? m : m.url);
          }
        });
      }
      return {
        id: p.id,
        name: p.name,
        slug: p.slug,
        image: images[0] || null,
        images,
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
      };
    });
  }

  return [];
}

/**
 * GET /api/admin/pricing-check
 * Read-only audit of active product retail, wholesale & super-wholesale pricing coverage.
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
