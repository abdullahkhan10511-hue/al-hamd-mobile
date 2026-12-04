import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { requireAdmin } from '@/lib/db/requireAdmin';
import { isDbConfigured, query, execute } from '@/lib/db/mysql';
import { getAllCategoriesFromDb, invalidateCategoryCache } from '@/lib/db/repositories/categories';
import { invalidateProductCache } from '@/lib/db/repositories/products';
import { matchesCategory } from '@/lib/catalog/matching';
import { RowDataPacket } from 'mysql2/promise';

const SUGGESTED_SLUG_MAP: Record<string, string> = {
  chargers: 'charger',
  earbuds: 'earburds',
  light: 'glow-light',
  'ring-light': 'led-ring-light-stand',
};

export async function GET(request: NextRequest) {
  const auth = await requireAdmin(request, ['categories.view', 'categories.manage', 'products.view']);
  if (!auth.ok) return auth.response;

  try {
    if (!isDbConfigured()) {
      return NextResponse.json({ success: true, groups: [] });
    }

    const [categories, productRows] = await Promise.all([
      getAllCategoriesFromDb(),
      query<RowDataPacket[]>(
        "SELECT id, name, category, category_slug FROM products WHERE status != 'archived' OR status IS NULL"
      ),
    ]);

    const grouped = new Map<
      string,
      {
        categoryName: string;
        categorySlug: string;
        count: number;
        suggestedTargetSlug: string | null;
        sampleProducts: Array<{ id: string; name: string }>;
      }
    >();

    for (const row of productRows || []) {
      const prodCat = {
        category: String(row.category || '').trim(),
        categorySlug: String(row.category_slug || '').trim(),
      };
      const matched = categories.some((c) => matchesCategory(prodCat, c));
      if (matched) continue;

      const key = `${prodCat.categorySlug.toLowerCase()}||${prodCat.category.toLowerCase()}`;
      const existing = grouped.get(key);
      if (existing) {
        existing.count += 1;
        if (existing.sampleProducts.length < 5) {
          existing.sampleProducts.push({ id: String(row.id), name: String(row.name || '') });
        }
      } else {
        const slugLower = prodCat.categorySlug.toLowerCase();
        grouped.set(key, {
          categoryName: prodCat.category || '(empty)',
          categorySlug: prodCat.categorySlug || '(empty)',
          count: 1,
          suggestedTargetSlug: SUGGESTED_SLUG_MAP[slugLower] || null,
          sampleProducts: [{ id: String(row.id), name: String(row.name || '') }],
        });
      }
    }

    const groups = Array.from(grouped.values()).sort((a, b) => b.count - a.count);
    return NextResponse.json({ success: true, groups });
  } catch (err: any) {
    console.error('Error fetching unknown category products:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to inspect unknown categories.' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireAdmin(request, ['categories.manage', 'products.edit']);
  if (!auth.ok) return auth.response;

  try {
    if (!isDbConfigured()) {
      return NextResponse.json({ success: false, error: 'Database is not configured.' }, { status: 503 });
    }

    const body = await request.json();
    const sourceSlug = String(body?.sourceCategorySlug || '').trim();
    const sourceName = String(body?.sourceCategoryName || '').trim();
    const targetCategoryId = String(body?.targetCategoryId || '').trim();

    if (!targetCategoryId) {
      return NextResponse.json({ success: false, error: 'Target category is required.' }, { status: 400 });
    }

    const categories = await getAllCategoriesFromDb();
    const target = categories.find((c) => c.id === targetCategoryId || c.slug === targetCategoryId);
    if (!target) {
      return NextResponse.json({ success: false, error: 'Target category not found.' }, { status: 404 });
    }

    const normalizedSourceSlug = sourceSlug === '(empty)' ? '' : sourceSlug.toLowerCase();
    const normalizedSourceName = sourceName === '(empty)' ? '' : sourceName.toLowerCase();

    const result = await execute(
      `UPDATE products
       SET category = ?, category_slug = ?
       WHERE LOWER(TRIM(COALESCE(category_slug, ''))) = ?
         AND LOWER(TRIM(COALESCE(category, ''))) = ?`,
      [target.name, target.slug, normalizedSourceSlug, normalizedSourceName]
    );

    invalidateCategoryCache();
    invalidateProductCache();
    try {
      revalidatePath('/categories');
      revalidatePath(`/category/${target.slug}`);
      revalidatePath('/shop');
    } catch {}

    return NextResponse.json({
      success: true,
      movedCount: Number(result?.affectedRows || 0),
      targetCategory: { id: target.id, name: target.name, slug: target.slug },
    });
  } catch (err: any) {
    console.error('Error moving unknown category products:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to move products.' },
      { status: 500 }
    );
  }
}

