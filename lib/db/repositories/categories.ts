import 'server-only';
import { query, execute, isDbConfigured } from '../mysql';
import { Category } from '@/types';
import { RowDataPacket } from 'mysql2/promise';
import { logActivity } from '@/lib/db/repositories/activity';
import { deduplicateCategoriesById } from '@/lib/utils';
import { ensureSafeMediaUrl } from '../serverMedia';
import { serverCache } from '@/lib/cache/memoryCache';
import { slugifyCatalogValue, matchesCategory, decodeRouteParam } from '@/lib/catalog/matching';

export function invalidateCategoryCache(): void {
  serverCache.invalidate('categories');
}

interface CategoryRow extends RowDataPacket {
  id: string;
  name: string;
  slug: string;
  image: string;
  description: string | null;
  product_count: number;
  status: 'active' | 'inactive' | 'archived';
  is_active: number;
  featured: number;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

function mapRowToCategory(row: CategoryRow & { live_product_count?: number }): Category {
  const count = row.live_product_count !== undefined && row.live_product_count !== null
    ? Number(row.live_product_count)
    : Number(row.product_count || 0);
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    image: row.image,
    description: row.description || '',
    productCount: count,
    status: (typeof row.status === 'string' && row.status.trim() ? row.status.trim().toLowerCase() : 'active') as Category['status'],
    isActive: row.is_active !== undefined && row.is_active !== null ? Boolean(Number(row.is_active)) : (typeof row.status !== 'string' || row.status.trim().toLowerCase() === 'active'),
    featured: Boolean(row.featured),
  };
}

/**
 * Fetches grouped active product category pairs and counts using canonical matching rules.
 */
export async function getActiveProductCategoryCountsFromDb(collectionFilter?: {
  isBestSeller?: boolean;
  isNewArrival?: boolean;
  isSale?: boolean;
}): Promise<Array<{ categoryName: string; categorySlug: string; count: number }>> {
  if (!isDbConfigured()) return [];
  const cacheKey = collectionFilter?.isBestSeller
    ? 'categories:prod-counts:best'
    : collectionFilter?.isNewArrival
    ? 'categories:prod-counts:new'
    : collectionFilter?.isSale
    ? 'categories:prod-counts:sale'
    : 'categories:prod-counts:all';

  return serverCache.getOrSet(cacheKey, async () => {
    let flagClause = '';
    if (collectionFilter?.isBestSeller) flagClause = ' AND is_best_seller = 1';
    else if (collectionFilter?.isNewArrival) flagClause = ' AND is_new_arrival = 1';
    else if (collectionFilter?.isSale) flagClause = ' AND is_sale = 1';

    const rows = await query<RowDataPacket[]>(
      `SELECT TRIM(COALESCE(category, '')) AS cat_name,
              TRIM(COALESCE(category_slug, '')) AS cat_slug,
              COUNT(*) AS cnt
       FROM products
       WHERE (status = 'active' OR status IS NULL OR (LOWER(status) != 'inactive' AND LOWER(status) != 'archived' AND LOWER(status) != 'draft' AND LOWER(status) != 'hidden'))
         AND (is_active = 1 OR is_active IS NULL)
         ${flagClause}
       GROUP BY TRIM(COALESCE(category, '')), TRIM(COALESCE(category_slug, ''))`
    );
    return (rows || []).map((r) => ({
      categoryName: String(r.cat_name || '').trim(),
      categorySlug: String(r.cat_slug || '').trim(),
      count: Number(r.cnt || 0),
    }));
  }, 60000);
}

export async function getAllCategoriesFromDb(collectionFilter?: {
  isBestSeller?: boolean;
  isNewArrival?: boolean;
  isSale?: boolean;
}): Promise<Category[]> {
  if (!isDbConfigured()) {
    throw new Error('Database is not configured.');
  }

  const cacheKey = collectionFilter?.isBestSeller
    ? 'categories:best-seller'
    : collectionFilter?.isNewArrival
    ? 'categories:new-arrival'
    : collectionFilter?.isSale
    ? 'categories:sale'
    : 'categories:all';

  return serverCache.getOrSet(cacheKey, async () => {
    const rows = await query<CategoryRow[]>(
      'SELECT * FROM categories ORDER BY sort_order ASC, name ASC'
    );
    const catCounts = await getActiveProductCategoryCountsFromDb(collectionFilter).catch(() => []);

    let list = rows.map((row) => {
      const cat = mapRowToCategory(row);
      const count = catCounts.reduce((sum, entry) => {
        return matchesCategory(
          { category: entry.categoryName, categorySlug: entry.categorySlug },
          cat
        )
          ? sum + entry.count
          : sum;
      }, 0);
      return {
        ...cat,
        productCount: count,
      };
    });

    if (collectionFilter?.isBestSeller || collectionFilter?.isNewArrival || collectionFilter?.isSale) {
      list = list.filter((c) => (c.productCount || 0) > 0);
    }
    return deduplicateCategoriesById(list);
  }, 60000);
}

export async function getCategoryByIdFromDb(id: string): Promise<Category | null> {
  if (!isDbConfigured()) {
    throw new Error('Database is not configured.');
  }

  return serverCache.getOrSet(`categories:id:${id}`, async () => {
    const rows = await query<CategoryRow[]>(
      'SELECT * FROM categories WHERE id = ? LIMIT 1',
      [id]
    );

    if (!rows || rows.length === 0) return null;
    return mapRowToCategory(rows[0]);
  }, 60000);
}

export async function getCategoryBySlugFromDb(slug: string): Promise<Category | null> {
  if (!isDbConfigured()) {
    throw new Error('Database is not configured.');
  }

  const cleanSlug = decodeRouteParam(slug);
  if (!cleanSlug) return null;

  return serverCache.getOrSet(`categories:slug:${cleanSlug}`, async () => {
    const allCats = await getAllCategoriesFromDb();
    const direct = allCats.find((c) => {
      const cSlug = (c.slug || '').trim().toLowerCase();
      const cName = (c.name || '').trim().toLowerCase();
      const cId = (c.id || '').trim().toLowerCase();
      return (
        cSlug === cleanSlug ||
        cName === cleanSlug ||
        cId === cleanSlug ||
        slugifyCatalogValue(c.name) === cleanSlug ||
        slugifyCatalogValue(cSlug) === cleanSlug
      );
    });
    if (direct) return direct;

    // Virtual category fallback: if products have category/category_slug without a row in categories table
    const catCounts = await getActiveProductCategoryCountsFromDb().catch(() => []);
    const matchingEntries = catCounts.filter((e) =>
      matchesCategory({ category: e.categoryName, categorySlug: e.categorySlug }, cleanSlug)
    );
    if (matchingEntries.length > 0) {
      const primary = matchingEntries[0];
      const displayName = primary.categoryName || primary.categorySlug || cleanSlug;
      const canonicalSlug = primary.categorySlug || slugifyCatalogValue(displayName) || cleanSlug;
      const totalCount = matchingEntries.reduce((sum, e) => sum + e.count, 0);
      return {
        id: `virtual-cat-${canonicalSlug}`,
        name: displayName,
        slug: canonicalSlug,
        image: '',
        description: '',
        productCount: totalCount,
        status: 'active',
        isActive: true,
      };
    }

    return null;
  }, 60000);
}

export async function insertCategoryToDb(
  data: Partial<Category>,
  adminEmail = 'system'
): Promise<Category> {
  const id = data.id || `cat-${Date.now()}`;
  const name = (data.name || '').trim();
  const slug = (data.slug || name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')).trim();
  const safeImage =
    (await ensureSafeMediaUrl(data.image, 'categories')) ||
    'https://images.unsplash.com/photo-1583863788434-e58a36330cf0?q=80&w=600&auto=format&fit=crop';
  const description = data.description || '';
  const status = data.status || 'active';
  const isActive = (data as any).isActive !== undefined ? ((data as any).isActive ? 1 : 0) : (status === 'active' ? 1 : 0);
  const featured = data.featured ? 1 : 0;

  await execute(
    `INSERT INTO categories (id, name, slug, image, description, product_count, status, is_active, featured)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, name, slug, safeImage, description, data.productCount || 0, status, isActive, featured]
  );

  await logActivity({
    adminEmail,
    action: 'Created Category',
    target: name,
    details: `Slug: ${slug} (ID: ${id})`,
  });

  invalidateCategoryCache();
  return (await getCategoryByIdFromDb(id))!;
}

export async function updateCategoryInDb(
  id: string,
  updates: Partial<Category>,
  adminEmail = 'system'
): Promise<Category> {
  const existing = await getCategoryByIdFromDb(id);
  if (!existing) {
    throw new Error(`Category with ID "${id}" was not found.`);
  }

  const name = updates.name !== undefined ? updates.name.trim() : existing.name;
  const slug = updates.slug !== undefined ? updates.slug.trim().toLowerCase() : existing.slug;
  const image =
    updates.image !== undefined
      ? (await ensureSafeMediaUrl(updates.image, 'categories')) || existing.image
      : existing.image;
  const description = updates.description !== undefined ? updates.description : existing.description;
  const status = updates.status !== undefined ? updates.status : existing.status;
  const isActive = (updates as any).isActive !== undefined ? ((updates as any).isActive ? 1 : 0) : (updates.status !== undefined ? (status === 'active' ? 1 : 0) : (existing.isActive ? 1 : 0));
  const featured = updates.featured !== undefined ? (updates.featured ? 1 : 0) : (existing.featured ? 1 : 0);

  await execute(
    `UPDATE categories SET
      name = ?, slug = ?, image = ?, description = ?, status = ?, is_active = ?, featured = ?
     WHERE id = ?`,
    [name, slug, image, description, status, isActive, featured, id]
  );

  await logActivity({
    adminEmail,
    action: 'Updated Category',
    target: name,
    details: `Updated Category details for slug: ${slug}`,
  });

  invalidateCategoryCache();
  return (await getCategoryByIdFromDb(id))!;
}

export async function deleteCategoryInDb(
  id: string,
  adminEmail = 'system'
): Promise<boolean> {
  const existing = await getCategoryByIdFromDb(id);
  if (!existing) return false;

  await execute('DELETE FROM categories WHERE id = ?', [id]);

  await logActivity({
    adminEmail,
    action: 'Deleted Category',
    target: existing.name,
    details: `Permanently removed category (Slug: ${existing.slug})`,
  });

  invalidateCategoryCache();
  return true;
}
