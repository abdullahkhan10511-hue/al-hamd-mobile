import 'server-only';
import fs from 'fs';
import { RowDataPacket } from 'mysql2/promise';
import { query, isDbConfigured } from '../mysql';
import { serverCache } from '@/lib/cache/memoryCache';
import { getDataFilePath } from '@/lib/storage/dataDir';
import { checkHasShopStockColumn } from './products';

export const DASHBOARD_CACHE_KEY = 'admin:dashboard:summary';
const DASHBOARD_CACHE_TTL_MS = 60_000;

export function invalidateDashboardCache(): void {
  serverCache.invalidate(DASHBOARD_CACHE_KEY);
}

const EXCLUDED_ORDER_STATUSES_SQL =
  "LOWER(TRIM(COALESCE(status, ''))) NOT IN ('cancelled', 'canceled', 'returned', 'void', 'voided')";

const EXCLUDED_ORDER_STATUSES_ALIASED_SQL =
  "LOWER(TRIM(COALESCE(o.status, ''))) NOT IN ('cancelled', 'canceled', 'returned', 'void', 'voided')";

const ACTIVE_PRODUCT_SQL =
  "LOWER(TRIM(COALESCE(status, 'active'))) = 'active' AND COALESCE(is_active, 1) = 1";

export interface DashboardMetricBlock<T> {
  ok: boolean;
  error?: string;
  data: T | null;
}

export interface DashboardNotificationItem {
  id: string;
  title: string;
  message: string;
  type: 'order' | 'inquiry' | 'stock';
  href: string;
  timestamp: string;
}

export interface DashboardSummary {
  generatedAt: string;
  products: DashboardMetricBlock<{
    activeCount: number;
    totalCount: number;
  }>;
  sales: DashboardMetricBlock<{
    lifetimeTotal: number;
    todayTotal: number;
    todayOrderCount: number;
    onlineTotal: number;
    posTotal: number;
    todayOnlineTotal: number;
    todayPosTotal: number;
  }>;
  orders: DashboardMetricBlock<{
    total: number;
    pending: number;
    processing: number;
    delivered: number;
    cancelled: number;
  }>;
  customers: DashboardMetricBlock<{
    registeredCount: number;
    guestPhoneCount: number;
  }>;
  inventory: DashboardMetricBlock<{
    hasShopStock: boolean;
    warehouseLowStock: number;
    warehouseOutOfStock: number;
    shopLowStock: number | null;
    shopOutOfStock: number | null;
  }>;
  inquiries: DashboardMetricBlock<{
    tableMissing: boolean;
    total: number | null;
    newCount: number | null;
    fallbackCount: number;
  }>;
  salesOverview: DashboardMetricBlock<{
    weeks: Array<{
      label: string;
      weekStart: string;
      revenue: number;
      orderCount: number;
    }>;
  }>;
  topSelling: DashboardMetricBlock<{
    items: Array<{
      productId: string;
      name: string;
      sku: string;
      units: number;
      revenue: number;
      image: string;
    }>;
  }>;
  recentOrders: DashboardMetricBlock<{
    items: Array<{
      id: string;
      customerName: string;
      customerEmail: string;
      customerPhone: string;
      city: string;
      createdAt: string;
      itemCount: number;
      total: number;
      paymentStatus: string;
      status: string;
    }>;
  }>;
  notifications: DashboardMetricBlock<{
    unreadCount: number;
    items: DashboardNotificationItem[];
  }>;
}

function toSqlUtcDateTime(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}`;
}

/**
 * Computes [startUtc, endUtc) for "today" in Asia/Karachi (UTC+05:00).
 */
export function getKarachiTodayUtcWindow(now = new Date()): {
  karachiDate: string;
  startUtc: string;
  endUtc: string;
} {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Karachi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const karachiDate = formatter.format(now); // YYYY-MM-DD
  const [y, m, d] = karachiDate.split('-').map(Number);
  // 00:00:00 Asia/Karachi (UTC+5) is 19:00:00 UTC on previous day
  const startMs = Date.UTC(y, m - 1, d, 0, 0, 0) - 5 * 3600 * 1000;
  const endMs = startMs + 24 * 3600 * 1000;
  return {
    karachiDate,
    startUtc: toSqlUtcDateTime(new Date(startMs)),
    endUtc: toSqlUtcDateTime(new Date(endMs)),
  };
}

function readFallbackInquiries(): Array<{ id: string; name?: string; status?: string; createdAt?: string }> {
  try {
    const filePath = getDataFilePath('inquiries-fallback.jsonl');
    if (!fs.existsSync(filePath)) return [];
    const lines = fs
      .readFileSync(filePath, 'utf8')
      .split(/\r?\n/)
      .filter((l) => l.trim().length > 0);
    const items: Array<{ id: string; name?: string; status?: string; createdAt?: string }> = [];
    for (const line of lines) {
      try {
        const parsed = JSON.parse(line);
        if (parsed && parsed.id) items.push(parsed);
      } catch {
        // ignore malformed fallback line
      }
    }
    return items;
  } catch {
    return [];
  }
}

function isMissingTableError(err: any): boolean {
  return (
    err?.code === 'ER_NO_SUCH_TABLE' ||
    err?.errno === 1146 ||
    /doesn't exist|no such table/i.test(String(err?.message || ''))
  );
}

export async function getAdminDashboardSummaryFromDb(forceFresh = false): Promise<DashboardSummary> {
  if (!isDbConfigured()) {
    throw new Error('Database is not configured.');
  }

  if (forceFresh) {
    invalidateDashboardCache();
  }

  return serverCache.getOrSet(
    DASHBOARD_CACHE_KEY,
    async () => {
      const now = new Date();
      const { startUtc, endUtc } = getKarachiTodayUtcWindow(now);
      const thirtyDaysAgoSql = toSqlUtcDateTime(new Date(now.getTime() - 30 * 24 * 3600 * 1000));
      const fiftySixDaysAgoSql = toSqlUtcDateTime(new Date(now.getTime() - 56 * 24 * 3600 * 1000));

      const [
        products,
        sales,
        orders,
        customers,
        inventory,
        inquiries,
        salesOverview,
        topSelling,
        recentOrders,
      ] = await Promise.all([
        // 1. Catalog products
        (async (): Promise<DashboardSummary['products']> => {
          try {
            const rows = await query<RowDataPacket[]>(
              `SELECT
                COUNT(*) AS total_count,
                SUM(CASE WHEN ${ACTIVE_PRODUCT_SQL} THEN 1 ELSE 0 END) AS active_count
               FROM products`
            );
            const row = rows[0] || {};
            return {
              ok: true,
              data: {
                activeCount: Number(row.active_count || 0),
                totalCount: Number(row.total_count || 0),
              },
            };
          } catch (err) {
            console.error('[Dashboard] products query failed:', err);
            return { ok: false, error: 'Could not load', data: null };
          }
        })(),

        // 2. Sales (lifetime + today in Asia/Karachi, online + POS, excluding cancelled/returned)
        (async (): Promise<DashboardSummary['sales']> => {
          try {
            const rows = await query<RowDataPacket[]>(
              `SELECT
                COALESCE(SUM(CASE WHEN ${EXCLUDED_ORDER_STATUSES_SQL} THEN total ELSE 0 END), 0) AS lifetime_total,
                COALESCE(SUM(CASE WHEN ${EXCLUDED_ORDER_STATUSES_SQL} AND UPPER(COALESCE(order_source, 'ONLINE')) = 'ONLINE' THEN total ELSE 0 END), 0) AS online_total,
                COALESCE(SUM(CASE WHEN ${EXCLUDED_ORDER_STATUSES_SQL} AND UPPER(COALESCE(order_source, 'ONLINE')) = 'POS' THEN total ELSE 0 END), 0) AS pos_total,
                COALESCE(SUM(CASE WHEN ${EXCLUDED_ORDER_STATUSES_SQL} AND created_at >= ? AND created_at < ? THEN total ELSE 0 END), 0) AS today_total,
                COALESCE(SUM(CASE WHEN ${EXCLUDED_ORDER_STATUSES_SQL} AND created_at >= ? AND created_at < ? AND UPPER(COALESCE(order_source, 'ONLINE')) = 'ONLINE' THEN total ELSE 0 END), 0) AS today_online_total,
                COALESCE(SUM(CASE WHEN ${EXCLUDED_ORDER_STATUSES_SQL} AND created_at >= ? AND created_at < ? AND UPPER(COALESCE(order_source, 'ONLINE')) = 'POS' THEN total ELSE 0 END), 0) AS today_pos_total,
                SUM(CASE WHEN ${EXCLUDED_ORDER_STATUSES_SQL} AND created_at >= ? AND created_at < ? THEN 1 ELSE 0 END) AS today_order_count
               FROM orders`,
              [startUtc, endUtc, startUtc, endUtc, startUtc, endUtc, startUtc, endUtc]
            );
            const row = rows[0] || {};
            return {
              ok: true,
              data: {
                lifetimeTotal: Number(row.lifetime_total || 0),
                todayTotal: Number(row.today_total || 0),
                todayOrderCount: Number(row.today_order_count || 0),
                onlineTotal: Number(row.online_total || 0),
                posTotal: Number(row.pos_total || 0),
                todayOnlineTotal: Number(row.today_online_total || 0),
                todayPosTotal: Number(row.today_pos_total || 0),
              },
            };
          } catch (err) {
            console.error('[Dashboard] sales query failed:', err);
            return { ok: false, error: 'Could not load', data: null };
          }
        })(),

        // 3. Orders breakdown
        (async (): Promise<DashboardSummary['orders']> => {
          try {
            const rows = await query<RowDataPacket[]>(
              `SELECT
                COUNT(*) AS total,
                SUM(CASE WHEN LOWER(TRIM(COALESCE(status, ''))) = 'pending' THEN 1 ELSE 0 END) AS pending_count,
                SUM(CASE WHEN LOWER(TRIM(COALESCE(status, ''))) IN ('processing', 'confirmed', 'packed', 'shipped', 'out for delivery') THEN 1 ELSE 0 END) AS processing_count,
                SUM(CASE WHEN LOWER(TRIM(COALESCE(status, ''))) = 'delivered' THEN 1 ELSE 0 END) AS delivered_count,
                SUM(CASE WHEN LOWER(TRIM(COALESCE(status, ''))) IN ('cancelled', 'canceled', 'returned', 'void', 'voided') THEN 1 ELSE 0 END) AS cancelled_count
               FROM orders`
            );
            const row = rows[0] || {};
            return {
              ok: true,
              data: {
                total: Number(row.total || 0),
                pending: Number(row.pending_count || 0),
                processing: Number(row.processing_count || 0),
                delivered: Number(row.delivered_count || 0),
                cancelled: Number(row.cancelled_count || 0),
              },
            };
          } catch (err) {
            console.error('[Dashboard] orders query failed:', err);
            return { ok: false, error: 'Could not load', data: null };
          }
        })(),

        // 4. Customers (registered accounts + unique guest phone numbers)
        (async (): Promise<DashboardSummary['customers']> => {
          try {
            const [regRows, guestRows] = await Promise.all([
              query<RowDataPacket[]>('SELECT COUNT(*) AS cnt FROM customers'),
              query<RowDataPacket[]>(
                `SELECT COUNT(DISTINCT TRIM(customer_phone)) AS cnt
                 FROM orders
                 WHERE (customer_id IS NULL OR TRIM(customer_id) = '')
                   AND customer_phone IS NOT NULL
                   AND TRIM(customer_phone) != ''`
              ),
            ]);
            return {
              ok: true,
              data: {
                registeredCount: Number(regRows[0]?.cnt || 0),
                guestPhoneCount: Number(guestRows[0]?.cnt || 0),
              },
            };
          } catch (err) {
            console.error('[Dashboard] customers query failed:', err);
            return { ok: false, error: 'Could not load', data: null };
          }
        })(),

        // 5. Inventory (active products: warehouse & shop stock separately)
        (async (): Promise<DashboardSummary['inventory']> => {
          try {
            const hasShopStock = await checkHasShopStockColumn();
            const shopSelect = hasShopStock
              ? `,
                SUM(CASE WHEN ${ACTIVE_PRODUCT_SQL} AND shop_stock > 0 AND shop_stock <= COALESCE(low_stock_threshold, 5) THEN 1 ELSE 0 END) AS shop_low,
                SUM(CASE WHEN ${ACTIVE_PRODUCT_SQL} AND COALESCE(shop_stock, 0) <= 0 THEN 1 ELSE 0 END) AS shop_out`
              : '';
            const rows = await query<RowDataPacket[]>(
              `SELECT
                SUM(CASE WHEN ${ACTIVE_PRODUCT_SQL} AND stock > 0 AND stock <= COALESCE(low_stock_threshold, 5) THEN 1 ELSE 0 END) AS wh_low,
                SUM(CASE WHEN ${ACTIVE_PRODUCT_SQL} AND stock <= 0 THEN 1 ELSE 0 END) AS wh_out
                ${shopSelect}
               FROM products`
            );
            const row = rows[0] || {};
            return {
              ok: true,
              data: {
                hasShopStock,
                warehouseLowStock: Number(row.wh_low || 0),
                warehouseOutOfStock: Number(row.wh_out || 0),
                shopLowStock: hasShopStock ? Number(row.shop_low || 0) : null,
                shopOutOfStock: hasShopStock ? Number(row.shop_out || 0) : null,
              },
            };
          } catch (err) {
            console.error('[Dashboard] inventory query failed:', err);
            return { ok: false, error: 'Could not load', data: null };
          }
        })(),

        // 6. Inquiries (DB + fallback JSONL)
        (async (): Promise<DashboardSummary['inquiries']> => {
          const fallbackItems = readFallbackInquiries();
          const fallbackCount = fallbackItems.length;
          try {
            const rows = await query<RowDataPacket[]>(
              `SELECT
                COUNT(*) AS total_count,
                SUM(CASE WHEN UPPER(TRIM(COALESCE(status, ''))) = 'NEW' THEN 1 ELSE 0 END) AS new_count
               FROM customer_inquiries`
            );
            const row = rows[0] || {};
            return {
              ok: true,
              data: {
                tableMissing: false,
                total: Number(row.total_count || 0) + fallbackCount,
                newCount: Number(row.new_count || 0) + fallbackCount,
                fallbackCount,
              },
            };
          } catch (err) {
            if (isMissingTableError(err)) {
              return {
                ok: false,
                error: 'customer_inquiries table is missing — run migration SQL',
                data: {
                  tableMissing: true,
                  total: null,
                  newCount: null,
                  fallbackCount,
                },
              };
            }
            console.error('[Dashboard] inquiries query failed:', err);
            return { ok: false, error: 'Could not load', data: null };
          }
        })(),

        // 7. Sales Overview (last 8 weeks, non-cancelled orders)
        (async (): Promise<DashboardSummary['salesOverview']> => {
          try {
            const rows = await query<RowDataPacket[]>(
              `SELECT
                DATE(created_at) AS day_str,
                COALESCE(SUM(total), 0) AS revenue,
                COUNT(*) AS order_count
               FROM orders
               WHERE ${EXCLUDED_ORDER_STATUSES_SQL}
                 AND created_at >= ?
               GROUP BY DATE(created_at)
               ORDER BY day_str ASC`,
              [fiftySixDaysAgoSql]
            );

            const dayMap = new Map<string, { revenue: number; count: number }>();
            for (const r of rows) {
              const key =
                r.day_str instanceof Date
                  ? r.day_str.toISOString().slice(0, 10)
                  : String(r.day_str || '').slice(0, 10);
              if (key) {
                dayMap.set(key, {
                  revenue: Number(r.revenue || 0),
                  count: Number(r.order_count || 0),
                });
              }
            }

            const weeks: Array<{ label: string; weekStart: string; revenue: number; orderCount: number }> = [];
            // Build 8 consecutive 7-day buckets ending today (UTC date aligned)
            const todayUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
            for (let w = 7; w >= 0; w--) {
              const endOffset = w * 7;
              const startOffset = endOffset + 6;
              const bucketStart = new Date(todayUtc.getTime() - startOffset * 86400_000);
              let revenue = 0;
              let orderCount = 0;
              for (let d = startOffset; d >= endOffset; d--) {
                const day = new Date(todayUtc.getTime() - d * 86400_000);
                const key = day.toISOString().slice(0, 10);
                const entry = dayMap.get(key);
                if (entry) {
                  revenue += entry.revenue;
                  orderCount += entry.count;
                }
              }
              const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
              const label = `${monthNames[bucketStart.getUTCMonth()]} ${bucketStart.getUTCDate()}`;
              weeks.push({
                label,
                weekStart: bucketStart.toISOString().slice(0, 10),
                revenue,
                orderCount,
              });
            }

            return { ok: true, data: { weeks } };
          } catch (err) {
            console.error('[Dashboard] salesOverview query failed:', err);
            return { ok: false, error: 'Could not load', data: null };
          }
        })(),

        // 8. Top 5 Selling Products (last 30 days by quantity sold from order_items)
        (async (): Promise<DashboardSummary['topSelling']> => {
          try {
            const rows = await query<RowDataPacket[]>(
              `SELECT
                oi.product_id,
                MAX(oi.product_name) AS product_name,
                MAX(oi.sku) AS sku,
                MAX(oi.image) AS image,
                COALESCE(SUM(oi.quantity), 0) AS units,
                COALESCE(SUM(oi.total), 0) AS revenue
               FROM order_items oi
               INNER JOIN orders o ON o.id = oi.order_id
               WHERE ${EXCLUDED_ORDER_STATUSES_ALIASED_SQL}
                 AND o.created_at >= ?
               GROUP BY oi.product_id
               ORDER BY units DESC, revenue DESC
               LIMIT 5`,
              [thirtyDaysAgoSql]
            );
            return {
              ok: true,
              data: {
                items: rows.map((r) => ({
                  productId: String(r.product_id || ''),
                  name: String(r.product_name || 'Product'),
                  sku: String(r.sku || ''),
                  units: Number(r.units || 0),
                  revenue: Number(r.revenue || 0),
                  image: String(r.image || ''),
                })),
              },
            };
          } catch (err) {
            console.error('[Dashboard] topSelling query failed:', err);
            return { ok: false, error: 'Could not load', data: null };
          }
        })(),

        // 9. Recent 6 Orders
        (async (): Promise<DashboardSummary['recentOrders']> => {
          try {
            const rows = await query<RowDataPacket[]>(
              `SELECT
                o.id,
                o.customer_first_name,
                o.customer_last_name,
                o.customer_email,
                o.customer_phone,
                o.shipping_city,
                o.created_at,
                o.total,
                o.payment_status,
                o.status,
                COUNT(oi.id) AS item_count
               FROM orders o
               LEFT JOIN order_items oi ON oi.order_id = o.id
               GROUP BY o.id
               ORDER BY o.created_at DESC
               LIMIT 6`
            );
            return {
              ok: true,
              data: {
                items: rows.map((r) => ({
                  id: String(r.id),
                  customerName: `${r.customer_first_name || ''} ${r.customer_last_name || ''}`.trim() || 'Customer',
                  customerEmail: String(r.customer_email || ''),
                  customerPhone: String(r.customer_phone || ''),
                  city: String(r.shipping_city || 'Pakistan'),
                  createdAt: r.created_at ? new Date(r.created_at).toISOString() : now.toISOString(),
                  itemCount: Number(r.item_count || 0),
                  total: Number(r.total || 0),
                  paymentStatus: String(r.payment_status || 'Pending'),
                  status: String(r.status || 'Pending'),
                })),
              },
            };
          } catch (err) {
            console.error('[Dashboard] recentOrders query failed:', err);
            return { ok: false, error: 'Could not load', data: null };
          }
        })(),
      ]);

      // 9. Notifications from real DB sources (pending orders, new inquiries, low/out-of-stock)
      const notifications = await (async (): Promise<DashboardSummary['notifications']> => {
        try {
          const items: DashboardNotificationItem[] = [];

          const pendingRows = await query<RowDataPacket[]>(
            `SELECT id, customer_first_name, customer_last_name, total, created_at
             FROM orders
             WHERE LOWER(TRIM(COALESCE(status, ''))) = 'pending'
             ORDER BY created_at DESC
             LIMIT 5`
          );
          for (const o of pendingRows) {
            items.push({
              id: `order-${o.id}`,
              title: `Pending Order ${o.id}`,
              message: `${o.customer_first_name || 'Customer'} ${o.customer_last_name || ''} — Rs. ${Number(o.total || 0).toLocaleString()}`.trim(),
              type: 'order',
              href: `/admin/orders/${o.id}`,
              timestamp: o.created_at ? new Date(o.created_at).toISOString() : now.toISOString(),
            });
          }

          if (inquiries.ok && inquiries.data && (inquiries.data.newCount || 0) > 0) {
            items.push({
              id: 'inquiries-new',
              title: `${inquiries.data.newCount} New Customer Inquiries`,
              message: 'Review and respond to open customer inquiries.',
              type: 'inquiry',
              href: '/admin/inquiries',
              timestamp: now.toISOString(),
            });
          }

          if (inventory.ok && inventory.data && inventory.data.warehouseOutOfStock > 0) {
            items.push({
              id: 'stock-out',
              title: `${inventory.data.warehouseOutOfStock} Out of Stock Products`,
              message: `${inventory.data.warehouseLowStock} low stock · ${inventory.data.warehouseOutOfStock} out of stock in warehouse.`,
              type: 'stock',
              href: '/admin/inventory?filter=out-of-stock',
              timestamp: now.toISOString(),
            });
          }

          const unreadCount =
            (orders.ok && orders.data ? orders.data.pending : 0) +
            (inquiries.ok && inquiries.data ? inquiries.data.newCount || 0 : 0);

          return {
            ok: true,
            data: {
              unreadCount,
              items: items.slice(0, 10),
            },
          };
        } catch (err) {
          console.error('[Dashboard] notifications query failed:', err);
          return { ok: false, error: 'Could not load', data: null };
        }
      })();

      return {
        generatedAt: now.toISOString(),
        products,
        sales,
        orders,
        customers,
        inventory,
        inquiries,
        salesOverview,
        topSelling,
        recentOrders,
        notifications,
      };
    },
    DASHBOARD_CACHE_TTL_MS
  );
}
