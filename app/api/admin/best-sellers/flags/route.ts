import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { requireAdmin } from '@/lib/db/requireAdmin';
import { isDbConfigured, query, execute } from '@/lib/db/mysql';
import { invalidateProductCache } from '@/lib/db/repositories/products';
import { RowDataPacket } from 'mysql2/promise';

export async function GET(request: NextRequest) {
  const auth = await requireAdmin(request, ['products.view', 'products.edit']);
  if (!auth.ok) return auth.response;

  try {
    if (!isDbConfigured()) {
      return NextResponse.json({ success: true, flaggedCount: 0, totalProducts: 0 });
    }
    const rows = await query<RowDataPacket[]>(
      'SELECT COUNT(*) AS total, SUM(CASE WHEN is_best_seller = 1 THEN 1 ELSE 0 END) AS flagged FROM products'
    );
    return NextResponse.json({
      success: true,
      totalProducts: Number(rows?.[0]?.total || 0),
      flaggedCount: Number(rows?.[0]?.flagged || 0),
    });
  } catch (err: any) {
    console.error('Error reading best seller flags:', err);
    return NextResponse.json({ success: false, error: 'Failed to inspect best seller flags.' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireAdmin(request, ['products.edit', 'products.manage']);
  if (!auth.ok) return auth.response;

  try {
    if (!isDbConfigured()) {
      return NextResponse.json({ success: false, error: 'Database is not configured.' }, { status: 503 });
    }

    const result = await execute('UPDATE products SET is_best_seller = 0 WHERE is_best_seller = 1');
    invalidateProductCache();
    try {
      revalidatePath('/');
      revalidatePath('/best-sellers');
      revalidatePath('/shop');
    } catch {}

    return NextResponse.json({
      success: true,
      unflaggedCount: Number(result?.affectedRows || 0),
    });
  } catch (err: any) {
    console.error('Error bulk unflagging best sellers:', err);
    return NextResponse.json({ success: false, error: 'Failed to clear best seller flags.' }, { status: 500 });
  }
}

