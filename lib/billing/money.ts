/**
 * Single source of truth for PKR money rules. Used by the order API, the order quote API,
 * POS, the cart/checkout UI and admin reports so every screen shows the same numbers.
 * Client-safe (no Node / DB imports).
 */

/**
 * PKR is billed in whole rupees: every computed amount (bulk-discounted unit price, line total,
 * promo/POS discount, shipping, tax, total) is rounded half-up to the nearest rupee — no paisa.
 */
export function roundPKR(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  // +0 normalises -0; EPSILON avoids 0.5 being stored as 0.49999...
  return Math.round(n + Math.sign(n) * Number.EPSILON) + 0;
}

export interface ShippingSettings {
  freeShippingThreshold?: number | null;
  standardShippingFee?: number | null;
  expressShippingFee?: number | null;
}

export const DEFAULT_FREE_SHIPPING_THRESHOLD = 5000;
export const DEFAULT_STANDARD_SHIPPING_FEE = 250;

/**
 * Current billing rule (server, unchanged): delivery is free when the item SUBTOTAL (before
 * discount) is at or above the free-shipping threshold; otherwise the standard (or express) fee.
 */
export function computeShippingFee(params: {
  subtotal: number;
  method?: string | null;
  settings?: ShippingSettings | null;
  hasItems?: boolean;
}): number {
  if (params.hasItems === false) return 0;
  const s = params.settings || {};
  const threshold = Number(s.freeShippingThreshold ?? DEFAULT_FREE_SHIPPING_THRESHOLD);
  const standard = Number(s.standardShippingFee ?? DEFAULT_STANDARD_SHIPPING_FEE);
  const express = Number(s.expressShippingFee ?? standard);
  const fee = String(params.method || '').toLowerCase() === 'express' ? express : standard;
  if (threshold > 0 && roundPKR(params.subtotal) >= threshold) return 0;
  return roundPKR(Math.max(0, fee));
}

/** total = subtotal − discount + shipping + tax, with discount clamped to [0, subtotal]. */
export function computeOrderTotals(params: {
  subtotal: number;
  discount?: number;
  shipping?: number;
  taxPercentage?: number;
}): { subtotal: number; discount: number; shipping: number; tax: number; total: number } {
  const subtotal = roundPKR(Math.max(0, params.subtotal));
  const discount = Math.min(subtotal, Math.max(0, roundPKR(params.discount || 0)));
  const shipping = Math.max(0, roundPKR(params.shipping || 0));
  const pct = Math.max(0, Number(params.taxPercentage) || 0);
  const tax = pct > 0 ? roundPKR(((subtotal - discount) * pct) / 100) : 0;
  const total = Math.max(0, subtotal - discount + shipping + tax);
  return { subtotal, discount, shipping, tax, total };
}

/** Orders whose money is not revenue (excluded from every sales total). */
export const NON_REVENUE_ORDER_STATUSES = ['cancelled', 'canceled', 'returned', 'refunded', 'void', 'voided'] as const;

export function isRevenueOrderStatus(status: unknown): boolean {
  const s = String(status ?? '').trim().toLowerCase();
  return !(NON_REVENUE_ORDER_STATUSES as readonly string[]).includes(s);
}
