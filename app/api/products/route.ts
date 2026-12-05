import { NextRequest, NextResponse } from 'next/server';
import { isDbConfigured } from '@/lib/db/mysql';
import {
  getAllProductsFromDb,
  getStorefrontProductsFromDb,
  getProductBySlugFromDb,
  getProductByIdFromDb,
} from '@/lib/db/repositories/products';
import { getAdminSessionAsync } from '@/lib/db/adminAuth';
import { sanitizeProductsForSession, sanitizeProductsForPublic } from '@/lib/productSanitizer';
import { getCustomerSession } from '@/lib/db/customerSession';
import { allowDevMockFallback } from '@/lib/env';
import { getPublicCacheHeaders } from '@/lib/cacheControl';
import { getVerifiedReviewStats, isStorefrontVisibleProduct } from '@/lib/utils';
import { matchesCategory, matchesBrand } from '@/lib/catalog/matching';
import { expandSearchTermGroups, matchesSearchGroups } from '@/lib/search/expandQuery';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const category = searchParams.get('category');
    const brand = searchParams.get('brand');
    const search = searchParams.get('search') || searchParams.get('q');
    const slug = searchParams.get('slug');
    const id = searchParams.get('id');
    const idsParam = searchParams.get('ids');
    const limitParam = searchParams.get('limit');
    const pageParam = searchParams.get('page');
    const ALLOWED_SORTS = new Set([
      'featured',
      'newest',
      'price-asc',
      'price-low',
      'price-desc',
      'price-high',
      'rating',
      'best-selling',
      'bestseller',
    ]);
    const rawSort = (searchParams.get('sortBy') || searchParams.get('sort') || 'featured').trim().toLowerCase();
    if (!ALLOWED_SORTS.has(rawSort)) {
      return NextResponse.json(
        { success: false, error: 'Invalid sort parameter.' },
        { status: 400 }
      );
    }
    const sortBy = rawSort;
    const inStockOnly = searchParams.get('inStock') === 'true' || searchParams.get('inStockOnly') === 'true';
    const minPriceParam = searchParams.get('minPrice') || searchParams.get('min_price');
    const maxPriceParam = searchParams.get('maxPrice') || searchParams.get('max_price');
    const minPrice = minPriceParam ? parseFloat(minPriceParam) : undefined;
    const maxPrice = maxPriceParam ? parseFloat(maxPriceParam) : undefined;
    const isBestSeller = searchParams.get('isBestSeller') === 'true' || searchParams.get('bestSeller') === 'true';
    const isNewArrival = searchParams.get('isNewArrival') === 'true' || searchParams.get('newArrival') === 'true';
    const isSale = searchParams.get('isSale') === 'true' || searchParams.get('sale') === 'true';
    const featured = searchParams.get('featured') === 'true';
    const trending = searchParams.get('trending') === 'true';
    const minimal = searchParams.get('minimal') === 'true';

    // Parse requested IDs (up to 50 items for cart and wishlist)
    const idsList = idsParam
      ? idsParam
          .split(',')
          .map((i) => i.trim())
          .filter(Boolean)
          .slice(0, 50)
      : undefined;

    // Check if request is authenticated as an admin or verified customer
    const adminSession = await getAdminSessionAsync(request);
    const isAdmin = Boolean(adminSession);
    const customerSession = !isAdmin ? await getCustomerSession(request) : null;
    const customerTier = customerSession?.customerType || 'RETAIL';

    const sanitizeList = (prods: any[]) => {
      if (isAdmin) {
        return sanitizeProductsForSession(prods, adminSession);
      }
      const sanitized = sanitizeProductsForPublic(prods, customerTier);
      if (minimal) {
        return sanitized.map((p: any) => ({
          id: p.id,
          name: p.name,
          slug: p.slug,
          price: p.price,
          compareAtPrice: p.compareAtPrice,
          ...(p.wholesalePrice !== undefined ? { wholesalePrice: p.wholesalePrice } : {}),
          ...(p.superWholesalePrice !== undefined ? { superWholesalePrice: p.superWholesalePrice } : {}),
          images: Array.isArray(p.images) ? p.images.slice(0, 2) : [],
          category: p.category,
          categorySlug: p.categorySlug,
          brand: p.brand,
          brandSlug: p.brandSlug,
          inStock: Boolean(p.inStock),
          isBestSeller: Boolean(p.isBestSeller),
          isNew: Boolean(p.isNew),
          isNewArrival: Boolean(p.isNewArrival),
          rating: p.rating,
          reviewCount: p.reviewCount,
          approvedRating: p.approvedRating,
          approvedReviewCount: p.approvedReviewCount,
          enableModelSelection: Boolean(p.enableModelSelection),
          ...(Array.isArray(p.models)
            ? {
                models: p.models.map((m: any) => ({
                  id: m.id,
                  name: m.name,
                  price: m.price,
                  // already removed by sanitizeProductsForPublic unless the customer is (super) wholesale
                  ...(m.wholesalePrice !== undefined ? { wholesalePrice: m.wholesalePrice } : {}),
                  ...(m.superWholesalePrice !== undefined ? { superWholesalePrice: m.superWholesalePrice } : {}),
                  inStock: Boolean(m.inStock),
                  isActive: m.isActive,
                })),
              }
            : {}),
        }));
      }
      return sanitized;
    };

    // Single item by slug lookup
    if (slug) {
      const cleanSlug = slug.trim().toLowerCase();
      let product: any = null;
      if (isDbConfigured()) {
        product = await getProductBySlugFromDb(cleanSlug);
      } else if (process.env.NODE_ENV !== 'production' && allowDevMockFallback()) {
        const { getDevProducts } = await import('@/lib/db/serverDevStorage');
        const devProds = getDevProducts();
        product = devProds.find((p) => p.slug?.toLowerCase() === cleanSlug || p.id === cleanSlug) || null;
      }
      const products = product ? sanitizeList([product]) : [];
      return NextResponse.json(
        {
          success: true,
          count: products.length,
          total: products.length,
          products,
        },
        { headers: getPublicCacheHeaders(request) }
      );
    }

    // Single item by ID lookup
    if (id) {
      const cleanId = id.trim();
      let product: any = null;
      if (isDbConfigured()) {
        product = await getProductByIdFromDb(cleanId);
      } else if (process.env.NODE_ENV !== 'production' && allowDevMockFallback()) {
        const { getDevProducts } = await import('@/lib/db/serverDevStorage');
        const devProds = getDevProducts();
        product = devProds.find((p) => p.id === cleanId) || null;
      }
      const products = product ? sanitizeList([product]) : [];
      return NextResponse.json(
        {
          success: true,
          count: products.length,
          total: products.length,
          products,
        },
        { headers: getPublicCacheHeaders(request) }
      );
    }

    // Full Unpaginated Catalogue: Strictly restricted to Authenticated Admin Requests
    // Public requests can NEVER request unpaginated catalogue
    if (isAdmin && limitParam === null && !category && !brand && !search && !idsList) {
      let rawProducts: any[] = [];
      if (isDbConfigured()) {
        rawProducts = await getAllProductsFromDb();
      } else if (process.env.NODE_ENV !== 'production' && allowDevMockFallback()) {
        const { getDevProducts } = await import('@/lib/db/serverDevStorage');
        rawProducts = getDevProducts();
      }
      const sanitized = sanitizeProductsForSession(rawProducts, adminSession);
      return NextResponse.json(
        {
          success: true,
          count: sanitized.length,
          total: sanitized.length,
          products: sanitized,
        },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }

    // Pagination calculations:
    // Public default: 24 items per page.
    // Public maximum: capped at 60 items per page (Admin with explicit limit can request up to 500).
    const parsedLimit = limitParam !== null ? parseInt(limitParam, 10) : 24;
    const maxAllowedLimit = isAdmin ? 500 : 60;
    const limit = Math.max(1, Math.min(isNaN(parsedLimit) ? 24 : parsedLimit, maxAllowedLimit));

    const parsedPage = pageParam !== null ? parseInt(pageParam, 10) : 1;
    if (pageParam !== null && (isNaN(parsedPage) || parsedPage < 1)) {
      return NextResponse.json(
        { success: false, error: 'Invalid page parameter (must be >= 1).' },
        { status: 400 }
      );
    }
    const page = Math.max(1, parsedPage);

    // If search term is provided but shorter than 2 chars, return empty results
    if (search && search.trim().length < 2) {
      return NextResponse.json(
        {
          success: true,
          count: 0,
          total: 0,
          page,
          limit,
          totalPages: 0,
          hasMore: false,
          products: [],
        },
        { headers: getPublicCacheHeaders(request) }
      );
    }

    // Database configured: Use high-efficiency SQL pagination, filtering and sorting
    if (isDbConfigured()) {
      const result = await getStorefrontProductsFromDb({
        category: category || undefined,
        brand: brand || undefined,
        search: search || undefined,
        ids: idsList,
        page,
        limit,
        sortBy,
        inStockOnly,
        minPrice: minPrice && !isNaN(minPrice) ? minPrice : undefined,
        maxPrice: maxPrice && !isNaN(maxPrice) ? maxPrice : undefined,
        isBestSeller: isBestSeller || undefined,
        isNewArrival: isNewArrival || undefined,
        isSale: isSale || undefined,
        featured: featured || undefined,
        trending: trending || undefined,
        minimal,
      });

      return NextResponse.json(
        {
          success: true,
          count: result.products.length,
          total: result.total,
          page: result.page,
          limit: result.limit,
          totalPages: result.totalPages,
          hasMore: result.hasMore,
          products: sanitizeList(result.products),
        },
        { headers: getPublicCacheHeaders(request) }
      );
    }

    // Offline / Local Development Fallback
    if (process.env.NODE_ENV === 'production' || !allowDevMockFallback()) {
      return NextResponse.json(
        { success: false, error: 'Database is not configured in production.' },
        { status: 503 }
      );
    }

    const { getDevProducts } = await import('@/lib/db/serverDevStorage');
    let devList = getDevProducts()
      .filter(isStorefrontVisibleProduct)
      .map((p) => {
        const stats = getVerifiedReviewStats(p);
        return {
          ...p,
          approvedReviewCount: stats.count,
          approvedRating: stats.rating,
        };
      });

    if (idsList && idsList.length > 0) {
      const idSet = new Set(idsList);
      devList = devList.filter((p) => idSet.has(p.id));
    }

    if (category && category !== 'all') {
      devList = devList.filter((p) => matchesCategory(p, category));
    }

    if (brand && brand !== 'all') {
      const brandTokens = brand.split(',').map((b) => b.trim()).filter(Boolean);
      devList = devList.filter((p) =>
        brandTokens.some((token) => matchesBrand(p.brand, token))
      );
    }

    if (search) {
      const groups = expandSearchTermGroups(search);
      devList = devList.filter((p) => matchesSearchGroups(p, groups));
    }

    if (inStockOnly) {
      devList = devList.filter((p) => (p.stock || 0) > 0 || ((p as any).shopStock || 0) > 0);
    }

    if (isBestSeller) {
      devList = devList.filter((p) => Boolean(p.isBestSeller));
    }
    if (isNewArrival) {
      devList = devList.filter((p) => Boolean((p as any).isNewArrival || (p as any).is_new_arrival));
    }
    if (isSale) {
      devList = devList.filter((p) => Boolean((p as any).isSale));
    }
    if (featured) {
      devList = devList.filter((p) => Boolean(p.featured));
    }
    if (trending) {
      devList = devList.filter((p) => Boolean((p as any).trending));
    }

    // Sorting (price = 0 sorted last for price sorts)
    if (sortBy === 'price-asc') {
      devList.sort((a, b) => {
        const pa = Number(a.price) || 0;
        const pb = Number(b.price) || 0;
        if (pa > 0 && pb > 0) return pa - pb;
        if (pa > 0 && pb <= 0) return -1;
        if (pa <= 0 && pb > 0) return 1;
        return 0;
      });
    } else if (sortBy === 'price-desc') {
      devList.sort((a, b) => {
        const pa = Number(a.price) || 0;
        const pb = Number(b.price) || 0;
        if (pa > 0 && pb > 0) return pb - pa;
        if (pa > 0 && pb <= 0) return -1;
        if (pa <= 0 && pb > 0) return 1;
        return 0;
      });
    } else if (sortBy === 'rating') {
      devList.sort((a, b) => (b.rating || 0) - (a.rating || 0));
    } else {
      devList.sort((a, b) => new Date((b as any).createdAt || 0).getTime() - new Date((a as any).createdAt || 0).getTime());
    }

    const total = devList.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const startIndex = (page - 1) * limit;
    const paginatedProducts = devList.slice(startIndex, startIndex + limit);

    return NextResponse.json(
      {
        success: true,
        count: paginatedProducts.length,
        total,
        page,
        limit,
        totalPages,
        hasMore: page < totalPages,
        products: paginatedProducts,
      },
      { headers: getPublicCacheHeaders(request) }
    );
  } catch (err: any) {
    console.error('API /api/products error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to fetch products' },
      { status: 500 }
    );
  }
}
