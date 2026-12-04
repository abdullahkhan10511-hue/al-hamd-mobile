import 'server-only';
import { query, execute, withTransaction, isDbConfigured } from '../mysql';
import { Product, ProductModelVariant, ProductColorVariant, ProductMediaItem, BulkPricingRule, ProductReview } from '@/types';
import { RowDataPacket } from 'mysql2/promise';
import { logActivity } from '@/lib/db/repositories/activity';
import { recordInventoryLog } from '@/lib/db/repositories/inventory';
import { ensureSafeMediaUrls } from '../serverMedia';
import { serverCache } from '@/lib/cache/memoryCache';
import { isStorefrontVisibleProduct } from '@/lib/utils';
import { matchesBrand, matchesCategory, decodeRouteParam, slugifyCatalogValue } from '@/lib/catalog/matching';
import { expandSearchTermGroups } from '@/lib/search/expandQuery';
import { getActiveProductBrandCountsFromDb, getAllBrandsFromDb } from '@/lib/db/repositories/brands';
import { getActiveProductCategoryCountsFromDb, getAllCategoriesFromDb } from '@/lib/db/repositories/categories';

export function invalidateProductCache(): void {
  serverCache.invalidate('products');
  serverCache.invalidate('admin:dashboard');
}

interface ProductRow extends RowDataPacket {
  id: string;
  slug: string;
  name: string;
  tagline: string | null;
  description: string;
  long_description: string | null;
  price: number | string;
  compare_at_price: number | string | null;
  wholesale_price: number | string | null;
  super_wholesale_price: number | string | null;
  discount_percentage: number | null;
  category: string;
  category_slug: string;
  brand: string;
  origin: string | null;
  sku: string | null;
  stock: number;
  shop_stock: number;
  low_stock_threshold: number;
  rating: number | string;
  review_count: number;
  status: 'active' | 'inactive' | 'archived';
  is_active: number;
  is_new: number;
  is_new_arrival: number;
  is_best_seller: number;
  is_sale: number;
  featured: number;
  trending: number;
  enable_model_selection: number;
  enable_color_selection: number;
  specifications: any;
  features: any;
  tags: any;
  variants: any;
  shipping_info: string | null;
  returns_info: string | null;
  created_at: string;
  updated_at: string;
}

function parseJsonField<T>(field: any, fallback: T): T {
  if (!field) return fallback;
  if (typeof field === 'object') return field as T;
  try {
    return JSON.parse(field) as T;
  } catch {
    return fallback;
  }
}

/**
 * Internal-only fields that must NEVER appear in public specifications
 * (legacy fields that were once stored inside the specifications column).
 */
export const INTERNAL_SPEC_KEYS = new Set([
  'inventoryLocation', 'inventory_location',
  'isShopActive', 'is_shop_active',
  'shopLowStockThreshold', 'shop_low_stock_threshold',
  'inShopInventory', 'in_shop_inventory',
  'stock', 'shop_stock', 'shopStock', 'warehouseStock', 'warehouse_stock',
  'warehouse', 'shop', 'inventory',
  'createdAt', 'updatedAt', 'created_at', 'updated_at',
]);

/**
 * Serializes customer-facing specifications into a valid JSON string
 * to strictly satisfy the MySQL CHECK constraint: json_valid(specifications).
 *
 * Rules:
 * 1. Multiline text string:
 *    - Preserves all line breaks, punctuation, spaces, Urdu/English characters, special characters.
 *    - Encoded via JSON.stringify(text).
 *    - If empty string or whitespace-only: returns JSON.stringify("") -> '""',
 *      which is valid JSON representing an empty value in MySQL.
 * 2. Object (legacy format):
 *    - Strips internal inventory fields.
 *    - Encoded via JSON.stringify(cleanObject).
 *    - If empty object: returns JSON.stringify("") -> '""'.
 * 3. Null / undefined: returns JSON.stringify("") -> '""'.
 */
export function serializeSpecifications(specs: any): string {
  if (specs === null || specs === undefined) {
    return JSON.stringify('');
  }

  if (typeof specs === 'string') {
    if (specs.trim() === '') {
      return JSON.stringify('');
    }

    const trimmed = specs.trim();

    // Check if the string is already a JSON-serialized string (e.g. from an API or DB read)
    // Avoid double-encoding (e.g. "\"\"text\"\"")
    if (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) {
      try {
        const parsed = JSON.parse(trimmed);
        if (typeof parsed === 'string') {
          return JSON.stringify(parsed);
        }
      } catch {
        // Not a JSON string (e.g. text that happened to start and end with quotes)
      }
    }

    // Check if specs is a JSON-encoded object string (e.g. '{"Display":"6.7 inch"}')
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          const cleanSpecs: Record<string, any> = {};
          for (const [k, v] of Object.entries(parsed)) {
            if (!INTERNAL_SPEC_KEYS.has(k)) {
              cleanSpecs[k] = v;
            }
          }
          return Object.keys(cleanSpecs).length > 0 ? JSON.stringify(cleanSpecs) : JSON.stringify('');
        }
      } catch {
        // Not a JSON object string
      }
    }

    // Normal multiline text: serialize to valid JSON string preserving newlines, spaces, Urdu, etc.
    return JSON.stringify(specs);
  }

  if (typeof specs === 'object' && !Array.isArray(specs)) {
    const cleanSpecs: Record<string, any> = {};
    for (const [k, v] of Object.entries(specs)) {
      if (!INTERNAL_SPEC_KEYS.has(k)) {
        cleanSpecs[k] = v;
      }
    }
    return Object.keys(cleanSpecs).length > 0 ? JSON.stringify(cleanSpecs) : JSON.stringify('');
  }

  return JSON.stringify('');
}

/**
 * Deserializes specifications from raw database value.
 *
 * Handles:
 * 1. JSON string (new format): parses to plain multiline string.
 * 2. JSON object (legacy format): returns clean Record<string, any> and extracts legacy internal fields.
 * 3. Plain text string (legacy unquoted text): returns text directly without crashing.
 * 4. Empty value / null / '""' / '{}': returns undefined for publicSpecs.
 */
export function deserializeSpecifications(
  raw: any
): { publicSpecs: Record<string, any> | string | undefined; legacyInternalFields: Record<string, any> } {
  const legacyInternalFields: Record<string, any> = {};

  if (raw === null || raw === undefined) {
    return { publicSpecs: undefined, legacyInternalFields };
  }

  let parsed: any = raw;

  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed === '' || trimmed === '""' || trimmed === 'null' || trimmed === '{}') {
      return { publicSpecs: undefined, legacyInternalFields };
    }
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      // Legacy value was stored as unquoted plain text — keep as plain text safely
      parsed = raw;
    }
  }

  // If parsed value is a string (e.g. from JSON.parse of JSON string or unquoted text fallback)
  if (typeof parsed === 'string') {
    const trimmed = parsed.trim();
    return {
      publicSpecs: trimmed !== '' ? parsed : undefined,
      legacyInternalFields,
    };
  }

  // If parsed value is an object (legacy key-value JSON)
  if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
    const publicSpecs: Record<string, any> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (INTERNAL_SPEC_KEYS.has(k)) {
        legacyInternalFields[k] = v;
      } else {
        publicSpecs[k] = v;
      }
    }
    return {
      publicSpecs: Object.keys(publicSpecs).length > 0 ? publicSpecs : undefined,
      legacyInternalFields,
    };
  }

  return { publicSpecs: undefined, legacyInternalFields };
}

export function mapRowToProduct(
  row: ProductRow,
  models: ProductModelVariant[] = [],
  colors: ProductColorVariant[] = [],
  media: ProductMediaItem[] = [],
  bulkPricing: BulkPricingRule[] = [],
  reviews: ProductReview[] = []
): Product & { sku: string; lowStockThreshold: number; trending?: boolean; isActive?: boolean } {
  // Extract gallery images and videos from media
  const galleryImages = media
    .filter((m) => m.type === 'image' || !m.type)
    .map((m) => m.url);
  const galleryVideos = media
    .filter((m) => m.type === 'video')
    .map((m) => m.url);

  // If no direct gallery images, check if models have variant images
  const modelImages = models
    .flatMap((m) => m.images || [])
    .filter((url) => typeof url === 'string' && url.trim().length > 0);

  const finalImages = galleryImages.length > 0
    ? galleryImages
    : modelImages.length > 0
      ? modelImages
      : [];

  // Parse specifications safely using deserializeSpecifications:
  // - JSON string (new format) -> plain multiline text
  // - JSON object (legacy format) -> Record<string, any> with internal keys stripped
  // - Unquoted text (legacy fallback) -> plain text without crashing
  const { publicSpecs: publicSpecsValue, legacyInternalFields } = deserializeSpecifications(row.specifications);

  const parsedFeatures = parseJsonField<string[]>(row.features, []);
  const parsedTags = parseJsonField<string[]>(row.tags, []);
  const parsedVariants = parseJsonField<any>(row.variants, undefined);

  // Read internal inventory flags from legacyInternalFields if no dedicated column exists
  // (legacy: these were once stored inside the specifications JSON column)
  const isShopActive = (row as any).is_shop_active !== undefined && (row as any).is_shop_active !== null
    ? Boolean((row as any).is_shop_active)
    : (legacyInternalFields.isShopActive !== undefined ? Boolean(legacyInternalFields.isShopActive) : true);

  const shopLowStockThreshold = (row as any).shop_low_stock_threshold !== undefined && (row as any).shop_low_stock_threshold !== null
    ? Number((row as any).shop_low_stock_threshold)
    : (legacyInternalFields.shopLowStockThreshold !== undefined ? Number(legacyInternalFields.shopLowStockThreshold) : 5);

  const inShopInventory = (row as any).in_shop_inventory !== undefined && (row as any).in_shop_inventory !== null
    ? Boolean((row as any).in_shop_inventory)
    : (legacyInternalFields.inShopInventory !== undefined ? Boolean(legacyInternalFields.inShopInventory) : true);

  const inventoryLocation: 'WAREHOUSE' | 'SHOP' =
    (row as any).inventory_location === 'SHOP' || legacyInternalFields.inventoryLocation === 'SHOP'
      ? 'SHOP'
      : 'WAREHOUSE';

  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    tagline: row.tagline || undefined,
    description: row.description,
    longDescription: row.long_description || undefined,
    price: Number(row.price),
    compareAtPrice: row.compare_at_price !== null ? Number(row.compare_at_price) : undefined,
    wholesalePrice: row.wholesale_price !== null ? Number(row.wholesale_price) : undefined,
    superWholesalePrice: row.super_wholesale_price !== null && row.super_wholesale_price !== undefined ? Number(row.super_wholesale_price) : undefined,
    discountPercentage: row.discount_percentage !== null ? Number(row.discount_percentage) : undefined,
    category: row.category,
    categorySlug: row.category_slug,
    brand: row.brand,
    brandId: undefined,
    brandSlug:
      (row as any).brand_slug ||
      (row.brand ? slugifyCatalogValue(row.brand) : ''),
    sku: row.sku || `ALH-${row.id}`,
    stock: Number(row.stock),
    shopStock: row.shop_stock !== undefined && row.shop_stock !== null ? Number(row.shop_stock) : 0,
    isShopActive,
    shopLowStockThreshold,
    inShopInventory,
    inventoryLocation,
    lowStockThreshold: Number(row.low_stock_threshold),
    rating: Number(row.rating),
    reviewCount: Number(row.review_count),
    status: row.status || 'active',
    isActive: row.is_active !== undefined && row.is_active !== null ? Boolean(row.is_active) : true,
    isNew: Boolean(row.is_new),
    isNewArrival: Boolean(row.is_new_arrival),
    isBestSeller: Boolean(row.is_best_seller),
    isSale: Boolean(row.is_sale),
    featured: Boolean(row.featured),
    trending: Boolean(row.trending),
    enableModelSelection: Boolean(row.enable_model_selection),
    enableColorSelection: Boolean(row.enable_color_selection),
    models: models.length > 0 ? models : undefined,
    colors: colors.length > 0 ? colors : undefined,
    media: media.length > 0 ? media : undefined,
    images: finalImages,
    videos: galleryVideos.length > 0 ? galleryVideos : undefined,
    bulkPricing: bulkPricing.length > 0 ? bulkPricing : undefined,
    reviews: reviews.length > 0 ? reviews : undefined,
    // Only public-safe specs are exposed — internal inventory fields are stripped
    // Supports both plain text (new format) and Record<string,any> (legacy JSON format)
    specifications: publicSpecsValue,
    features: parsedFeatures.length > 0 ? parsedFeatures : undefined,
    tags: parsedTags.length > 0 ? parsedTags : undefined,
    variants: parsedVariants,
    shippingInfo: row.shipping_info || undefined,
    returnsInfo: row.returns_info || undefined,
    createdAt: row.created_at || undefined,
    ...(reviews.length > 0
      ? (() => {
          const verifiedRevs = reviews.filter((r) => r && r.verified !== false);
          const avg =
            verifiedRevs.length > 0
              ? Number((verifiedRevs.reduce((acc, r) => acc + (Number(r.rating) || 0), 0) / verifiedRevs.length).toFixed(1))
              : 0;
          return { approvedReviewCount: verifiedRevs.length, approvedRating: avg };
        })()
      : {}),
  };
}

export async function getAllProductsFromDb(): Promise<(Product & { sku: string; lowStockThreshold: number; trending?: boolean; isActive?: boolean })[]> {
  if (!isDbConfigured()) {
    throw new Error('Database is not configured.');
  }

  return serverCache.getOrSet('products:all', async () => {
    const productRows = await query<ProductRow[]>(
      'SELECT * FROM products ORDER BY created_at DESC'
    );

    if (!productRows || productRows.length === 0) {
      return [];
    }

    const productIds = productRows.map((p) => p.id);

    // Fetch related records in bulk
    const placeholders = productIds.map(() => '?').join(',');

    const [modelsRows, colorsRows, mediaRows, bulkRows, reviewsRows] = await Promise.all([
      query<RowDataPacket[]>(
        `SELECT * FROM product_models WHERE product_id IN (${placeholders}) ORDER BY sort_order ASC`,
        productIds
      ),
      query<RowDataPacket[]>(
        `SELECT * FROM product_colors WHERE product_id IN (${placeholders}) ORDER BY sort_order ASC`,
        productIds
      ),
      query<RowDataPacket[]>(
        `SELECT * FROM product_media WHERE product_id IN (${placeholders}) ORDER BY sort_order ASC`,
        productIds
      ),
      query<RowDataPacket[]>(
        `SELECT * FROM product_bulk_pricing WHERE product_id IN (${placeholders}) ORDER BY min_qty ASC`,
        productIds
      ),
      query<RowDataPacket[]>(
        `SELECT * FROM product_reviews WHERE product_id IN (${placeholders}) ORDER BY date DESC`,
        productIds
      ),
    ]);

    // Group related by product_id
    const modelsByProd = new Map<string, ProductModelVariant[]>();
    for (const m of modelsRows) {
      const list = modelsByProd.get(m.product_id) || [];
      list.push({
        id: m.id,
        name: m.name,
        price: Number(m.price),
        compareAtPrice: m.compare_at_price !== null ? Number(m.compare_at_price) : undefined,
        wholesalePrice: m.wholesale_price !== null ? Number(m.wholesale_price) : undefined,
        superWholesalePrice: m.super_wholesale_price !== null && m.super_wholesale_price !== undefined ? Number(m.super_wholesale_price) : undefined,
        stock: Number(m.stock),
        shopStock: m.shop_stock !== undefined && m.shop_stock !== null ? Number(m.shop_stock) : 0,
        sku: m.sku || undefined,
        isActive: m.is_active !== undefined && m.is_active !== null ? Boolean(m.is_active) : true,
        images: parseJsonField<string[]>(m.images, []),
        videos: parseJsonField<string[]>(m.videos, []),
      } as any);
      modelsByProd.set(m.product_id, list);
    }

    const colorsByProd = new Map<string, ProductColorVariant[]>();
    for (const c of colorsRows) {
      const list = colorsByProd.get(c.product_id) || [];
      list.push({
        id: c.id,
        name: c.name,
        hex: c.hex || undefined,
        isActive: c.is_active !== undefined && c.is_active !== null ? Boolean(c.is_active) : true,
      });
      colorsByProd.set(c.product_id, list);
    }

    const mediaByProd = new Map<string, ProductMediaItem[]>();
    for (const med of mediaRows) {
      const list = mediaByProd.get(med.product_id) || [];
      list.push({
        id: med.id,
        url: med.url,
        type: med.media_type,
        name: med.name || undefined,
        size: med.size || undefined,
      });
      mediaByProd.set(med.product_id, list);
    }

    const bulkByProd = new Map<string, BulkPricingRule[]>();
    for (const b of bulkRows) {
      const list = bulkByProd.get(b.product_id) || [];
      list.push({
        id: b.id,
        minQty: Number(b.min_qty),
        maxQty: Number(b.max_qty),
        discountPercentage: Number(b.discount_percentage),
      });
      bulkByProd.set(b.product_id, list);
    }

    const reviewsByProd = new Map<string, ProductReview[]>();
    for (const r of reviewsRows) {
      const list = reviewsByProd.get(r.product_id) || [];
      list.push({
        id: r.id,
        author: r.author,
        authorEmail: r.author_email || undefined,
        rating: Number(r.rating),
        title: r.title || '',
        comment: r.comment,
        verified: Boolean(r.verified),
        date: r.date,
      });
      reviewsByProd.set(r.product_id, list);
    }

    return productRows.map((row) =>
      mapRowToProduct(
        row,
        modelsByProd.get(row.id) || [],
        colorsByProd.get(row.id) || [],
        mediaByProd.get(row.id) || [],
        bulkByProd.get(row.id) || [],
        reviewsByProd.get(row.id) || []
      )
    );
  }, 60000);
}

export interface AdminProductQueryParams {
  search?: string;
  category?: string;
  brand?: string;
  status?: string;
  stockStatus?: string;
  minPrice?: number;
  maxPrice?: number;
  sortBy?: string;
  page?: number;
  limit?: number;
  exportAll?: boolean;
}

async function buildAdminProductsWhereClause(params: AdminProductQueryParams): Promise<{
  whereSql: string;
  queryParams: any[];
}> {
  const conditions: string[] = [];
  const queryParams: any[] = [];

  if (params.search && params.search.trim().length > 0) {
    const s = `%${params.search.trim().toLowerCase()}%`;
    conditions.push('(LOWER(name) LIKE ? OR LOWER(sku) LIKE ? OR LOWER(brand) LIKE ? OR LOWER(slug) LIKE ?)');
    queryParams.push(s, s, s, s);
  }

  if (params.category && params.category !== 'all') {
    const rawCat = decodeRouteParam(params.category);
    const catSlugSet = new Set<string>([rawCat]);
    const catNameSet = new Set<string>([rawCat]);
    const [catCounts, allCats] = await Promise.all([
      getActiveProductCategoryCountsFromDb().catch(() => []),
      getAllCategoriesFromDb().catch(() => []),
    ]);
    const matchedCatObj = allCats.find(
      (c) =>
        (c.slug || '').trim().toLowerCase() === rawCat ||
        (c.name || '').trim().toLowerCase() === rawCat ||
        (c.id || '').trim().toLowerCase() === rawCat
    );
    const matchTarget = matchedCatObj || rawCat;
    if (matchedCatObj) {
      if (matchedCatObj.slug) catSlugSet.add(matchedCatObj.slug.trim().toLowerCase());
      if (matchedCatObj.name) catNameSet.add(matchedCatObj.name.trim().toLowerCase());
    }
    for (const entry of catCounts) {
      if (matchesCategory({ category: entry.categoryName, categorySlug: entry.categorySlug }, matchTarget)) {
        if (entry.categorySlug) catSlugSet.add(entry.categorySlug.trim().toLowerCase());
        if (entry.categoryName) catNameSet.add(entry.categoryName.trim().toLowerCase());
      }
    }
    const slugVals = Array.from(catSlugSet).filter(Boolean);
    const nameVals = Array.from(catNameSet).filter(Boolean);
    conditions.push(
      `(TRIM(LOWER(category_slug)) IN (${slugVals.map(() => '?').join(',')}) OR TRIM(LOWER(category)) IN (${nameVals.map(() => '?').join(',')}))`
    );
    queryParams.push(...slugVals, ...nameVals);
  }

  if (params.brand && params.brand !== 'all') {
    const rawBrand = decodeRouteParam(params.brand);
    const brandMatchSet = new Set<string>([rawBrand]);
    const [brandCounts, allBrands] = await Promise.all([
      getActiveProductBrandCountsFromDb().catch(() => []),
      getAllBrandsFromDb(false).catch(() => []),
    ]);
    const matchedBrandObj = allBrands.find(
      (b) =>
        (b.slug || '').trim().toLowerCase() === rawBrand ||
        (b.name || '').trim().toLowerCase() === rawBrand ||
        (b.id || '').trim().toLowerCase() === rawBrand
    );
    const matchTarget = matchedBrandObj || rawBrand;
    if (matchedBrandObj) {
      if (matchedBrandObj.name) brandMatchSet.add(matchedBrandObj.name.trim().toLowerCase());
      if (matchedBrandObj.slug) brandMatchSet.add(matchedBrandObj.slug.trim().toLowerCase());
    }
    for (const entry of brandCounts) {
      if (matchesBrand(entry.brandName, matchTarget)) {
        brandMatchSet.add(entry.brandName.trim().toLowerCase());
      }
    }
    const brandVals = Array.from(brandMatchSet).filter(Boolean);
    conditions.push(`TRIM(LOWER(brand)) IN (${brandVals.map(() => '?').join(',')})`);
    queryParams.push(...brandVals);
  }

  if (params.status && params.status !== 'all') {
    conditions.push('LOWER(TRIM(status)) = ?');
    queryParams.push(params.status.trim().toLowerCase());
  }

  if (params.stockStatus && params.stockStatus !== 'all') {
    const hasShopStock = await checkHasShopStockColumn();
    if (params.stockStatus === 'in') {
      conditions.push(hasShopStock ? '(stock > 0 OR shop_stock > 0)' : 'stock > 0');
    } else if (params.stockStatus === 'low') {
      conditions.push('stock > 0 AND stock <= COALESCE(low_stock_threshold, 5)');
    } else if (params.stockStatus === 'out') {
      conditions.push(hasShopStock ? '(stock <= 0 AND COALESCE(shop_stock, 0) <= 0)' : 'stock <= 0');
    }
  }

  if (typeof params.minPrice === 'number' && !isNaN(params.minPrice) && params.minPrice > 0) {
    conditions.push('price >= ?');
    queryParams.push(params.minPrice);
  }

  if (typeof params.maxPrice === 'number' && !isNaN(params.maxPrice) && params.maxPrice > 0) {
    conditions.push('price <= ?');
    queryParams.push(params.maxPrice);
  }

  return {
    whereSql: conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '',
    queryParams,
  };
}

/**
 * Server-side paginated admin product list.
 * Runs SQL COUNT(*) + LIMIT/OFFSET, and batch-loads media/models/colors
 * for the visible page only via WHERE product_id IN (...).
 */
export async function getAdminProductsPaginatedFromDb(params: AdminProductQueryParams = {}): Promise<{
  products: (Product & { sku: string; lowStockThreshold: number; trending?: boolean; isActive?: boolean })[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  hasMore: boolean;
}> {
  if (!isDbConfigured()) {
    throw new Error('Database is not configured.');
  }

  const allowedLimits = [25, 50, 100];
  const requestedLimit = Number(params.limit) || 50;
  const limit = params.exportAll
    ? 5000
    : allowedLimits.includes(requestedLimit)
    ? requestedLimit
    : Math.max(1, Math.min(100, requestedLimit));
  const page = params.exportAll ? 1 : Math.max(1, Number(params.page) || 1);
  const offset = (page - 1) * limit;

  const { whereSql, queryParams } = await buildAdminProductsWhereClause(params);

  let orderBySql = 'created_at DESC, id DESC';
  switch (params.sortBy) {
    case 'oldest':
      orderBySql = 'created_at ASC, id ASC';
      break;
    case 'name-asc':
      orderBySql = 'name ASC, id ASC';
      break;
    case 'name-desc':
      orderBySql = 'name DESC, id DESC';
      break;
    case 'price-low':
      orderBySql = 'price ASC, id ASC';
      break;
    case 'price-high':
      orderBySql = 'price DESC, id DESC';
      break;
    case 'stock-low':
      orderBySql = 'stock ASC, id ASC';
      break;
    case 'stock-high':
      orderBySql = 'stock DESC, id DESC';
      break;
    default:
      orderBySql = 'created_at DESC, id DESC';
  }

  const countRows = await query<RowDataPacket[]>(
    `SELECT COUNT(*) AS total FROM products ${whereSql}`,
    queryParams
  );
  const total = Number(countRows?.[0]?.total || 0);
  const totalPages = Math.max(1, Math.ceil(total / limit));

  if (total === 0) {
    return { products: [], total: 0, page, limit, totalPages: 1, hasMore: false };
  }

  const productRows = await query<ProductRow[]>(
    `SELECT * FROM products ${whereSql} ORDER BY ${orderBySql} LIMIT ? OFFSET ?`,
    [...queryParams, limit, offset]
  );

  if (!productRows || productRows.length === 0) {
    return { products: [], total, page, limit, totalPages, hasMore: false };
  }

  const productIds = productRows.map((r) => r.id);
  const placeholders = productIds.map(() => '?').join(',');

  // Batch-load media, models, and colors for visible page only (no N+1)
  const [modelsRows, colorsRows, mediaRows, allBrands] = await Promise.all([
    query<RowDataPacket[]>(
      `SELECT * FROM product_models WHERE product_id IN (${placeholders}) ORDER BY sort_order ASC`,
      productIds
    ),
    query<RowDataPacket[]>(
      `SELECT * FROM product_colors WHERE product_id IN (${placeholders}) ORDER BY sort_order ASC`,
      productIds
    ),
    query<RowDataPacket[]>(
      `SELECT * FROM product_media WHERE product_id IN (${placeholders}) ORDER BY sort_order ASC`,
      productIds
    ),
    getAllBrandsFromDb(false).catch(() => []),
  ]);

  const modelsByProd = new Map<string, ProductModelVariant[]>();
  for (const m of modelsRows) {
    const list = modelsByProd.get(m.product_id) || [];
    list.push({
      id: m.id,
      name: m.name,
      price: Number(m.price),
      compareAtPrice: m.compare_at_price !== null ? Number(m.compare_at_price) : undefined,
      wholesalePrice: m.wholesale_price !== null ? Number(m.wholesale_price) : undefined,
      superWholesalePrice: m.super_wholesale_price !== null && m.super_wholesale_price !== undefined ? Number(m.super_wholesale_price) : undefined,
      stock: Number(m.stock),
      shopStock: m.shop_stock !== undefined && m.shop_stock !== null ? Number(m.shop_stock) : 0,
      sku: m.sku || undefined,
      isActive: m.is_active !== undefined && m.is_active !== null ? Boolean(m.is_active) : true,
      images: parseJsonField<string[]>(m.images, []),
      videos: parseJsonField<string[]>(m.videos, []),
    } as any);
    modelsByProd.set(m.product_id, list);
  }

  const colorsByProd = new Map<string, ProductColorVariant[]>();
  for (const c of colorsRows) {
    const list = colorsByProd.get(c.product_id) || [];
    list.push({
      id: c.id,
      name: c.name,
      hex: c.hex || undefined,
      isActive: c.is_active !== undefined && c.is_active !== null ? Boolean(c.is_active) : true,
    });
    colorsByProd.set(c.product_id, list);
  }

  const mediaByProd = new Map<string, ProductMediaItem[]>();
  for (const med of mediaRows) {
    const list = mediaByProd.get(med.product_id) || [];
    list.push({
      id: med.id,
      url: med.url,
      type: med.media_type,
      name: med.name || undefined,
      size: med.size || undefined,
    });
    mediaByProd.set(med.product_id, list);
  }

  const products = productRows.map((row) => {
    const mapped = mapRowToProduct(
      row,
      modelsByProd.get(row.id) || [],
      colorsByProd.get(row.id) || [],
      mediaByProd.get(row.id) || [],
      [],
      []
    );
    if (mapped.brand) {
      const matched = allBrands.find((b) => matchesBrand(mapped.brand, b));
      if (matched?.slug) mapped.brandSlug = matched.slug;
    }
    return mapped;
  });

  return {
    products,
    total,
    page,
    limit,
    totalPages,
    hasMore: offset + products.length < total,
  };
}

export async function bulkUpdateAdminProductsInDb(input: {
  scope: 'selected' | 'all_matching';
  ids?: string[];
  filters?: AdminProductQueryParams;
  action: 'archive' | 'restore' | 'status' | 'badge';
  value?: Record<string, any>;
  adminId?: string;
  adminEmail: string;
}): Promise<{ affected: number; productIds: string[] }> {
  if (!isDbConfigured()) throw new Error('Database is not configured.');

  let targetIds: string[] = [];
  if (input.scope === 'selected') {
    targetIds = Array.from(new Set((input.ids || []).map((id) => String(id).trim()).filter(Boolean)));
    if (targetIds.length === 0) return { affected: 0, productIds: [] };
    if (targetIds.length > 200) {
      throw new Error('Maximum 200 products allowed per bulk request.');
    }
  } else {
    const built = await buildAdminProductsWhereClause(input.filters || {});
    const rows = await query<RowDataPacket[]>(
      `SELECT id FROM products ${built.whereSql} LIMIT 201`,
      built.queryParams
    );
    if (rows.length > 200) {
      throw new Error('Selection exceeds the maximum of 200 products per bulk request. Please narrow your filters or select a page.');
    }
    targetIds = rows.map((r) => String(r.id));
    if (targetIds.length === 0) return { affected: 0, productIds: [] };
  }

  let setSql = '';
  const setParams: any[] = [];
  let actionLabel = '';

  if (input.action === 'archive') {
    setSql = "status = 'archived', is_active = 0, updated_at = NOW()";
    actionLabel = 'Bulk Archived Products';
  } else if (input.action === 'restore') {
    setSql = "status = 'active', is_active = 1, updated_at = NOW()";
    actionLabel = 'Bulk Restored Products';
  } else if (input.action === 'status') {
    const nextStatus =
      input.value?.status === 'inactive'
        ? 'inactive'
        : input.value?.status === 'archived'
        ? 'archived'
        : 'active';
    const isActiveVal = nextStatus === 'active' ? 1 : 0;
    setSql = 'status = ?, is_active = ?, updated_at = NOW()';
    setParams.push(nextStatus, isActiveVal);
    actionLabel = `Bulk Updated Product Status (${nextStatus})`;
  } else if (input.action === 'badge') {
    const colMap: Record<string, string> = {
      isNewArrival: 'is_new_arrival',
      isBestSeller: 'is_best_seller',
      isSale: 'is_sale',
      featured: 'featured',
    };
    const col = colMap[String(input.value?.field || '')];
    if (!col) throw new Error('Invalid badge field.');
    setSql = `${col} = ?, updated_at = NOW()`;
    setParams.push(input.value?.enabled ? 1 : 0);
    actionLabel = `Bulk Updated Product Badge (${col})`;
  } else {
    throw new Error('Unsupported bulk update action.');
  }

  const placeholders = targetIds.map(() => '?').join(',');
  const result = await execute(
    `UPDATE products SET ${setSql} WHERE id IN (${placeholders})`,
    [...setParams, ...targetIds]
  );
  const affected = result.affectedRows || targetIds.length;

  await logActivity({
    adminEmail: input.adminEmail,
    action: actionLabel,
    target: `${affected} product(s)`,
    details: JSON.stringify({
      staffId: input.adminId || input.adminEmail,
      action: input.action,
      count: affected,
      productIds: targetIds,
    }),
  });

  invalidateProductCache();
  return { affected, productIds: targetIds };
}

export interface StorefrontProductQueryParams {
  category?: string;
  brand?: string;
  search?: string;
  slug?: string;
  id?: string;
  ids?: string[];
  page?: number;
  limit?: number;
  sortBy?: 'featured' | 'newest' | 'price-asc' | 'price-desc' | 'price-low' | 'price-high' | 'rating' | 'best-selling' | 'bestseller' | string;
  inStockOnly?: boolean;
  minPrice?: number;
  maxPrice?: number;
  isBestSeller?: boolean;
  isNewArrival?: boolean;
  isSale?: boolean;
  featured?: boolean;
  trending?: boolean;
  minimal?: boolean;
}

let hasIsActiveColumnCache: boolean | null = null;
async function checkHasIsActiveColumn(): Promise<boolean> {
  if (hasIsActiveColumnCache !== null) return hasIsActiveColumnCache;
  try {
    const rows = await query<RowDataPacket[]>("SHOW COLUMNS FROM products LIKE 'is_active'");
    hasIsActiveColumnCache = Array.isArray(rows) && rows.length > 0;
  } catch {
    hasIsActiveColumnCache = false;
  }
  return hasIsActiveColumnCache;
}

let hasShopStockColumnCache: boolean | null = null;
export async function checkHasShopStockColumn(): Promise<boolean> {
  if (hasShopStockColumnCache !== null) return hasShopStockColumnCache;
  try {
    const rows = await query<RowDataPacket[]>("SHOW COLUMNS FROM products LIKE 'shop_stock'");
    hasShopStockColumnCache = Array.isArray(rows) && rows.length > 0;
  } catch {
    hasShopStockColumnCache = false;
  }
  return hasShopStockColumnCache;
}

export async function getStorefrontProductsFromDb(params: StorefrontProductQueryParams = {}): Promise<{
  products: (Product & { sku: string; lowStockThreshold: number; trending?: boolean; isActive?: boolean })[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  hasMore: boolean;
}> {
  if (!isDbConfigured()) {
    throw new Error('Database is not configured.');
  }

  const conditions: string[] = [
    "(status = 'active' OR status IS NULL OR (LOWER(status) != 'inactive' AND LOWER(status) != 'archived' AND LOWER(status) != 'draft' AND LOWER(status) != 'hidden'))",
  ];
  const queryParams: any[] = [];

  const hasIsActive = await checkHasIsActiveColumn();
  if (hasIsActive) {
    conditions.push('(is_active = 1 OR is_active IS NULL)');
  }

  // Filter: specific slug
  if (params.slug) {
    conditions.push('LOWER(TRIM(slug)) = ?');
    queryParams.push(params.slug.trim().toLowerCase());
  }

  // Filter: specific single id
  if (params.id) {
    conditions.push('id = ?');
    queryParams.push(params.id.trim());
  }

  // Filter: multiple ids (up to 50, for cart & wishlist)
  if (Array.isArray(params.ids) && params.ids.length > 0) {
    const cleanIds = params.ids.slice(0, 50).map((i) => String(i).trim()).filter(Boolean);
    if (cleanIds.length > 0) {
      const placeholders = cleanIds.map(() => '?').join(',');
      conditions.push(`id IN (${placeholders})`);
      queryParams.push(...cleanIds);
    }
  }

  // Filter: category (slug, name, or slugified name - unified matching)
  if (params.category && params.category !== 'all') {
    const rawCat = decodeRouteParam(params.category);
    const catSlugSet = new Set<string>([rawCat]);
    const catNameSet = new Set<string>([rawCat]);

    const [catCounts, allCats] = await Promise.all([
      getActiveProductCategoryCountsFromDb().catch(() => []),
      getAllCategoriesFromDb().catch(() => []),
    ]);

    const matchedCatObj = allCats.find(
      (c) =>
        (c.slug || '').trim().toLowerCase() === rawCat ||
        (c.name || '').trim().toLowerCase() === rawCat ||
        (c.id || '').trim().toLowerCase() === rawCat
    );
    const matchTarget = matchedCatObj || rawCat;
    if (matchedCatObj) {
      if (matchedCatObj.slug) catSlugSet.add(matchedCatObj.slug.trim().toLowerCase());
      if (matchedCatObj.name) catNameSet.add(matchedCatObj.name.trim().toLowerCase());
    }

    for (const entry of catCounts) {
      if (matchesCategory({ category: entry.categoryName, categorySlug: entry.categorySlug }, matchTarget)) {
        if (entry.categorySlug) catSlugSet.add(entry.categorySlug.trim().toLowerCase());
        if (entry.categoryName) catNameSet.add(entry.categoryName.trim().toLowerCase());
      }
    }

    const slugVals = Array.from(catSlugSet).filter(Boolean);
    const nameVals = Array.from(catNameSet).filter(Boolean);
    const slugPlaceholders = slugVals.map(() => '?').join(',');
    const namePlaceholders = nameVals.map(() => '?').join(',');
    conditions.push(`(TRIM(LOWER(category_slug)) IN (${slugPlaceholders}) OR TRIM(LOWER(category)) IN (${namePlaceholders}))`);
    queryParams.push(...slugVals, ...nameVals);
  }

  // Filter: brand (slug, name, or slugified name - single or comma-separated - unified matching)
  if (params.brand && params.brand !== 'all') {
    const tokens = params.brand.split(',').map((b) => decodeRouteParam(b)).filter(Boolean);
    if (tokens.length > 0) {
      const brandMatchSet = new Set<string>(tokens);
      const [brandCounts, allBrands] = await Promise.all([
        getActiveProductBrandCountsFromDb().catch(() => []),
        getAllBrandsFromDb(false).catch(() => []),
      ]);

      for (const token of tokens) {
        const matchedBrandObj = allBrands.find(
          (b) =>
            (b.slug || '').trim().toLowerCase() === token ||
            (b.name || '').trim().toLowerCase() === token ||
            (b.id || '').trim().toLowerCase() === token
        );
        const matchTarget = matchedBrandObj || token;
        if (matchedBrandObj) {
          if (matchedBrandObj.name) brandMatchSet.add(matchedBrandObj.name.trim().toLowerCase());
          if (matchedBrandObj.slug) brandMatchSet.add(matchedBrandObj.slug.trim().toLowerCase());
        }
        for (const entry of brandCounts) {
          if (matchesBrand(entry.brandName, matchTarget)) {
            brandMatchSet.add(entry.brandName.trim().toLowerCase());
          }
        }
      }

      const brandVals = Array.from(brandMatchSet).filter(Boolean);
      const placeholders = brandVals.map(() => '?').join(',');
      conditions.push(`TRIM(LOWER(brand)) IN (${placeholders})`);
      queryParams.push(...brandVals);
    }
  }

  // Filter: search keyword (minimum 2 chars, case-insensitive, matches name/sku/brand/category/tags/models + typos/plurals)
  if (params.search && params.search.trim().length >= 2) {
    const [allCats, allBrands] = await Promise.all([
      getAllCategoriesFromDb().catch(() => []),
      getAllBrandsFromDb(false).catch(() => []),
    ]);
    const extraVocab = [
      ...allCats.map((c) => c.name || ''),
      ...allBrands.map((b) => b.name || ''),
    ];
    const groups = expandSearchTermGroups(params.search, extraVocab);
    for (const variants of groups) {
      const variantClauses: string[] = [];
      for (const v of variants) {
        const like = `%${v}%`;
        variantClauses.push(
          "(LOWER(name) LIKE ? OR LOWER(sku) LIKE ? OR LOWER(brand) LIKE ? OR LOWER(category) LIKE ? OR LOWER(category_slug) LIKE ? OR LOWER(COALESCE(tags, '')) LIKE ? OR LOWER(description) LIKE ? OR EXISTS (SELECT 1 FROM product_models pm WHERE pm.product_id = products.id AND (LOWER(pm.name) LIKE ? OR LOWER(pm.sku) LIKE ?)))"
        );
        queryParams.push(like, like, like, like, like, like, like, like, like);
      }
      if (variantClauses.length > 0) {
        conditions.push(`(${variantClauses.join(' OR ')})`);
      }
    }
  }

  // Filter: min price
  if (typeof params.minPrice === 'number' && !isNaN(params.minPrice) && params.minPrice > 0) {
    conditions.push('price >= ?');
    queryParams.push(params.minPrice);
  }

  // Filter: max price
  if (typeof params.maxPrice === 'number' && !isNaN(params.maxPrice) && params.maxPrice > 0) {
    conditions.push('price <= ?');
    queryParams.push(params.maxPrice);
  }

  // Filter: in stock only
  if (params.inStockOnly) {
    const hasShopStock = await checkHasShopStockColumn();
    if (hasShopStock) {
      conditions.push('(stock > 0 OR shop_stock > 0)');
    } else {
      conditions.push('stock > 0');
    }
  }

  // Filter: badges / collections
  if (params.isBestSeller) {
    conditions.push('is_best_seller = 1');
  }
  if (params.isNewArrival) {
    conditions.push('is_new_arrival = 1');
  }
  if (params.isSale) {
    conditions.push('is_sale = 1');
  }
  if (params.featured) {
    conditions.push('featured = 1');
  }
  if (params.trending) {
    conditions.push('trending = 1');
  }

  const whereClause = `WHERE ${conditions.join(' AND ')}`;

  try {
    // 1. Fast SQL COUNT
    const countSql = `SELECT COUNT(*) as total FROM products ${whereClause}`;
    const countRows = await query<RowDataPacket[]>(countSql, queryParams);
    const total = Number(countRows[0]?.total || 0);

    // Pagination bounds: default 24, max 60 for public
    const page = Math.max(1, Number(params.page) || 1);
    const limit = Math.max(1, Math.min(Number(params.limit) || 24, 60));
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const offset = (page - 1) * limit;

    // 2. SQL ORDER BY
    const isBestSellingSort = params.sortBy === 'best-selling' || params.sortBy === 'bestseller';
    let orderBy = 'created_at DESC';
    let salesJoin = '';
    let ninetyDaysAgoParam: string | null = null;
    switch (params.sortBy) {
      case 'featured':
        orderBy = 'featured DESC, created_at DESC';
        break;
      case 'newest':
        orderBy = 'created_at DESC';
        break;
      case 'price-asc':
      case 'price-low':
        // Put Price on request (price = 0) last
        orderBy = '(CASE WHEN price > 0 THEN 0 ELSE 1 END) ASC, price ASC, created_at DESC';
        break;
      case 'price-desc':
      case 'price-high':
        // Put Price on request (price = 0) last
        orderBy = '(CASE WHEN price > 0 THEN 0 ELSE 1 END) ASC, price DESC, created_at DESC';
        break;
      case 'rating':
        orderBy = 'rating DESC, review_count DESC';
        break;
      case 'best-selling':
      case 'bestseller': {
        const ninetyDaysAgo = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000)
          .toISOString()
          .slice(0, 19)
          .replace('T', ' ');
        salesJoin = `LEFT JOIN (
          SELECT oi.product_id, SUM(oi.quantity) AS sold_qty
          FROM order_items oi
          INNER JOIN orders o ON o.id = oi.order_id
          WHERE LOWER(COALESCE(o.status, 'pending')) NOT IN ('cancelled', 'refunded', 'returned', 'void', 'voided')
            AND o.created_at >= ?
          GROUP BY oi.product_id
        ) sales ON sales.product_id = products.id`;
        orderBy = 'COALESCE(sales.sold_qty, 0) DESC, is_best_seller DESC, created_at DESC';
        ninetyDaysAgoParam = ninetyDaysAgo;
        break;
      }
      default:
        orderBy = 'created_at DESC';
        break;
    }

    // 3. Paginated SQL SELECT (using numeric interpolation for safe LIMIT/OFFSET)
    const selectSql = isBestSellingSort
      ? `SELECT products.* FROM products ${salesJoin} ${whereClause} ORDER BY ${orderBy} LIMIT ${limit} OFFSET ${offset}`
      : `SELECT * FROM products ${whereClause} ORDER BY ${orderBy} LIMIT ${limit} OFFSET ${offset}`;
    const selectParams = isBestSellingSort && ninetyDaysAgoParam ? [ninetyDaysAgoParam, ...queryParams] : queryParams;
    const productRows = await query<ProductRow[]>(selectSql, selectParams);

    if (!productRows || productRows.length === 0) {
      return { products: [], total, page, limit, totalPages, hasMore: false };
    }

    const productIds = productRows.map((p) => p.id);
    const placeholders = productIds.map(() => '?').join(',');

    // 4. Batched related records query for ONLY current page product IDs (Zero N+1)
    const [modelsRows, colorsRows, mediaRows] = await Promise.all([
      query<RowDataPacket[]>(
        `SELECT * FROM product_models WHERE product_id IN (${placeholders}) ORDER BY sort_order ASC`,
        productIds
      ),
      query<RowDataPacket[]>(
        `SELECT * FROM product_colors WHERE product_id IN (${placeholders}) ORDER BY sort_order ASC`,
        productIds
      ),
      query<RowDataPacket[]>(
        `SELECT * FROM product_media WHERE product_id IN (${placeholders}) ORDER BY sort_order ASC`,
        productIds
      ),
    ]);

    let bulkRows: RowDataPacket[] = [];
    let reviewsRows: RowDataPacket[] = [];
    let reviewStatsRows: RowDataPacket[] = [];
    if (!params.minimal) {
      [bulkRows, reviewsRows] = await Promise.all([
        query<RowDataPacket[]>(
          `SELECT * FROM product_bulk_pricing WHERE product_id IN (${placeholders}) ORDER BY min_qty ASC`,
          productIds
        ),
        query<RowDataPacket[]>(
          `SELECT * FROM product_reviews WHERE product_id IN (${placeholders}) ORDER BY date DESC`,
          productIds
        ),
      ]);
    } else {
      try {
        reviewStatsRows = await query<RowDataPacket[]>(
          `SELECT product_id, COUNT(*) as cnt, AVG(rating) as avg_rating FROM product_reviews WHERE product_id IN (${placeholders}) AND verified = 1 GROUP BY product_id`,
          productIds
        );
      } catch {
        reviewStatsRows = [];
      }
    }

    // Group related by product_id
    const modelsByProd = new Map<string, ProductModelVariant[]>();
    for (const m of modelsRows) {
      const list = modelsByProd.get(m.product_id) || [];
      list.push({
        id: m.id,
        name: m.name,
        price: Number(m.price),
        compareAtPrice: m.compare_at_price !== null ? Number(m.compare_at_price) : undefined,
        wholesalePrice: m.wholesale_price !== null ? Number(m.wholesale_price) : undefined,
        superWholesalePrice: m.super_wholesale_price !== null && m.super_wholesale_price !== undefined ? Number(m.super_wholesale_price) : undefined,
        stock: Number(m.stock),
        shopStock: m.shop_stock !== undefined && m.shop_stock !== null ? Number(m.shop_stock) : 0,
        sku: m.sku || undefined,
        isActive: m.is_active !== undefined && m.is_active !== null ? Boolean(m.is_active) : true,
        images: parseJsonField<string[]>(m.images, []),
        videos: parseJsonField<string[]>(m.videos, []),
      } as any);
      modelsByProd.set(m.product_id, list);
    }

    const colorsByProd = new Map<string, ProductColorVariant[]>();
    for (const c of colorsRows) {
      const list = colorsByProd.get(c.product_id) || [];
      list.push({
        id: c.id,
        name: c.name,
        hex: c.hex || undefined,
        isActive: c.is_active !== undefined && c.is_active !== null ? Boolean(c.is_active) : true,
      });
      colorsByProd.set(c.product_id, list);
    }

    const mediaByProd = new Map<string, ProductMediaItem[]>();
    for (const med of mediaRows) {
      const list = mediaByProd.get(med.product_id) || [];
      list.push({
        id: med.id,
        url: med.url,
        type: med.media_type,
        name: med.name || undefined,
        size: med.size || undefined,
      });
      mediaByProd.set(med.product_id, list);
    }

    const bulkByProd = new Map<string, BulkPricingRule[]>();
    for (const b of bulkRows) {
      const list = bulkByProd.get(b.product_id) || [];
      list.push({
        id: b.id,
        minQty: Number(b.min_qty),
        maxQty: Number(b.max_qty),
        discountPercentage: Number(b.discount_percentage),
      });
      bulkByProd.set(b.product_id, list);
    }

    const reviewsByProd = new Map<string, ProductReview[]>();
    for (const r of reviewsRows) {
      const list = reviewsByProd.get(r.product_id) || [];
      list.push({
        id: r.id,
        author: r.author,
        rating: Number(r.rating),
        comment: r.comment,
        title: r.title || '',
        verified: Boolean(r.verified),
        date: r.date,
      });
      reviewsByProd.set(r.product_id, list);
    }

    const reviewStatsByProd = new Map<string, { count: number; rating: number }>();
    for (const rs of reviewStatsRows) {
      reviewStatsByProd.set(rs.product_id, {
        count: Number(rs.cnt) || 0,
        rating: rs.avg_rating ? Number(Number(rs.avg_rating).toFixed(1)) : 0,
      });
    }

    const allBrandsForSlug = await getAllBrandsFromDb(false).catch(() => []);
    const resolveBrandSlug = (brandName: string | undefined, fallbackSlug: string) => {
      if (!brandName) return fallbackSlug;
      const matched = allBrandsForSlug.find((b) => matchesBrand(brandName, b));
      return matched?.slug || fallbackSlug;
    };

    const products = productRows.map((row) => {
      const mapped = mapRowToProduct(
        row,
        modelsByProd.get(row.id) || [],
        colorsByProd.get(row.id) || [],
        mediaByProd.get(row.id) || [],
        bulkByProd.get(row.id) || [],
        reviewsByProd.get(row.id) || []
      );
      mapped.brandSlug = resolveBrandSlug(mapped.brand, mapped.brandSlug || '');
      if (params.minimal) {
        const stats = reviewStatsByProd.get(row.id) || { count: 0, rating: 0 };
        return {
          ...mapped,
          approvedReviewCount: stats.count,
          approvedRating: stats.rating,
        };
      }
      return mapped;
    });

    return {
      products,
      total,
      page,
      limit,
      totalPages,
      hasMore: page < totalPages,
    };
  } catch (err: any) {
    console.error('[products] getStorefrontProductsFromDb error, falling back to getAllProductsFromDb:', err);
    try {
      const allDb = await getAllProductsFromDb();
      let eligible = allDb.filter(isStorefrontVisibleProduct);
      if (params.slug) {
        const cleanSlug = params.slug.trim().toLowerCase();
        eligible = eligible.filter((p) => p.slug?.toLowerCase() === cleanSlug);
      }
      if (params.id) {
        eligible = eligible.filter((p) => p.id === params.id);
      }
      if (Array.isArray(params.ids) && params.ids.length > 0) {
        const idSet = new Set(params.ids.map(String));
        eligible = eligible.filter((p) => idSet.has(p.id));
      }
      if (params.category && params.category !== 'all') {
        eligible = eligible.filter((p) => matchesCategory(p, params.category!));
      }
      if (params.brand && params.brand !== 'all') {
        const tokens = params.brand.split(',').map((b) => b.trim()).filter(Boolean);
        eligible = eligible.filter((p) => tokens.some((t) => matchesBrand(p.brand, t)));
      }
      if (params.search && params.search.trim().length >= 2) {
        const s = params.search.trim().toLowerCase();
        eligible = eligible.filter(
          (p) =>
            (p.name || '').toLowerCase().includes(s) ||
            (p.sku || '').toLowerCase().includes(s) ||
            (p.brand || '').toLowerCase().includes(s) ||
            (p.description || '').toLowerCase().includes(s)
        );
      }
      if (typeof params.minPrice === 'number' && !isNaN(params.minPrice) && params.minPrice > 0) {
        eligible = eligible.filter((p) => Number(p.price) >= params.minPrice!);
      }
      if (typeof params.maxPrice === 'number' && !isNaN(params.maxPrice) && params.maxPrice > 0) {
        eligible = eligible.filter((p) => Number(p.price) <= params.maxPrice!);
      }
      if (params.inStockOnly) {
        eligible = eligible.filter((p) => (Number(p.stock) || 0) > 0 || (Number((p as any).shopStock) || 0) > 0);
      }
      if (params.isBestSeller) {
        eligible = eligible.filter((p) => Boolean(p.isBestSeller));
      }
      if (params.isNewArrival) {
        eligible = eligible.filter((p) => Boolean((p as any).isNewArrival));
      }
      if (params.isSale) {
        eligible = eligible.filter((p) => Boolean((p as any).isSale));
      }
      if (params.featured) {
        eligible = eligible.filter((p) => Boolean(p.featured));
      }
      if (params.trending) {
        eligible = eligible.filter((p) => Boolean((p as any).trending));
      }

      // Sort (price = 0 sorted last for price sorts)
      if (params.sortBy === 'price-asc' || params.sortBy === 'price-low') {
        eligible.sort((a, b) => {
          const pa = Number(a.price) || 0;
          const pb = Number(b.price) || 0;
          if (pa > 0 && pb > 0) return pa - pb;
          if (pa > 0 && pb <= 0) return -1;
          if (pa <= 0 && pb > 0) return 1;
          return 0;
        });
      } else if (params.sortBy === 'price-desc' || params.sortBy === 'price-high') {
        eligible.sort((a, b) => {
          const pa = Number(a.price) || 0;
          const pb = Number(b.price) || 0;
          if (pa > 0 && pb > 0) return pb - pa;
          if (pa > 0 && pb <= 0) return -1;
          if (pa <= 0 && pb > 0) return 1;
          return 0;
        });
      } else if (params.sortBy === 'rating') {
        eligible.sort((a, b) => (b.rating || 0) - (a.rating || 0));
      } else if (params.sortBy === 'featured') {
        eligible.sort((a, b) => (b.featured ? 1 : 0) - (a.featured ? 1 : 0));
      } else if (params.sortBy === 'best-selling' || params.sortBy === 'bestseller') {
        eligible.sort((a, b) => (b.isBestSeller ? 1 : 0) - (a.isBestSeller ? 1 : 0));
      } else {
        eligible.sort((a, b) => new Date((b as any).createdAt || 0).getTime() - new Date((a as any).createdAt || 0).getTime());
      }

      const total = eligible.length;
      const page = Math.max(1, Number(params.page) || 1);
      const limit = Math.max(1, Math.min(Number(params.limit) || 24, 60));
      const totalPages = Math.max(1, Math.ceil(total / limit));
      const paginated = eligible.slice((page - 1) * limit, page * limit);
      return { products: paginated, total, page, limit, totalPages, hasMore: page < totalPages };
    } catch (fallbackErr) {
      console.error('[products] getAllProductsFromDb fallback also failed:', fallbackErr);
      return { products: [], total: 0, page: 1, limit: 24, totalPages: 1, hasMore: false };
    }
  }
}

export async function getProductByIdFromDb(id: string): Promise<(Product & { sku: string; lowStockThreshold: number; trending?: boolean; isActive?: boolean }) | null> {
  if (!isDbConfigured()) {
    throw new Error('Database is not configured.');
  }

  return serverCache.getOrSet(`products:id:${id}`, async () => {
    const rows = await query<ProductRow[]>(
      'SELECT * FROM products WHERE id = ? LIMIT 1',
      [id]
    );

    if (!rows || rows.length === 0) return null;

    const [models, colors, media, bulkPricing, reviews] = await Promise.all([
      query<RowDataPacket[]>(
        'SELECT * FROM product_models WHERE product_id = ? ORDER BY sort_order ASC',
        [id]
      ),
      query<RowDataPacket[]>(
        'SELECT * FROM product_colors WHERE product_id = ? ORDER BY sort_order ASC',
        [id]
      ),
      query<RowDataPacket[]>(
        'SELECT * FROM product_media WHERE product_id = ? ORDER BY sort_order ASC',
        [id]
      ),
      query<RowDataPacket[]>(
        'SELECT * FROM product_bulk_pricing WHERE product_id = ? ORDER BY min_qty ASC',
        [id]
      ),
      query<RowDataPacket[]>(
        'SELECT * FROM product_reviews WHERE product_id = ? ORDER BY date DESC',
        [id]
      ),
    ]);

    return mapRowToProduct(
      rows[0],
      models.map((m) => ({
        id: m.id,
        name: m.name,
        price: Number(m.price),
        compareAtPrice: m.compare_at_price !== null ? Number(m.compare_at_price) : undefined,
        wholesalePrice: m.wholesale_price !== null ? Number(m.wholesale_price) : undefined,
        superWholesalePrice: m.super_wholesale_price !== null && m.super_wholesale_price !== undefined ? Number(m.super_wholesale_price) : undefined,
        stock: Number(m.stock),
        shopStock: m.shop_stock !== undefined && m.shop_stock !== null ? Number(m.shop_stock) : 0,
        sku: m.sku || undefined,
        isActive: m.is_active !== undefined && m.is_active !== null ? Boolean(m.is_active) : true,
        images: parseJsonField<string[]>(m.images, []),
        videos: parseJsonField<string[]>(m.videos, []),
      } as any)),
      colors.map((c) => ({
        id: c.id,
        name: c.name,
        hex: c.hex || undefined,
        isActive: c.is_active !== undefined && c.is_active !== null ? Boolean(c.is_active) : true,
      })),
      media.map((med) => ({
        id: med.id,
        url: med.url,
        type: med.media_type,
        name: med.name || undefined,
        size: med.size || undefined,
      })),
      bulkPricing.map((b) => ({
        id: b.id,
        minQty: Number(b.min_qty),
        maxQty: Number(b.max_qty),
        discountPercentage: Number(b.discount_percentage),
      })),
      reviews.map((r) => ({
        id: r.id,
        author: r.author,
        authorEmail: r.author_email || undefined,
        rating: Number(r.rating),
        title: r.title || '',
        comment: r.comment,
        verified: Boolean(r.verified),
        date: r.date,
      }))
    );
  }, 60000);
}

export async function getProductBySlugFromDb(slug: string): Promise<(Product & { sku: string; lowStockThreshold: number; trending?: boolean; isActive?: boolean }) | null> {
  if (!isDbConfigured()) {
    throw new Error('Database is not configured.');
  }

  const cleanSlug = slug.trim().toLowerCase();
  return serverCache.getOrSet(`products:slug:${cleanSlug}`, async () => {
    const rows = await query<ProductRow[]>(
      'SELECT * FROM products WHERE LOWER(TRIM(slug)) = ? OR LOWER(TRIM(id)) = ? LIMIT 1',
      [cleanSlug, cleanSlug]
    );

    if (!rows || rows.length === 0) return null;
    return getProductByIdFromDb(rows[0].id);
  }, 60000);
}

async function ensureUniqueProductSlug(
  conn: any,
  candidate: string,
  excludeId?: string
): Promise<string> {
  const ascii = String(candidate || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const base = ascii || `product-${Date.now()}`;
  let current = base;
  let suffix = 2;

  while (true) {
    const [rows] = excludeId
      ? await conn.query(
          'SELECT id FROM products WHERE LOWER(TRIM(slug)) = ? AND id != ? LIMIT 1',
          [current, excludeId]
        )
      : await conn.query(
          'SELECT id FROM products WHERE LOWER(TRIM(slug)) = ? LIMIT 1',
          [current]
        );
    if (!rows || rows.length === 0) {
      return current;
    }
    current = `${base}-${suffix}`;
    suffix += 1;
  }
}

export async function insertProductToDb(
  data: Partial<Product & { sku?: string; lowStockThreshold?: number; trending?: boolean }>,
  adminEmail = 'system'
): Promise<Product & { sku: string; lowStockThreshold: number; trending?: boolean; isActive?: boolean }> {
  return withTransaction(async (conn) => {
    const id = data.id || `prod-${Date.now()}`;
    const name = (data.name || 'Untitled Product').trim();
    const rawSlug = typeof data.slug === 'string' ? data.slug.trim() : '';
    const slug = await ensureUniqueProductSlug(conn, rawSlug || name);
    const sku = data.sku ? data.sku.trim().toUpperCase() : `ALH-${id}`;

    const inventoryLocation: 'WAREHOUSE' | 'SHOP' =
      data.inventoryLocation === 'SHOP' ? 'SHOP' : 'WAREHOUSE';

    // Calculate default price and stock if model selection is ON
    let finalPrice = data.price !== undefined && data.price !== null ? Number(data.price) : 0;
    let finalStock = inventoryLocation === 'SHOP' ? 0 : (data.stock !== undefined && data.stock !== null ? Number(data.stock) : 0);
    let finalShopStock = data.shopStock !== undefined && data.shopStock !== null ? Number(data.shopStock) : 0;

    if (data.enableModelSelection && Array.isArray(data.models) && data.models.length > 0) {
      const activeModels = data.models.filter((m) => m.isActive !== false);
      if (activeModels.length > 0 && (!finalPrice || finalPrice <= 0)) {
        finalPrice = activeModels[0].price;
      }
      if (inventoryLocation === 'SHOP') {
        finalStock = 0;
        const totalShopModelStock = activeModels.reduce((acc, m) => acc + (m.shopStock ?? 0), 0);
        if (totalShopModelStock > 0 && (!finalShopStock || finalShopStock <= 0)) {
          finalShopStock = totalShopModelStock;
        }
      } else {
        const totalModelStock = activeModels.reduce((acc, m) => acc + (m.stock ?? 0), 0);
        if (totalModelStock > 0 && (!finalStock || finalStock <= 0)) {
          finalStock = totalModelStock;
        }
      }
    }

    const compareAtPrice = data.compareAtPrice !== undefined && data.compareAtPrice !== null ? Number(data.compareAtPrice) : null;
    const wholesalePrice = data.wholesalePrice !== undefined && data.wholesalePrice !== null && Number(data.wholesalePrice) > 0
      ? Number(data.wholesalePrice)
      : null;
    const superWholesalePrice = data.superWholesalePrice !== undefined && data.superWholesalePrice !== null && Number(data.superWholesalePrice) > 0
      ? Number(data.superWholesalePrice)
      : null;
    const discountPercentage = data.discountPercentage !== undefined && data.discountPercentage !== null ? Number(data.discountPercentage) : null;
    const lowStockThreshold = data.lowStockThreshold !== undefined && data.lowStockThreshold !== null ? Number(data.lowStockThreshold) : 5;
    const status = data.status || 'active';
    const isActive = (data as any).isActive !== undefined ? ((data as any).isActive ? 1 : 0) : 1;

    await conn.execute(
      `INSERT INTO products (
        id, slug, name, tagline, description, long_description,
        price, compare_at_price, wholesale_price, super_wholesale_price, discount_percentage,
        category, category_slug, brand, origin, sku, stock, shop_stock, low_stock_threshold,
        rating, review_count, status, is_active, is_new, is_new_arrival,
        is_best_seller, is_sale, featured, trending,
        enable_model_selection, enable_color_selection,
        specifications, features, tags, variants, shipping_info, returns_info
      ) VALUES (
        ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?,
        ?, ?, ?, ?, ?, ?
      )`,
      [
        id,
        slug,
        name,
        data.tagline || null,
        data.description || '',
        data.longDescription || null,
        finalPrice,
        compareAtPrice,
        wholesalePrice,
        superWholesalePrice,
        discountPercentage,
        data.category || 'Accessories',
        data.categorySlug || 'accessories',
        data.brand || 'Al-Hamd',
        (data as any).origin || 'Pakistan',
        sku,
        finalStock,
        finalShopStock,
        lowStockThreshold,
        data.rating || 5.0,
        data.reviewCount || 0,
        status,
        isActive,
        data.isNew ? 1 : 0,
        data.isNewArrival ? 1 : 0,
        data.isBestSeller ? 1 : 0,
        data.isSale ? 1 : 0,
        data.featured ? 1 : 0,
        data.trending ? 1 : 0,
        data.enableModelSelection ? 1 : 0,
        data.enableColorSelection ? 1 : 0,
        // Technical specifications serialized into valid JSON string to satisfy CHECK (json_valid(specifications))
        serializeSpecifications(data.specifications),
        data.features ? JSON.stringify(data.features) : null,
        data.tags ? JSON.stringify(data.tags) : null,
        data.variants ? JSON.stringify(data.variants) : null,
        data.shippingInfo || null,
        data.returnsInfo || null,
      ]
    );

    // Insert Media
    const rawImages = Array.isArray(data.images) && data.images.length > 0
      ? data.images
      : Array.isArray(data.media)
        ? data.media.filter((m: any) => m && (m.type === 'image' || !m.type)).map((m: any) => typeof m === 'string' ? m : m.url)
        : [];

    const rawVideos = Array.isArray(data.videos) && data.videos.length > 0
      ? data.videos
      : Array.isArray(data.media)
        ? data.media.filter((m: any) => m && m.type === 'video').map((m: any) => typeof m === 'string' ? m : m.url)
        : [];

    const safeImages = await ensureSafeMediaUrls(rawImages, 'products');
    const safeVideos = await ensureSafeMediaUrls(rawVideos, 'products');

    if (safeImages.length > 0) {
      let sortOrder = 0;
      for (const imgUrl of safeImages) {
        if (!imgUrl || !imgUrl.trim()) continue;
        await conn.execute(
          `INSERT INTO product_media (id, product_id, media_type, url, sort_order)
           VALUES (?, ?, 'image', ?, ?)`,
          [`med-${id}-${sortOrder}`, id, imgUrl.trim(), sortOrder]
        );
        sortOrder++;
      }
    }

    if (safeVideos.length > 0) {
      let sortOrder = 100;
      for (const vidUrl of safeVideos) {
        if (!vidUrl || !vidUrl.trim()) continue;
        await conn.execute(
          `INSERT INTO product_media (id, product_id, media_type, url, sort_order)
           VALUES (?, ?, 'video', ?, ?)`,
          [`med-vid-${id}-${sortOrder}`, id, vidUrl.trim(), sortOrder]
        );
        sortOrder++;
      }
    }

    // Insert Models
    if (Array.isArray(data.models)) {
      let sortOrder = 0;
      for (const model of data.models) {
        const modelId = model.id || `mod-${id}-${sortOrder}`;
        const modelImages = await ensureSafeMediaUrls(Array.isArray(model.images) ? model.images : [], 'products');
        const modelVideos = await ensureSafeMediaUrls(Array.isArray(model.videos) ? model.videos : [], 'products');
        await conn.execute(
          `INSERT INTO product_models (
            id, product_id, name, price, compare_at_price, wholesale_price, super_wholesale_price, stock, shop_stock, sku, is_active, images, videos, sort_order
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            modelId,
            id,
            model.name,
            Number(model.price) || 0,
            model.compareAtPrice !== undefined ? Number(model.compareAtPrice) : null,
            model.wholesalePrice !== undefined ? Number(model.wholesalePrice) : null,
            model.superWholesalePrice !== undefined ? Number(model.superWholesalePrice) : null,
            Number(model.stock) || 0,
            Number((model as any).shopStock) || 0,
            model.sku || null,
            model.isActive !== false ? 1 : 0,
            modelImages.length > 0 ? JSON.stringify(modelImages) : null,
            modelVideos.length > 0 ? JSON.stringify(modelVideos) : null,
            sortOrder,
          ]
        );
        sortOrder++;
      }
    }

    // Insert Colors
    if (Array.isArray(data.colors)) {
      let sortOrder = 0;
      for (const color of data.colors) {
        const colorId = color.id || `col-${id}-${sortOrder}`;
        await conn.execute(
          `INSERT INTO product_colors (id, product_id, name, hex, is_active, sort_order)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [
            colorId,
            id,
            color.name,
            color.hex || null,
            color.isActive !== false ? 1 : 0,
            sortOrder,
          ]
        );
        sortOrder++;
      }
    }

    // Log activity
    await logActivity({
      adminEmail,
      action: 'Created Product',
      target: name,
      details: `SKU: ${sku}, Price: Rs. ${finalPrice}, Stock: ${finalStock}`,
    });

    invalidateProductCache();
    return getProductByIdFromDb(id) as Promise<any>;
  });
}

export async function updateProductInDb(
  id: string,
  updates: Partial<Product & { sku?: string; lowStockThreshold?: number; trending?: boolean }>,
  adminEmail = 'system'
): Promise<Product & { sku: string; lowStockThreshold: number; trending?: boolean; isActive?: boolean }> {
  return withTransaction(async (conn) => {
    const existing = await getProductByIdFromDb(id);
    if (!existing) {
      throw new Error(`Product with ID "${id}" was not found.`);
    }

    const name = updates.name !== undefined ? updates.name.trim() : existing.name;
    const requestedSlug = updates.slug !== undefined ? updates.slug.trim() : (existing.slug || '').trim();
    const slug = requestedSlug
      ? await ensureUniqueProductSlug(conn, requestedSlug, id)
      : await ensureUniqueProductSlug(conn, name, id);
    const sku = updates.sku !== undefined ? updates.sku.trim().toUpperCase() : existing.sku;
    const finalPrice = updates.price !== undefined ? Number(updates.price) : existing.price;
    const compareAtPrice = updates.compareAtPrice !== undefined ? (updates.compareAtPrice !== null ? Number(updates.compareAtPrice) : null) : (existing.compareAtPrice || null);
    const wholesalePrice = updates.wholesalePrice !== undefined ? (updates.wholesalePrice !== null && Number(updates.wholesalePrice) > 0 ? Number(updates.wholesalePrice) : null) : (existing.wholesalePrice || null);
    const superWholesalePrice = updates.superWholesalePrice !== undefined ? (updates.superWholesalePrice !== null && Number(updates.superWholesalePrice) > 0 ? Number(updates.superWholesalePrice) : null) : (existing.superWholesalePrice || null);
    const discountPercentage = updates.discountPercentage !== undefined ? (updates.discountPercentage !== null ? Number(updates.discountPercentage) : null) : (existing.discountPercentage || null);
    const finalStock = updates.stock !== undefined ? Number(updates.stock) : existing.stock;
    // shop_stock can be independently set; default to existing value if not updated
    const finalShopStock = updates.shopStock !== undefined ? Number(updates.shopStock) : (existing.shopStock ?? 0);
    const lowStockThreshold = updates.lowStockThreshold !== undefined ? Number(updates.lowStockThreshold) : existing.lowStockThreshold;
    const status = updates.status !== undefined ? updates.status : existing.status;
    const isActive = (updates as any).isActive !== undefined ? ((updates as any).isActive ? 1 : 0) : (existing.isActive ? 1 : 0);

    // Technical specifications: serialize into valid JSON string to satisfy CHECK (json_valid(specifications)).
    // - When updates.specifications is explicitly provided (even as empty string to clear), serialize it directly.
    // - When updates.specifications is undefined (admin updated another field), preserve existing specifications as valid JSON.
    let mergedSpecsJson: string;
    if (updates.specifications !== undefined) {
      mergedSpecsJson = serializeSpecifications(updates.specifications);
    } else {
      mergedSpecsJson = serializeSpecifications(existing.specifications);
    }

    await conn.execute(
      `UPDATE products SET
        slug = ?, name = ?, tagline = ?, description = ?, long_description = ?,
        price = ?, compare_at_price = ?, wholesale_price = ?, super_wholesale_price = ?, discount_percentage = ?,
        category = ?, category_slug = ?, brand = ?, origin = ?, sku = ?, stock = ?, shop_stock = ?, low_stock_threshold = ?,
        status = ?, is_active = ?, is_new = ?, is_new_arrival = ?,
        is_best_seller = ?, is_sale = ?, featured = ?, trending = ?,
        enable_model_selection = ?, enable_color_selection = ?,
        specifications = ?, features = ?, tags = ?, variants = ?, shipping_info = ?, returns_info = ?
      WHERE id = ?`,
      [
        slug,
        name,
        updates.tagline !== undefined ? updates.tagline : (existing.tagline || null),
        updates.description !== undefined ? updates.description : existing.description,
        updates.longDescription !== undefined ? updates.longDescription : (existing.longDescription || null),
        finalPrice,
        compareAtPrice,
        wholesalePrice,
        superWholesalePrice,
        discountPercentage,
        updates.category !== undefined ? updates.category : existing.category,
        updates.categorySlug !== undefined ? updates.categorySlug : existing.categorySlug,
        updates.brand !== undefined ? updates.brand : existing.brand,
        (updates as any).origin !== undefined ? (updates as any).origin : ((existing as any).origin || 'Pakistan'),
        sku,
        finalStock,
        finalShopStock,
        lowStockThreshold,
        status,
        isActive,
        (updates.isNew !== undefined ? updates.isNew : existing.isNew) ? 1 : 0,
        (updates.isNewArrival !== undefined ? updates.isNewArrival : existing.isNewArrival) ? 1 : 0,
        (updates.isBestSeller !== undefined ? updates.isBestSeller : existing.isBestSeller) ? 1 : 0,
        (updates.isSale !== undefined ? updates.isSale : existing.isSale) ? 1 : 0,
        (updates.featured !== undefined ? updates.featured : existing.featured) ? 1 : 0,
        (updates.trending !== undefined ? updates.trending : existing.trending) ? 1 : 0,
        (updates.enableModelSelection !== undefined ? updates.enableModelSelection : existing.enableModelSelection) ? 1 : 0,
        (updates.enableColorSelection !== undefined ? updates.enableColorSelection : existing.enableColorSelection) ? 1 : 0,
        mergedSpecsJson,
        updates.features !== undefined ? JSON.stringify(updates.features) : (existing.features ? JSON.stringify(existing.features) : null),
        updates.tags !== undefined ? JSON.stringify(updates.tags) : (existing.tags ? JSON.stringify(existing.tags) : null),
        updates.variants !== undefined ? JSON.stringify(updates.variants) : (existing.variants ? JSON.stringify(existing.variants) : null),
        updates.shippingInfo !== undefined ? updates.shippingInfo : (existing.shippingInfo || null),
        updates.returnsInfo !== undefined ? updates.returnsInfo : (existing.returnsInfo || null),
        id,
      ]
    );

    // Update media if provided
    if (updates.images !== undefined || updates.videos !== undefined || updates.media !== undefined) {
      await conn.execute('DELETE FROM product_media WHERE product_id = ?', [id]);
      const imagesToSave = updates.images !== undefined
        ? updates.images
        : Array.isArray(updates.media)
          ? updates.media.filter((m: any) => m && (m.type === 'image' || !m.type)).map((m: any) => typeof m === 'string' ? m : m.url)
          : existing.images;
      const videosToSave = updates.videos !== undefined
        ? updates.videos
        : Array.isArray(updates.media)
          ? updates.media.filter((m: any) => m && m.type === 'video').map((m: any) => typeof m === 'string' ? m : m.url)
          : (existing.videos || []);

      const safeImages = await ensureSafeMediaUrls(imagesToSave, 'products');
      const safeVideos = await ensureSafeMediaUrls(videosToSave, 'products');

      let sortOrder = 0;
      for (const imgUrl of safeImages) {
        if (!imgUrl || !imgUrl.trim()) continue;
        await conn.execute(
          `INSERT INTO product_media (id, product_id, media_type, url, sort_order)
           VALUES (?, ?, 'image', ?, ?)`,
          [`med-${id}-${sortOrder}`, id, imgUrl.trim(), sortOrder]
        );
        sortOrder++;
      }
      for (const vidUrl of safeVideos) {
        if (!vidUrl || !vidUrl.trim()) continue;
        await conn.execute(
          `INSERT INTO product_media (id, product_id, media_type, url, sort_order)
           VALUES (?, ?, 'video', ?, ?)`,
          [`med-vid-${id}-${sortOrder}`, id, vidUrl.trim(), sortOrder]
        );
        sortOrder++;
      }
    }

    // Update models if provided
    if (updates.models !== undefined) {
      await conn.execute('DELETE FROM product_models WHERE product_id = ?', [id]);
      let sortOrder = 0;
      for (const model of updates.models) {
        const modelId = model.id || `mod-${id}-${sortOrder}`;
        const modelImages = await ensureSafeMediaUrls(Array.isArray(model.images) ? model.images : [], 'products');
        const modelVideos = await ensureSafeMediaUrls(Array.isArray(model.videos) ? model.videos : [], 'products');
        await conn.execute(
          `INSERT INTO product_models (
            id, product_id, name, price, compare_at_price, wholesale_price, super_wholesale_price, stock, shop_stock, sku, is_active, images, videos, sort_order
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            modelId,
            id,
            model.name,
            Number(model.price) || 0,
            model.compareAtPrice !== undefined ? Number(model.compareAtPrice) : null,
            model.wholesalePrice !== undefined ? Number(model.wholesalePrice) : null,
            model.superWholesalePrice !== undefined ? Number(model.superWholesalePrice) : null,
            Number(model.stock) || 0,
            Number((model as any).shopStock) || 0,
            model.sku || null,
            model.isActive !== false ? 1 : 0,
            modelImages.length > 0 ? JSON.stringify(modelImages) : null,
            modelVideos.length > 0 ? JSON.stringify(modelVideos) : null,
            sortOrder,
          ]
        );
        sortOrder++;
      }
    }

    // Update colors if provided
    if (updates.colors !== undefined) {
      await conn.execute('DELETE FROM product_colors WHERE product_id = ?', [id]);
      let sortOrder = 0;
      for (const color of updates.colors) {
        const colorId = color.id || `col-${id}-${sortOrder}`;
        await conn.execute(
          `INSERT INTO product_colors (id, product_id, name, hex, is_active, sort_order)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [
            colorId,
            id,
            color.name,
            color.hex || null,
            color.isActive !== false ? 1 : 0,
            sortOrder,
          ]
        );
        sortOrder++;
      }
    }

    await logActivity({
      adminEmail,
      action: 'Updated Product',
      target: name,
      details: `Updated details for SKU: ${sku}`,
    });

    invalidateProductCache();
    return getProductByIdFromDb(id) as Promise<any>;
  });
}

export async function deleteProductInDb(
  id: string,
  adminEmail = 'system'
): Promise<boolean> {
  const existing = await getProductByIdFromDb(id);
  if (!existing) return false;

  await execute('DELETE FROM products WHERE id = ?', [id]);

  await logActivity({
    adminEmail,
    action: 'Deleted Product',
    target: existing.name,
    details: `Permanently removed SKU: ${existing.sku || 'N/A'} (ID: ${id})`,
  });

  invalidateProductCache();
  return true;
}

export async function adjustStockInDb(
  productId: string,
  delta: number,
  reason = 'Inventory adjustment',
  adminEmail = 'system',
  modelName?: string
): Promise<{ success: boolean; newStock: number }> {
  return withTransaction(async (conn) => {
    const [rows] = await conn.query<ProductRow[]>(
      'SELECT id, name, sku, stock FROM products WHERE id = ? LIMIT 1 FOR UPDATE',
      [productId]
    );

    if (!rows || rows.length === 0) {
      throw new Error(`Product ${productId} not found.`);
    }

    const prod = rows[0];
    const prevStock = Number(prod.stock);
    const newStock = Math.max(0, prevStock + delta);

    await conn.execute(
      'UPDATE products SET stock = ? WHERE id = ?',
      [newStock, productId]
    );

    // If specific model specified, adjust model stock as well
    if (modelName) {
      const [modRows] = await conn.query<RowDataPacket[]>(
        'SELECT id, stock FROM product_models WHERE product_id = ? AND (name = ? OR id = ?) LIMIT 1 FOR UPDATE',
        [productId, modelName, modelName]
      );
      if (modRows && modRows.length > 0) {
        const mPrev = Number(modRows[0].stock);
        const mNew = Math.max(0, mPrev + delta);
        await conn.execute(
          'UPDATE product_models SET stock = ? WHERE id = ?',
          [mNew, modRows[0].id]
        );

        // Recalculate parent product stock to prevent parent-child desync
        const [sumRows] = await conn.query<RowDataPacket[]>(
          'SELECT SUM(stock) as total FROM product_models WHERE product_id = ?',
          [productId]
        );
        if (sumRows && sumRows.length > 0) {
          const totalStock = Number(sumRows[0].total) || 0;
          await conn.execute(
            'UPDATE products SET stock = ? WHERE id = ?',
            [totalStock, productId]
          );
        }
      }
    }

    await recordInventoryLog({
      productId,
      productName: prod.name,
      sku: prod.sku || `ALH-${productId}`,
      changeAmount: delta,
      previousStock: prevStock,
      newStock,
      reason: modelName ? `${reason} (Model: ${modelName})` : reason,
      adminEmail,
    });

    invalidateProductCache();
    return { success: true, newStock };
  });
}
