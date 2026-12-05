/**
 * Owner decision #13 — the ONE price rule per customer type (client-safe, no DB).
 * Used by lib/billing/orderPricing.ts (order API + /api/orders/quote) and by lib/wholesale.ts
 * (cart, checkout and product page for logged-in customers), so every screen shows the billed price.
 *
 *  RETAIL          : retail price (model price when the model has one), unchanged.
 *  WHOLESALE       : model wholesale_price → product wholesale_price → retail price.
 *  SUPER_WHOLESALE : model super_wholesale_price → product super_wholesale_price
 *                    → (wholesale rule above) → retail price.
 * Empty, 0, negative or non-numeric prices count as "not set".
 */
export type PriceTier = 'RETAIL' | 'WHOLESALE' | 'SUPER_WHOLESALE';

export interface TierPriceInput {
  /** Effective retail unit price (model price when set, sale price already applied by the caller) */
  retail: number;
  productWholesale?: number | string | null;
  productSuperWholesale?: number | string | null;
  modelWholesale?: number | string | null;
  modelSuperWholesale?: number | string | null;
}

const positive = (v: unknown): number | null => {
  const n = Number(v);
  return v !== null && v !== undefined && v !== '' && Number.isFinite(n) && n > 0 ? n : null;
};

export function resolveTierUnitPrice(tier: PriceTier, p: TierPriceInput): number {
  const retail = Number(p.retail) || 0;
  if (tier === 'RETAIL') return retail;
  const wholesale = positive(p.modelWholesale) ?? positive(p.productWholesale) ?? retail;
  if (tier === 'WHOLESALE') return wholesale;
  return positive(p.modelSuperWholesale) ?? positive(p.productSuperWholesale) ?? wholesale;
}
