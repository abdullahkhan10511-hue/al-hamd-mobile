import { NextRequest, NextResponse } from 'next/server';
import { RowDataPacket } from 'mysql2/promise';
import { requireAdmin } from '@/lib/db/requireAdmin';
import { isDbConfigured, query } from '@/lib/db/mysql';
import { getAllCustomersFromDb } from '@/lib/db/repositories/customers';
import { sanitizeCustomer } from '@/lib/customerSanitizer';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(request: NextRequest) {
  try {
    const auth = await requireAdmin(request, ['customers.view', 'customers.manage', 'orders.view']);
    if (!auth.ok) return auth.response;

    if (!isDbConfigured()) {
      return NextResponse.json(
        { success: false, error: 'Database is not configured.' },
        { status: 503, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const [rawCustomers, guestRows, orderAggRows] = await Promise.all([
      getAllCustomersFromDb(),
      query<RowDataPacket[]>(
        `SELECT COUNT(DISTINCT TRIM(customer_phone)) AS cnt
         FROM orders
         WHERE (customer_id IS NULL OR TRIM(customer_id) = '')
           AND customer_phone IS NOT NULL
           AND TRIM(customer_phone) != ''`
      ),
      query<RowDataPacket[]>(
        `SELECT
          customer_id,
          LOWER(TRIM(COALESCE(customer_email, ''))) AS email_key,
          COUNT(*) AS order_count,
          COALESCE(SUM(CASE WHEN LOWER(TRIM(COALESCE(status, ''))) NOT IN ('cancelled', 'canceled', 'returned', 'void', 'voided') THEN total ELSE 0 END), 0) AS total_spent
         FROM orders
         GROUP BY customer_id, LOWER(TRIM(COALESCE(customer_email, '')))`
      ),
    ]);

    const byId = new Map<string, { orders: number; spent: number }>();
    const byEmail = new Map<string, { orders: number; spent: number }>();
    for (const r of orderAggRows) {
      const cnt = Number(r.order_count || 0);
      const spent = Number(r.total_spent || 0);
      if (r.customer_id) {
        const prev = byId.get(r.customer_id) || { orders: 0, spent: 0 };
        byId.set(r.customer_id, { orders: prev.orders + cnt, spent: prev.spent + spent });
      }
      if (r.email_key) {
        const prev = byEmail.get(r.email_key) || { orders: 0, spent: 0 };
        byEmail.set(r.email_key, { orders: prev.orders + cnt, spent: prev.spent + spent });
      }
    }

    const customers = rawCustomers.map((c) => {
      const sanitized = sanitizeCustomer(c);
      const aggById = byId.get(c.id);
      const aggByEmail = c.email ? byEmail.get(c.email.toLowerCase().trim()) : undefined;
      const totalOrders = Math.max(Number(sanitized.totalOrders || 0), aggById?.orders || aggByEmail?.orders || 0);
      const totalSpent = Math.max(Number(sanitized.totalSpent || 0), aggById?.spent || aggByEmail?.spent || 0);
      return {
        ...sanitized,
        totalOrders,
        totalSpent,
      };
    });

    return NextResponse.json(
      {
        success: true,
        customers,
        total: customers.length,
        guestPhoneCount: Number(guestRows[0]?.cnt || 0),
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    console.error('[GET /api/admin/customers] Error:', err);
    return NextResponse.json(
      { success: false, error: 'Failed to load customers.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}

