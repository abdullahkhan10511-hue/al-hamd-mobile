import 'server-only';
import { query } from '@/lib/db/mysql';
import { getPromoCodeByCodeFromDb } from '@/lib/db/repositories/promotions';
import { getStoreSettingsFromDb } from '@/lib/db/repositories/settings';
import { roundPKR, computeShippingFee, computeOrderTotals } from './money';
import { evaluatePromo, PromoLine } from './promoRules';
import { resolveTierUnitPrice } from './tierPrice';
export { resolveTierUnitPrice } from './tierPrice';

/**
 * Server-authoritative pricing for ONLINE orders. Used by POST /api/orders (to bill) and
 * POST /api/orders/quote (to show the customer the exact same numbers before ordering).
 * Every price comes from the database; client-sent prices, totals, discounts, shipping and
 * tax are ignored.
 */

export type CustomerTier = 'RETAIL' | 'WHOLESALE' | 'SUPER_WHOLESALE';

export interface PricingInputItem {
  productId?: string;
  dealId?: string;
  itemType?: string;
  quantity: number;
  selectedModel?: string;
  productName?: string;
  [key: string]: unknown;
}

export interface PricedItem extends PricingInputItem {
  productName: string;
  price: number;
  total: number;
  quantity: number;
  sku?: string;
  categorySlug?: string;
}

export interface PricingCustomer {
  id?: string | null;
  email?: string | null;
  phone?: string | null;
}

export interface OrderPricingResult {
  items: PricedItem[];
  subtotal: number;
  discount: number;
  shipping: number;
  tax: number;
  total: number;
  freeShippingThreshold: number;
  promo?: {
    code: string;
    discountType: 'percentage' | 'fixed';
    discountValue: number;
    discountAmount: number;
  };
  /** Set when a promo code was sent but is not valid (quote mode only; billing mode fails instead). */
  promoError?: string;
}

export class PricingError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

async function countCustomerRows(
  table: 'orders' | 'promo_code_usages',
  customer: PricingCustomer,
  code?: string
): Promise<number> {
  const keys: string[] = [];
  const params: unknown[] = [];
  const id = String(customer.id || '').trim();
  const email = String(customer.email || '').trim().toLowerCase();
  const phone = String(customer.phone || '').trim();
  // Only match on keys we actually have — never on empty strings
  if (id) { keys.push('customer_id = ?'); params.push(id); }
  if (email) { keys.push('LOWER(customer_email) = ?'); params.push(email); }
  if (phone) { keys.push('customer_phone = ?'); params.push(phone); }
  if (keys.length === 0) return 0;

  let sql: string;
  if (table === 'orders') {
    sql = `SELECT COUNT(*) AS cnt FROM orders WHERE (${keys.join(' OR ')}) AND LOWER(COALESCE(status, '')) NOT IN ('cancelled', 'canceled', 'refunded', 'returned', 'void', 'voided')`;
  } else {
    sql = `SELECT COUNT(*) AS cnt FROM promo_code_usages WHERE LOWER(code) = LOWER(?) AND (${keys.join(' OR ')})`;
    params.unshift(code || '');
  }
  const rows: any = await query(sql, params);
  return Number(rows?.[0]?.cnt || 0);
}

export async function priceOnlineOrder(input: {
  items: PricingInputItem[];
  customerType: CustomerTier;
  customer?: PricingCustomer;
  promoCode?: string | null;
  shippingMethod?: string | null;
  /** 'bill' = placing the order (invalid promo → error); 'quote' = preview (invalid promo → promoError) */
  mode: 'bill' | 'quote';
}): Promise<OrderPricingResult> {
  const { customerType } = input;
  const priced: PricedItem[] = [];
  const promoLines: PromoLine[] = [];

  for (const raw of input.items) {
    const qty = Math.max(1, Math.floor(Number(raw.quantity) || 1));
    let unitPrice = 0;
    let productName = String(raw.productName || 'Item');
    let sku: string | undefined;
    let categorySlug: string | undefined;
    let categoryName: string | undefined;
    const isDeal = raw.itemType === 'DEAL' || Boolean(raw.dealId);

    if (isDeal) {
      const dealId = raw.dealId || raw.productId;
      const dealRows: any = await query(
        'SELECT id, name, deal_price, is_active FROM deals WHERE id = ? OR slug = ? LIMIT 1',
        [dealId, dealId]
      );
      if (!dealRows || dealRows.length === 0 || Number(dealRows[0].is_active) === 0) {
        throw new PricingError(`Deal "${raw.productName || dealId}" is no longer available.`);
      }
      productName = dealRows[0].name;
      unitPrice = roundPKR(Number(dealRows[0].deal_price) || 0);
    } else if (raw.productId) {
      const prodRows: any = await query(
        'SELECT * FROM products WHERE id = ? LIMIT 1',
        [raw.productId]
      );
      if (!prodRows || prodRows.length === 0) {
        throw new PricingError(`Product "${raw.productName || raw.productId}" was not found.`);
      }
      const p = prodRows[0];
      const status = String(p.status || 'active').trim().toLowerCase();
      const isActiveFlag = p.is_active === undefined || p.is_active === null ? true : Number(p.is_active) !== 0;
      if (status !== 'active' || !isActiveFlag) {
        throw new PricingError(`Product "${p.name}" is inactive or archived and cannot be ordered.`);
      }

      let retailP = Number(p.price) || 0;
      const saleP = Number(p.sale_price) || 0;
      const wholesaleP = Number(p.wholesale_price) || 0;
      const superWholesaleP = Number(p.super_wholesale_price) || 0;
      sku = p.sku || undefined;
      let modelWholesaleP: unknown = null;
      let modelSuperWholesaleP: unknown = null;

      if (raw.selectedModel) {
        const mRows: any = await query(
          'SELECT * FROM product_models WHERE product_id = ? AND (name = ? OR id = ?) LIMIT 1',
          [raw.productId, raw.selectedModel, raw.selectedModel]
        );
        if (mRows && mRows.length > 0) {
          const m = mRows[0];
          if (m.is_active !== undefined && m.is_active !== null && Number(m.is_active) === 0) {
            throw new PricingError(`Model "${raw.selectedModel}" of "${p.name}" is no longer available.`);
          }
          if (Number(m.price) > 0) retailP = Number(m.price);
          modelWholesaleP = m.wholesale_price;
          modelSuperWholesaleP = m.super_wholesale_price;
          if (m.sku) sku = m.sku;
        }
      }

      const effectiveRetail = saleP > 0 && saleP < retailP ? saleP : retailP;
      // Owner decision #13: model wholesale prices win, then product-level, then retail (lib/billing/tierPrice.ts)
      unitPrice = resolveTierUnitPrice(
        customerType === 'SUPER_WHOLESALE' || customerType === 'WHOLESALE' ? customerType : 'RETAIL',
        {
          retail: effectiveRetail,
          productWholesale: wholesaleP,
          productSuperWholesale: superWholesaleP,
          modelWholesale: modelWholesaleP as number | null,
          modelSuperWholesale: modelSuperWholesaleP as number | null,
        }
      );

      // Quantity-based bulk pricing tier (optional table)
      try {
        const bulkRows: any = await query(
          'SELECT min_qty, max_qty, discount_percentage FROM product_bulk_pricing WHERE product_id = ? AND min_qty <= ? AND (max_qty >= ? OR max_qty = 0) ORDER BY min_qty DESC LIMIT 1',
          [raw.productId, qty, qty]
        );
        if (bulkRows && bulkRows.length > 0 && Number(bulkRows[0].discount_percentage) > 0) {
          const pct = Math.min(100, Math.max(0, Number(bulkRows[0].discount_percentage)));
          unitPrice = unitPrice * (1 - pct / 100);
        }
      } catch {
        // product_bulk_pricing table not present
      }

      unitPrice = roundPKR(unitPrice);
      productName = p.name;
      categorySlug = p.category_slug || undefined;
      categoryName = p.category || undefined;
    } else {
      throw new PricingError('Every cart item must specify a valid product or deal ID.');
    }

    if (unitPrice <= 0) {
      throw new PricingError(
        `"${productName}" has no valid price configured (Price on request) and cannot be ordered online. Please contact us on WhatsApp for pricing.`
      );
    }

    const lineTotal = roundPKR(unitPrice * qty);
    priced.push({
      ...raw,
      productName,
      sku,
      categorySlug,
      price: unitPrice,
      total: lineTotal,
      quantity: qty,
    });
    promoLines.push({
      productId: isDeal ? null : raw.productId,
      categorySlug,
      categoryName,
      isDeal,
      lineTotal,
    });
  }

  const subtotal = roundPKR(priced.reduce((s, i) => s + i.total, 0));

  // Promo: re-validated on every call from the database
  let discount = 0;
  let promo: OrderPricingResult['promo'];
  let promoError: string | undefined;
  const promoCode = String(input.promoCode || '').trim().toUpperCase();
  if (promoCode) {
    const promoRow = await getPromoCodeByCodeFromDb(promoCode);
    const customer = input.customer || {};
    const needsPast = promoRow && (promoRow.customerRestrictions === 'new' || promoRow.customerRestrictions === 'existing');
    const needsUsage = promoRow && Number(promoRow.perCustomerLimit || 0) > 0;
    const evaluation = evaluatePromo(promoRow, {
      channel: 'ONLINE',
      subtotal,
      lines: promoLines,
      customerEmail: customer.email,
      pastOrderCount: needsPast ? await countCustomerRows('orders', customer) : 0,
      customerUsageCount: needsUsage ? await countCustomerRows('promo_code_usages', customer, promoRow!.code) : 0,
    });
    if (evaluation.ok) {
      discount = evaluation.discount;
      promo = {
        code: promoRow!.code,
        discountType: promoRow!.discountType,
        discountValue: Number(promoRow!.discountValue),
        discountAmount: evaluation.discount,
      };
    } else if (input.mode === 'bill') {
      throw new PricingError(evaluation.error);
    } else {
      promoError = evaluation.error;
    }
  }

  const settings = await getStoreSettingsFromDb().catch(() => null);
  const shipping = computeShippingFee({
    subtotal,
    method: input.shippingMethod,
    settings,
    hasItems: priced.length > 0,
  });
  const totals = computeOrderTotals({
    subtotal,
    discount,
    shipping,
    taxPercentage: Number(settings?.taxPercentage ?? 0),
  });
  if (promo) promo.discountAmount = totals.discount;

  return {
    items: priced,
    ...totals,
    freeShippingThreshold: Number(settings?.freeShippingThreshold ?? 5000),
    promo,
    promoError,
  };
}
