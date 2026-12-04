/**
 * Browser helpers for cart / checkout money. The server is the only source of truth:
 * - fetchOrderQuote() asks POST /api/orders/quote for the exact numbers that will be billed.
 * - submitOrder() places the order via POST /api/orders and THROWS on any failure
 *   (never falls back to a locally generated order).
 */
import type { Order } from '@/types/admin';

export interface QuoteItemInput {
  productId?: string;
  dealId?: string;
  itemType?: 'DEAL' | 'PRODUCT';
  selectedModel?: string;
  quantity: number;
}

export interface OrderQuote {
  items: Array<{ productId?: string; dealId?: string; selectedModel?: string; quantity: number; price: number; total: number }>;
  subtotal: number;
  discount: number;
  shipping: number;
  tax: number;
  total: number;
  freeShippingThreshold: number;
  promo: { code: string; discountType: 'percentage' | 'fixed'; discountValue: number; discountAmount: number } | null;
  promoError: string | null;
}

/** Maps cart items (products or deals) to the minimal shape the server prices from the DB. */
export function toQuoteItems(
  cartItems: Array<{
    itemType?: string;
    dealId?: string;
    productId?: string;
    product?: { id?: string } | null;
    selectedModel?: string;
    quantity: number;
  }>
): QuoteItemInput[] {
  return cartItems.map((ci) => {
    if (ci.itemType === 'DEAL') {
      return {
        itemType: 'DEAL',
        dealId: ci.dealId || String(ci.productId || '').replace(/^deal-/, ''),
        productId: ci.productId,
        quantity: ci.quantity,
      };
    }
    return {
      itemType: 'PRODUCT',
      productId: ci.product?.id || ci.productId,
      selectedModel: ci.selectedModel,
      quantity: ci.quantity,
    };
  });
}

export async function fetchOrderQuote(
  payload: {
    items: QuoteItemInput[];
    promoCode?: string | null;
    shippingMethod?: string | null;
    customer?: { email?: string; phone?: string };
  },
  signal?: AbortSignal
): Promise<{ quote: OrderQuote | null; error: string | null }> {
  if (!payload.items.length) return { quote: null, error: null };
  try {
    const res = await fetch('/api/orders/quote', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      cache: 'no-store',
      signal,
    });
    const data = await res.json().catch(() => null);
    if (res.ok && data?.success && data.quote) return { quote: data.quote as OrderQuote, error: null };
    return { quote: null, error: data?.error || null };
  } catch {
    return { quote: null, error: null };
  }
}

/** One key per checkout attempt; reuse it for retries / double clicks of the same attempt. */
export function newIdempotencyKey(): string {
  const c: any = typeof globalThis !== 'undefined' ? (globalThis as any).crypto : undefined;
  if (c?.randomUUID) return c.randomUUID();
  return `ck-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export async function submitOrder(payload: Record<string, unknown>, idempotencyKey: string): Promise<Order> {
  let res: Response;
  try {
    res = await fetch('/api/orders', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
      body: JSON.stringify({ ...payload, idempotencyKey }),
    });
  } catch {
    throw new Error('Network error: your order was not confirmed. Please check your connection and try again.');
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success || !data.order) {
    throw new Error(data?.error || 'Unable to confirm your order. Please try again.');
  }
  return data.order as Order;
}
