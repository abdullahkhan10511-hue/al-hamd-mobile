import { DEFAULT_PRODUCT_IMAGE } from '@/lib/utils';

/**
 * Pure Pricing Check evaluator (client- & server-safe, no DB).
 * Uses the EXACT same positive-number & product-vs-model fallback logic as lib/billing/tierPrice.ts:
 *   - Empty, 0, negative or non-numeric prices count as "not set" (missing).
 *   - A product counts as priced for a tier if the price is set on the product OR on any active model.
 *   - Model price takes precedence over product price (same as resolveTierUnitPrice).
 *   - Warnings list only missing tiers (equal or higher tier prices are allowed).
 */

export type PriceSource = 'model' | 'product' | 'none';

export type PricingWarningCode =
  | 'missing_retail'
  | 'missing_wholesale'
  | 'missing_super_wholesale';

export interface PricingWarning {
  code: PricingWarningCode;
  label: string;
}

export interface PricingCheckModelInput {
  name?: string | null;
  price?: number | string | null;
  wholesalePrice?: number | string | null;
  superWholesalePrice?: number | string | null;
  isActive?: boolean | number | null;
  images?: string[] | null;
}

export interface PricingCheckProductInput {
  id: string;
  name: string;
  slug?: string | null;
  image?: string | null;
  images?: string[] | null;
  category?: string | null;
  categorySlug?: string | null;
  brand?: string | null;
  sku?: string | null;
  price?: number | string | null;
  wholesalePrice?: number | string | null;
  superWholesalePrice?: number | string | null;
  status?: string | null;
  isActive?: boolean | number | null;
  enableModelSelection?: boolean | number | null;
  models?: PricingCheckModelInput[];
}

export interface PricingCheckRow {
  id: string;
  name: string;
  slug: string;
  image: string | null;
  images: string[];
  category: string;
  categorySlug: string;
  brand: string;
  sku: string;
  retailPrice: number;
  retailSource: PriceSource;
  wholesalePrice: number | null;
  wholesaleSource: PriceSource;
  superWholesalePrice: number | null;
  superWholesaleSource: PriceSource;
  hasRetail: boolean;
  hasWholesale: boolean;
  hasSuperWholesale: boolean;
  warnings: PricingWarning[];
  modelCount: number;
}

export interface PricingCheckSummary {
  totalActive: number;
  withRetail: number;
  withWholesale: number;
  withSuperWholesale: number;
  missingRetail: number;
  missingWholesale: number;
  missingSuperWholesale: number;
  withNeither: number;
  withWarnings: number;
}

export type PricingCheckFilter =
  | 'all'
  | 'missing_retail'
  | 'missing_wholesale'
  | 'missing_super_wholesale'
  | 'missing_both';

const positive = (v: unknown): number | null => {
  const n = Number(v);
  return v !== null && v !== undefined && v !== '' && Number.isFinite(n) && n > 0 ? n : null;
};

function isActiveProduct(p: PricingCheckProductInput): boolean {
  if (p.status && p.status !== 'active') return false;
  if (p.isActive === false || p.isActive === 0) return false;
  return true;
}

function isActiveModel(m: PricingCheckModelInput): boolean {
  return m.isActive !== false && m.isActive !== 0;
}

export function normalizePricingCheckImageUrl(src: unknown): string | null {
  if (typeof src !== 'string') return null;
  const trimmed = src.trim();
  if (!trimmed || trimmed === DEFAULT_PRODUCT_IMAGE) return null;
  if (trimmed.startsWith('uploads/')) return `/${trimmed}`;
  return trimmed;
}

function resolveProductImageCandidates(p: PricingCheckProductInput): string[] {
  const urls: string[] = [];
  const pushValid = (src: unknown) => {
    const normalized = normalizePricingCheckImageUrl(src);
    if (normalized && !urls.includes(normalized)) {
      urls.push(normalized);
    }
  };

  if (Array.isArray(p.images)) {
    p.images.forEach(pushValid);
  }
  if (p.image) {
    pushValid(p.image);
  }
  if (Array.isArray(p.models)) {
    for (const m of p.models) {
      if (m && Array.isArray(m.images)) {
        m.images.forEach(pushValid);
      }
    }
  }

  return urls;
}

export function evaluateProductPricing(p: PricingCheckProductInput): PricingCheckRow {
  const activeModels = Array.isArray(p.models) ? p.models.filter(isActiveModel) : [];

  const prodRetail = positive(p.price);
  const prodWholesale = positive(p.wholesalePrice);
  const prodSuper = positive(p.superWholesalePrice);

  const modelRetails = activeModels.map((m) => positive(m.price)).filter((n): n is number => n !== null);
  const modelWholesales = activeModels.map((m) => positive(m.wholesalePrice)).filter((n): n is number => n !== null);
  const modelSupers = activeModels.map((m) => positive(m.superWholesalePrice)).filter((n): n is number => n !== null);

  // Retail: model price when any active model has one, else product price
  let retailPrice = 0;
  let retailSource: PriceSource = 'none';
  if (modelRetails.length > 0) {
    retailPrice = Math.min(...modelRetails);
    retailSource = 'model';
  } else if (prodRetail !== null) {
    retailPrice = prodRetail;
    retailSource = 'product';
  }

  // Wholesale: model wholesale_price -> product wholesale_price (same order as tierPrice.ts)
  let wholesalePrice: number | null = null;
  let wholesaleSource: PriceSource = 'none';
  if (modelWholesales.length > 0) {
    wholesalePrice = Math.min(...modelWholesales);
    wholesaleSource = 'model';
  } else if (prodWholesale !== null) {
    wholesalePrice = prodWholesale;
    wholesaleSource = 'product';
  }

  // Super-Wholesale: model super_wholesale_price -> product super_wholesale_price (same order as tierPrice.ts)
  let superWholesalePrice: number | null = null;
  let superWholesaleSource: PriceSource = 'none';
  if (modelSupers.length > 0) {
    superWholesalePrice = Math.min(...modelSupers);
    superWholesaleSource = 'model';
  } else if (prodSuper !== null) {
    superWholesalePrice = prodSuper;
    superWholesaleSource = 'product';
  }

  const hasRetail = retailPrice > 0;
  const hasWholesale = wholesalePrice !== null;
  const hasSuperWholesale = superWholesalePrice !== null;

  // Warnings: report ONLY missing price tiers (equal or higher prices are fine)
  const warnings: PricingWarning[] = [];
  if (!hasRetail) {
    warnings.push({ code: 'missing_retail', label: 'Missing: Retail' });
  }
  if (!hasWholesale) {
    warnings.push({ code: 'missing_wholesale', label: 'Missing: Wholesale' });
  }
  if (!hasSuperWholesale) {
    warnings.push({ code: 'missing_super_wholesale', label: 'Missing: Super-Wholesale' });
  }

  const images = resolveProductImageCandidates(p);

  return {
    id: p.id,
    name: p.name || 'Unnamed Product',
    slug: p.slug || '',
    image: images[0] || null,
    images,
    category: p.category || 'Uncategorized',
    categorySlug: p.categorySlug || '',
    brand: p.brand || '',
    sku: p.sku || '',
    retailPrice,
    retailSource,
    wholesalePrice,
    wholesaleSource,
    superWholesalePrice,
    superWholesaleSource,
    hasRetail,
    hasWholesale,
    hasSuperWholesale,
    warnings,
    modelCount: activeModels.length,
  };
}

export interface EvaluatePricingCheckOptions {
  filter?: PricingCheckFilter;
  search?: string;
  category?: string;
  page?: number;
  pageSize?: number;
  summaryOnly?: boolean;
}

export interface PricingCheckResult {
  summary: PricingCheckSummary;
  categories: string[];
  pagination: {
    page: number;
    pageSize: number;
    totalItems: number;
    totalPages: number;
  };
  items: PricingCheckRow[];
}

export function evaluatePricingCheck(
  products: PricingCheckProductInput[],
  options: EvaluatePricingCheckOptions = {}
): PricingCheckResult {
  const activeRows: PricingCheckRow[] = [];
  const categorySet = new Set<string>();

  let withRetail = 0;
  let withWholesale = 0;
  let withSuperWholesale = 0;
  let missingRetail = 0;
  let missingWholesale = 0;
  let missingSuperWholesale = 0;
  let withNeither = 0;
  let withWarnings = 0;

  for (const p of products) {
    if (!isActiveProduct(p)) continue;
    const row = evaluateProductPricing(p);
    activeRows.push(row);
    if (row.category) categorySet.add(row.category);

    if (row.hasRetail) withRetail++;
    else missingRetail++;

    if (row.hasWholesale) withWholesale++;
    else missingWholesale++;

    if (row.hasSuperWholesale) withSuperWholesale++;
    else missingSuperWholesale++;

    if (!row.hasWholesale && !row.hasSuperWholesale) withNeither++;
    if (row.warnings.length > 0) withWarnings++;
  }

  const summary: PricingCheckSummary = {
    totalActive: activeRows.length,
    withRetail,
    withWholesale,
    withSuperWholesale,
    missingRetail,
    missingWholesale,
    missingSuperWholesale,
    withNeither,
    withWarnings,
  };

  const categories = Array.from(categorySet).sort((a, b) => a.localeCompare(b));

  if (options.summaryOnly) {
    return {
      summary,
      categories,
      pagination: { page: 1, pageSize: 50, totalItems: activeRows.length, totalPages: 1 },
      items: [],
    };
  }

  const filter: PricingCheckFilter = options.filter || 'all';
  const search = (options.search || '').trim().toLowerCase();
  const category = (options.category || '').trim().toLowerCase();

  const filtered = activeRows.filter((row) => {
    if (filter === 'missing_retail' && row.hasRetail) return false;
    if (filter === 'missing_wholesale' && row.hasWholesale) return false;
    if (filter === 'missing_super_wholesale' && row.hasSuperWholesale) return false;
    if (filter === 'missing_both' && (row.hasWholesale || row.hasSuperWholesale)) return false;

    if (category && category !== 'all') {
      const catName = row.category.toLowerCase();
      const catSlug = row.categorySlug.toLowerCase();
      if (catName !== category && catSlug !== category) return false;
    }

    if (search) {
      const hay = `${row.name} ${row.category} ${row.brand} ${row.sku}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }

    return true;
  });

  const pageSize = Math.min(Math.max(Number(options.pageSize) || 50, 1), 100);
  const totalItems = filtered.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const page = Math.min(Math.max(Number(options.page) || 1, 1), totalPages);
  const start = (page - 1) * pageSize;
  const items = filtered.slice(start, start + pageSize);

  return {
    summary,
    categories,
    pagination: {
      page,
      pageSize,
      totalItems,
      totalPages,
    },
    items,
  };
}
