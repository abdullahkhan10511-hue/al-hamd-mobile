import type { Product } from '@/types';
import { getPakistanDayStart, parseDbUtc } from '@/lib/time/pakistanTime';

export const EXCLUDED_CAROUSEL_ORDER_STATUSES = new Set([
  'cancelled',
  'canceled',
  'returned',
  'refunded',
  'void',
  'voided',
]);

export interface SalesAggregateRow {
  productId: string;
  unitsSold: number;
}

export interface OrderSaleLine {
  productId: string;
  quantity: number;
  orderStatus?: string | null;
  createdAt?: string | Date | null;
}

/**
 * Returns true if a product is active and eligible for storefront carousel display.
 */
export function isActiveCarouselProduct(product: Product | null | undefined): boolean {
  if (!product || !product.id) return false;
  const status = String((product as any).status ?? 'active').trim().toLowerCase();
  if (status === 'inactive' || status === 'archived' || status === 'draft' || status === 'deleted') {
    return false;
  }
  if ((product as any).isActive === false || (product as any).isActive === 0) {
    return false;
  }
  if ((product as any).is_active === false || (product as any).is_active === 0) {
    return false;
  }
  return true;
}

export function isCountableSaleOrderStatus(status: string | null | undefined): boolean {
  const normalized = String(status ?? '').trim().toLowerCase();
  return !EXCLUDED_CAROUSEL_ORDER_STATUSES.has(normalized);
}

/**
 * Computes Pakistan-time UTC boundaries for the 7-day and 30-day sales windows.
 * 7-day window: 00:00 PKT 6 days ago through `now` (last 7 Pakistan calendar days including today).
 * 30-day window: 00:00 PKT 29 days ago through `now` (last 30 Pakistan calendar days including today).
 */
export function getCarouselSalesWindows(now: Date = new Date()): {
  sevenDaysStart: Date;
  thirtyDaysStart: Date;
} {
  return {
    sevenDaysStart: getPakistanDayStart(now, -6),
    thirtyDaysStart: getPakistanDayStart(now, -29),
  };
}

/**
 * Aggregates real sales lines into 7-day and 30-day Pakistan-time rankings (pure helper for testing & local fallback).
 */
export function aggregateOrderLinesForCarousel(
  lines: OrderSaleLine[],
  now: Date = new Date()
): { sales7d: SalesAggregateRow[]; sales30d: SalesAggregateRow[] } {
  const { sevenDaysStart, thirtyDaysStart } = getCarouselSalesWindows(now);
  const map7 = new Map<string, number>();
  const map30 = new Map<string, number>();

  for (const line of lines) {
    if (!line?.productId || !isCountableSaleOrderStatus(line.orderStatus)) continue;
    const qty = Number(line.quantity) || 0;
    if (qty <= 0) continue;
    const created = parseDbUtc(line.createdAt);
    if (!created) continue;
    if (created.getTime() > now.getTime()) continue;

    if (created.getTime() >= thirtyDaysStart.getTime()) {
      map30.set(line.productId, (map30.get(line.productId) || 0) + qty);
      if (created.getTime() >= sevenDaysStart.getTime()) {
        map7.set(line.productId, (map7.get(line.productId) || 0) + qty);
      }
    }
  }

  const toSorted = (m: Map<string, number>): SalesAggregateRow[] =>
    Array.from(m.entries())
      .map(([productId, unitsSold]) => ({ productId, unitsSold }))
      .sort((a, b) => b.unitsSold - a.unitsSold || a.productId.localeCompare(b.productId));

  return {
    sales7d: toSorted(map7),
    sales30d: toSorted(map30),
  };
}

function getCreatedTimestamp(product: Product): number {
  const raw =
    (product as any).createdAt ||
    (product as any).created_at ||
    (product as any).updatedAt ||
    (product as any).updated_at;
  const parsed = parseDbUtc(raw);
  return parsed ? parsed.getTime() : 0;
}

/**
 * Automatic mode selection:
 * 1. Top active products by real units sold in last 7 days (Pakistan time).
 * 2. If fewer than `count`, fill from top active products in last 30 days (Pakistan time).
 * 3. If still fewer than `count`, fill from newest active products.
 */
export function selectAutoCarouselProducts(params: {
  sales7d: SalesAggregateRow[];
  sales30d: SalesAggregateRow[];
  products: Product[];
  count: number;
}): Product[] {
  const limit = Math.max(1, Math.min(12, Math.floor(params.count) || 8));
  const activeMap = new Map<string, Product>();
  const activeList: Product[] = [];

  for (const p of params.products || []) {
    if (isActiveCarouselProduct(p) && !activeMap.has(p.id)) {
      activeMap.set(p.id, p);
      activeList.push(p);
    }
  }

  const picked: Product[] = [];
  const pickedIds = new Set<string>();

  const tryPickBySales = (rows: SalesAggregateRow[]) => {
    const sorted = [...(rows || [])].sort(
      (a, b) => (b.unitsSold || 0) - (a.unitsSold || 0) || a.productId.localeCompare(b.productId)
    );
    for (const row of sorted) {
      if (picked.length >= limit) break;
      if (!row || (row.unitsSold || 0) <= 0) continue;
      if (pickedIds.has(row.productId)) continue;
      const product = activeMap.get(row.productId);
      if (!product) continue; // Skips inactive or deleted products
      picked.push(product);
      pickedIds.add(product.id);
    }
  };

  // Tier 1: Last 7 days
  tryPickBySales(params.sales7d);

  // Tier 2: Fill from last 30 days
  if (picked.length < limit) {
    tryPickBySales(params.sales30d);
  }

  // Tier 3: Fill from newest active products
  if (picked.length < limit) {
    const newest = [...activeList].sort((a, b) => getCreatedTimestamp(b) - getCreatedTimestamp(a));
    for (const product of newest) {
      if (picked.length >= limit) break;
      if (pickedIds.has(product.id)) continue;
      picked.push(product);
      pickedIds.add(product.id);
    }
  }

  return picked;
}

export function wrapMarqueeOffset(offset: number, trackWidth: number): number {
  if (!Number.isFinite(trackWidth) || trackWidth <= 0) return 0;
  let wrapped = offset % trackWidth;
  if (wrapped > 0) wrapped -= trackWidth;
  if (wrapped <= -trackWidth) wrapped += trackWidth;
  return Object.is(wrapped, -0) ? 0 : wrapped;
}

/**
 * Manual mode selection:
 * Preserves the admin's chosen order, skips inactive/deleted products, and caps at `count`.
 */
export function selectManualCarouselProducts(params: {
  productIds: string[];
  products: Product[];
  count: number;
}): Product[] {
  const limit = Math.max(1, Math.min(12, Math.floor(params.count) || 8));
  const activeMap = new Map<string, Product>();
  for (const p of params.products || []) {
    if (isActiveCarouselProduct(p) && !activeMap.has(p.id)) {
      activeMap.set(p.id, p);
    }
  }

  const picked: Product[] = [];
  const seen = new Set<string>();

  for (const id of params.productIds || []) {
    if (picked.length >= limit) break;
    if (!id || seen.has(id)) continue;
    const product = activeMap.get(id);
    if (!product) continue; // Skip inactive or deleted products automatically
    picked.push(product);
    seen.add(id);
  }

  return picked;
}

