import { Product, ProductModelVariant } from '@/types';
import { CustomerType } from '@/types/admin';
import { resolveTierUnitPrice } from '@/lib/billing/tierPrice';

/**
 * Determines whether a given customer record or session object has active WHOLESALE authorization.
 */
export function isWholesaleCustomer(
  customer?: { customerType?: CustomerType | string; status?: string } | null
): boolean {
  if (!customer) return false;
  return customer.customerType === 'WHOLESALE' && customer.status !== 'inactive' && customer.status !== 'deactivated';
}

/**
 * Determines whether a given customer record or session object has active SUPER_WHOLESALE authorization.
 */
export function isSuperWholesaleCustomer(
  customer?: { customerType?: CustomerType | string; status?: string } | null
): boolean {
  if (!customer) return false;
  return customer.customerType === 'SUPER_WHOLESALE' && customer.status !== 'inactive' && customer.status !== 'deactivated';
}

/**
 * Determines whether a customer is in any wholesale tier (WHOLESALE or SUPER_WHOLESALE).
 */
export function isAnyWholesaleCustomer(
  customer?: { customerType?: CustomerType | string; status?: string } | null
): boolean {
  return isWholesaleCustomer(customer) || isSuperWholesaleCustomer(customer);
}

/**
 * Calculates the exact price applicable for an item according to the authenticated customer type.
 * Server and client both use this central logic.
 *
 * Rules:
 * 1. For authenticated SUPER_WHOLESALE customers:
 *    - If product has configured superWholesalePrice (> 0), use that.
 *    - Fallback: If not configured, use wholesalePrice (> 0) to ensure protected wholesale rate.
 *    - Fallback: If neither configured, safe fallback to standard retail product.price.
 * 2. For authenticated WHOLESALE customers:
 *    - If product has configured wholesalePrice (> 0), use that.
 *    - Fallback: standard retail product.price.
 * 3. For standard RETAIL customers or guests:
 *    - Always use the standard retail product.price.
 */
export function resolveCustomerTier(
  customerOrTier?: { customerType?: CustomerType | string } | CustomerType | string | null
): string | undefined {
  if (!customerOrTier) return undefined;
  if (typeof customerOrTier === 'object' && customerOrTier !== null && 'customerType' in customerOrTier) {
    return customerOrTier.customerType;
  }
  if (typeof customerOrTier === 'string') {
    return customerOrTier;
  }
  return undefined;
}

/**
 * Calculates the exact price applicable for an item according to the authenticated customer type.
 * Server and client both use this central logic.
 *
 * Rules:
 * 1. For authenticated SUPER_WHOLESALE customers:
 *    - If product has configured superWholesalePrice (> 0), use that.
 *    - Fallback: If not configured, use wholesalePrice (> 0) to ensure protected wholesale rate.
 *    - Fallback: If neither configured, safe fallback to standard retail product.price.
 * 2. For authenticated WHOLESALE customers:
 *    - If product has configured wholesalePrice (> 0), use that.
 *    - Fallback: standard retail product.price.
 * 3. For standard RETAIL customers or guests:
 *    - Always use the standard retail product.price.
 */
export function getProductEffectivePrice(
  product: Product,
  customerOrTier?: { customerType?: CustomerType | string } | CustomerType | string | null
): number {
  if (!product) return 0;
  const tier = resolveCustomerTier(customerOrTier);
  if (tier !== 'WHOLESALE' && tier !== 'SUPER_WHOLESALE') return Number(product.price) || 0;
  // Same rule as the billed price (owner decision #13, lib/billing/tierPrice.ts)
  return resolveTierUnitPrice(tier, {
    retail: Number(product.price) || 0,
    productWholesale: product.wholesalePrice,
    productSuperWholesale: product.superWholesalePrice,
  });
}

/**
 * Price of a model variant for the customer type (owner decision #13):
 * model wholesale price → product wholesale price → retail (model price, else product price).
 * Retail customers keep paying the model's own price, unchanged.
 */
export function getModelEffectivePrice(
  product: Product,
  model: ProductModelVariant,
  customerOrTier?: { customerType?: CustomerType | string } | CustomerType | string | null
): number {
  if (!model) return getProductEffectivePrice(product, customerOrTier);
  const tier = resolveCustomerTier(customerOrTier);
  if (tier !== 'WHOLESALE' && tier !== 'SUPER_WHOLESALE') return Number(model.price) || 0;
  const retail = Number(model.price) > 0 ? Number(model.price) : Number(product?.price) || 0;
  return resolveTierUnitPrice(tier, {
    retail,
    productWholesale: product?.wholesalePrice,
    productSuperWholesale: product?.superWholesalePrice,
    modelWholesale: model.wholesalePrice,
    modelSuperWholesale: model.superWholesalePrice,
  });
}

/**
 * Computes the savings achieved by a wholesale customer compared to retail price.
 */
export function getWholesaleSavings(
  product: Product
): { hasSavings: boolean; amount: number; percentage: number } {
  const retail = Number(product.price) || 0;
  const wholesale = Number(product.wholesalePrice) || 0;

  if (wholesale > 0 && wholesale < retail) {
    const amount = retail - wholesale;
    const percentage = Math.round((amount / retail) * 100);
    return { hasSavings: true, amount, percentage };
  }

  return { hasSavings: false, amount: 0, percentage: 0 };
}

/**
 * Computes the savings achieved by a super wholesale customer compared to retail price.
 */
export function getSuperWholesaleSavings(
  product: Product
): { hasSavings: boolean; amount: number; percentage: number; wholesaleDiff: number } {
  const retail = Number(product.price) || 0;
  const superWholesale = getProductEffectivePrice(product, 'SUPER_WHOLESALE');
  const wholesale = Number(product.wholesalePrice) || 0;

  if (superWholesale > 0 && superWholesale < retail) {
    const amount = retail - superWholesale;
    const percentage = Math.round((amount / retail) * 100);
    const wholesaleDiff = wholesale > superWholesale ? wholesale - superWholesale : 0;
    return { hasSavings: true, amount, percentage, wholesaleDiff };
  }

  return { hasSavings: false, amount: 0, percentage: 0, wholesaleDiff: 0 };
}
