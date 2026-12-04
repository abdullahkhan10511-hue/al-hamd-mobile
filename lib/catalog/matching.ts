import type { Product, Category } from '@/types';
import type { Brand } from '@/types/admin';

/**
 * Canonical slugify function used everywhere for brands, categories,
 * SQL matching, URL generation, and sitemaps.
 * Handles spaces, dots, &, /, apostrophes, and preserves Urdu/Arabic script.
 */
export function slugifyStrictAscii(value?: string | null): string {
  if (!value || typeof value !== 'string') return '';
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function getProductHref(product: { id?: string | null; slug?: string | null }): string {
  const cleanSlug = typeof product?.slug === 'string' ? product.slug.trim() : '';
  if (cleanSlug) {
    return `/product/${encodeURIComponent(cleanSlug)}`;
  }
  return `/p/${encodeURIComponent(String(product?.id || ''))}`;
}

export function getCategoryHref(slug?: string | null): string {
  return `/category/${encodeURIComponent(String(slug || '').trim())}`;
}

export function getBrandHref(slug?: string | null): string {
  return `/brand/${encodeURIComponent(String(slug || '').trim())}`;
}

export function slugifyCatalogValue(value?: string | null): string {
  if (!value || typeof value !== 'string') return '';
  return value
    .normalize('NFC')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06FF]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Safely decodes, trims, and lowercases a URL route parameter.
 */
export function decodeRouteParam(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '';
  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    decoded = raw;
  }
  return decoded.trim().replace(/^\/+|\/+$/g, '').toLowerCase();
}

/**
 * Canonical brand matcher:
 * TRIM(LOWER(products.brand)) = TRIM(LOWER(brand.name))
 * OR slugify(products.brand) = brand.slug
 * OR TRIM(LOWER(products.brand)) = brand.slug
 */
export function matchesBrand(
  productBrand: string | null | undefined,
  target: { name?: string | null; slug?: string | null } | string
): boolean {
  if (!productBrand || typeof productBrand !== 'string') return false;
  const pTrimmed = productBrand.trim().toLowerCase();
  if (!pTrimmed) return false;
  const pSlug = slugifyCatalogValue(productBrand);

  if (typeof target === 'string') {
    const tDecoded = decodeRouteParam(target);
    if (!tDecoded) return false;
    const tSlug = slugifyCatalogValue(tDecoded);
    return (
      pTrimmed === tDecoded ||
      (pSlug !== '' && (pSlug === tDecoded || pSlug === tSlug))
    );
  }

  const tName = (target.name || '').trim().toLowerCase();
  const tSlug = (target.slug || '').trim().toLowerCase() || slugifyCatalogValue(target.name);
  const tNameSlug = slugifyCatalogValue(target.name);

  if (tName && pTrimmed === tName) return true;
  if (tSlug && (pTrimmed === tSlug || pSlug === tSlug)) return true;
  if (tNameSlug && pSlug === tNameSlug) return true;
  return false;
}

/**
 * Canonical category matcher:
 * products.category_slug = category.slug
 * OR slugify(products.category) = category.slug
 * OR TRIM(LOWER(products.category)) = TRIM(LOWER(category.name))
 */
export function matchesCategory(
  product: {
    category?: string | null;
    categorySlug?: string | null;
    categoryId?: string | null;
  },
  target: { id?: string | null; name?: string | null; slug?: string | null } | string
): boolean {
  const pCat = (product.category || '').trim().toLowerCase();
  const pCatSlug = (product.categorySlug || '').trim().toLowerCase();
  const pCatId = (product.categoryId || '').toString().trim().toLowerCase();
  const pSlugFromName = slugifyCatalogValue(product.category);
  const pSlugFromSlug = slugifyCatalogValue(product.categorySlug);

  if (typeof target === 'string') {
    const tDecoded = decodeRouteParam(target);
    if (!tDecoded) return false;
    const tSlug = slugifyCatalogValue(tDecoded);
    return (
      (pCat !== '' && (pCat === tDecoded || pSlugFromName === tDecoded || pSlugFromName === tSlug)) ||
      (pCatSlug !== '' && (pCatSlug === tDecoded || pSlugFromSlug === tDecoded || pSlugFromSlug === tSlug)) ||
      (pCatId !== '' && pCatId === tDecoded)
    );
  }

  const tId = (target.id || '').trim().toLowerCase();
  const tName = (target.name || '').trim().toLowerCase();
  const tSlug = (target.slug || '').trim().toLowerCase() || slugifyCatalogValue(target.name);
  const tNameSlug = slugifyCatalogValue(target.name);

  if (tSlug && (pCatSlug === tSlug || pSlugFromSlug === tSlug || pSlugFromName === tSlug || pCat === tSlug)) {
    return true;
  }
  if (tName && (pCat === tName || pCatSlug === tName)) {
    return true;
  }
  if (tNameSlug && (pSlugFromName === tNameSlug || pSlugFromSlug === tNameSlug)) {
    return true;
  }
  if (tId && (pCatId === tId || pCat === tId || pCatSlug === tId)) {
    return true;
  }
  return false;
}

export function getBrandCanonicalSlug(brand: { slug?: string | null; name?: string | null }): string {
  const s = (brand.slug || '').trim().toLowerCase();
  return s || slugifyCatalogValue(brand.name);
}

export function getCategoryCanonicalSlug(category: { slug?: string | null; name?: string | null }): string {
  const s = (category.slug || '').trim().toLowerCase();
  return s || slugifyCatalogValue(category.name);
}

export interface CatalogMismatchReport {
  unmatchedProductBrands: Array<{ brandName: string; slug: string; productCount: number }>;
  unmatchedProductCategories: Array<{ categoryName: string; categorySlug: string; slug: string; productCount: number }>;
  brandSlugMismatches: Array<{ id: string; name: string; storedSlug: string; expectedSlug: string }>;
  categorySlugMismatches: Array<{ id: string; name: string; storedSlug: string; expectedSlug: string }>;
}

/**
 * Read-only diagnostic helper: reports brand/category mismatches without modifying DB rows.
 */
export function buildCatalogMismatchReport(
  brands: Brand[],
  categories: Category[],
  products: Product[]
): CatalogMismatchReport {
  const brandCounts = new Map<string, { brandName: string; count: number }>();
  const catCounts = new Map<string, { categoryName: string; categorySlug: string; count: number }>();

  for (const p of products) {
    if (p.brand && p.brand.trim()) {
      const matched = brands.some((b) => matchesBrand(p.brand, b));
      if (!matched) {
        const key = p.brand.trim().toLowerCase();
        const prev = brandCounts.get(key);
        brandCounts.set(key, {
          brandName: p.brand.trim(),
          count: (prev?.count || 0) + 1,
        });
      }
    }

    if ((p.category && p.category.trim()) || (p.categorySlug && p.categorySlug.trim())) {
      const matched = categories.some((c) => matchesCategory(p, c));
      if (!matched) {
        const name = (p.category || p.categorySlug || '').trim();
        const slug = (p.categorySlug || '').trim();
        const key = `${name.toLowerCase()}::${slug.toLowerCase()}`;
        const prev = catCounts.get(key);
        catCounts.set(key, {
          categoryName: name,
          categorySlug: slug,
          count: (prev?.count || 0) + 1,
        });
      }
    }
  }

  return {
    unmatchedProductBrands: Array.from(brandCounts.values()).map((v) => ({
      brandName: v.brandName,
      slug: slugifyCatalogValue(v.brandName),
      productCount: v.count,
    })),
    unmatchedProductCategories: Array.from(catCounts.values()).map((v) => ({
      categoryName: v.categoryName,
      categorySlug: v.categorySlug,
      slug: v.categorySlug || slugifyCatalogValue(v.categoryName),
      productCount: v.count,
    })),
    brandSlugMismatches: brands
      .filter((b) => {
        const expected = slugifyCatalogValue(b.name);
        return b.slug && expected && b.slug.trim().toLowerCase() !== expected;
      })
      .map((b) => ({
        id: b.id,
        name: b.name,
        storedSlug: b.slug,
        expectedSlug: slugifyCatalogValue(b.name),
      })),
    categorySlugMismatches: categories
      .filter((c) => {
        const expected = slugifyCatalogValue(c.name);
        return c.slug && expected && c.slug.trim().toLowerCase() !== expected;
      })
      .map((c) => ({
        id: c.id,
        name: c.name,
        storedSlug: c.slug,
        expectedSlug: slugifyCatalogValue(c.name),
      })),
  };
}

/**
 * Shared active-product predicate matching storefront SQL visibility rules.
 */
export function isActiveCatalogProduct(p: {
  status?: string | null;
  isActive?: boolean | null;
}): boolean {
  if (!p) return false;
  if (p.isActive === false) return false;
  const st = typeof p.status === 'string' ? p.status.trim().toLowerCase() : 'active';
  return st !== 'inactive' && st !== 'archived' && st !== 'draft' && st !== 'hidden';
}

/**
 * Shared category product counter used by /categories, /api/categories, and /category/[slug].
 */
export function countActiveProductsForCategory(
  category: { id?: string | null; name?: string | null; slug?: string | null },
  products: Array<{
    category?: string | null;
    categorySlug?: string | null;
    categoryId?: string | null;
    status?: string | null;
    isActive?: boolean | null;
  }>
): number {
  let count = 0;
  for (const p of products) {
    if (isActiveCatalogProduct(p) && matchesCategory(p, category)) {
      count += 1;
    }
  }
  return count;
}
