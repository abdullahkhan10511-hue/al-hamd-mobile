import 'server-only';
import { query } from '@/lib/db/mysql';
import { toUtcSqlDateTime } from '@/lib/time/pakistanTime';

/**
 * Double-submit protection for POST /api/orders.
 *
 * 1. Idempotency key: the checkout page sends one random key per checkout attempt. Requests with
 *    the same key (double click, network retry) share ONE in-flight promise / result for 10 min,
 *    so only one order is created.
 * 2. Short duplicate guard (also covers clients without a key and other server processes): an
 *    identical ONLINE order (same phone, same items + quantities, same total) placed in the last
 *    DUPLICATE_WINDOW_MS returns the existing order instead of creating a second one.
 */

const KEY_TTL_MS = 10 * 60 * 1000;
export const DUPLICATE_WINDOW_MS = 2 * 60 * 1000;

interface Entry<T> {
  promise: Promise<T>;
  expiresAt: number;
}

const inflight = new Map<string, Entry<unknown>>();

export function normalizeIdempotencyKey(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const key = raw.trim();
  return /^[A-Za-z0-9_-]{8,100}$/.test(key) ? key : null;
}

/** Runs `fn` once per key; concurrent and repeated calls with the same key get the same result. */
export async function runOnce<T>(key: string | null, fn: () => Promise<T>): Promise<{ result: T; replayed: boolean }> {
  if (!key) return { result: await fn(), replayed: false };
  const now = Date.now();
  for (const [k, e] of inflight) if (e.expiresAt < now) inflight.delete(k);

  const existing = inflight.get(key) as Entry<T> | undefined;
  if (existing) return { result: await existing.promise, replayed: true };

  const promise = fn();
  inflight.set(key, { promise, expiresAt: now + KEY_TTL_MS });
  try {
    return { result: await promise, replayed: false };
  } catch (err) {
    inflight.delete(key); // failed attempts may be retried with the same key
    throw err;
  }
}

/** Builds a stable signature of the cart for duplicate detection: "productId|model|qty" sorted. */
export function cartSignature(items: Array<{ productId?: unknown; dealId?: unknown; selectedModel?: unknown; quantity?: unknown }>): string {
  return items
    .map((i) => `${String(i.dealId || i.productId || '')}|${String(i.selectedModel || '')}|${Math.floor(Number(i.quantity) || 0)}`)
    .sort()
    .join(';');
}

/** Returns the id of an identical ONLINE order placed within the duplicate window, if any. */
export async function findRecentDuplicateOrderId(params: {
  phone?: string | null;
  customerId?: string | null;
  total: number;
  items: Array<{ productId?: unknown; dealId?: unknown; selectedModel?: unknown; quantity?: unknown }>;
}): Promise<string | null> {
  const phone = String(params.phone || '').trim();
  const customerId = String(params.customerId || '').trim();
  if (!phone && !customerId) return null;

  const since = toUtcSqlDateTime(new Date(Date.now() - DUPLICATE_WINDOW_MS));
  const who: string[] = [];
  const args: unknown[] = [];
  if (phone) { who.push('customer_phone = ?'); args.push(phone); }
  if (customerId) { who.push('customer_id = ?'); args.push(customerId); }

  const candidates: any = await query(
    `SELECT id FROM orders
     WHERE (${who.join(' OR ')}) AND total = ? AND created_at >= ?
       AND UPPER(COALESCE(order_source, 'ONLINE')) = 'ONLINE'
       AND LOWER(COALESCE(status, '')) NOT IN ('cancelled', 'canceled')
     ORDER BY created_at DESC LIMIT 5`,
    [...args, params.total, since]
  );
  if (!candidates || candidates.length === 0) return null;

  const wanted = cartSignature(params.items);
  for (const c of candidates) {
    const rows: any = await query(
      'SELECT * FROM order_items WHERE order_id = ?',
      [c.id]
    ).catch(() => null);
    if (!rows) continue;
    const sig = cartSignature(
      rows.map((r: any) => ({ productId: r.product_id, dealId: r.deal_id, selectedModel: r.selected_model, quantity: r.quantity }))
    );
    if (sig === wanted) return String(c.id);
  }
  return null;
}
