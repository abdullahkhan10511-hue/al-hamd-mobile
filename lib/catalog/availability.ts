/**
 * Single shared online availability rule used across:
 * - Product detail page & JSON-LD structured data
 * - Product cards
 * - Cart hydration & checkout
 * - Server-side Order API
 */

export interface AvailabilityProductInput {
  status?: string | null;
  isActive?: boolean | null;
  stock?: number | null;
  inStock?: boolean | null;
  enableModelSelection?: boolean | null;
  models?: Array<{
    id?: string;
    name?: string;
    stock?: number | null;
    inStock?: boolean | null;
    isActive?: boolean | null;
  }> | null;
}

export function isProductCatalogActive(product: AvailabilityProductInput | null | undefined): boolean {
  if (!product) return false;
  if (product.isActive === false) return false;
  const st = typeof product.status === 'string' ? product.status.trim().toLowerCase() : 'active';
  return st !== 'inactive' && st !== 'archived' && st !== 'draft' && st !== 'hidden';
}

export function hasPositiveOnlineStock(
  product: AvailabilityProductInput | null | undefined,
  selectedModel?: string | null
): boolean {
  if (!product) return false;

  if (
    selectedModel &&
    product.enableModelSelection &&
    Array.isArray(product.models) &&
    product.models.length > 0
  ) {
    const target = selectedModel.trim().toLowerCase();
    const model = product.models.find(
      (m) =>
        m.isActive !== false &&
        ((m.name || '').trim().toLowerCase() === target || (m.id || '').trim().toLowerCase() === target)
    );
    if (model) {
      if (typeof model.inStock === 'boolean') return model.inStock;
      return Number(model.stock || 0) > 0;
    }
  }

  if (typeof product.inStock === 'boolean') {
    return product.inStock;
  }

  if (product.enableModelSelection && Array.isArray(product.models) && product.models.length > 0) {
    const activeModels = product.models.filter((m) => m.isActive !== false);
    if (activeModels.length > 0) {
      return activeModels.some((m) =>
        typeof m.inStock === 'boolean' ? m.inStock : Number(m.stock || 0) > 0
      );
    }
  }

  return Number(product.stock || 0) > 0;
}

export function isProductAvailableForOnlineOrder(
  product: AvailabilityProductInput | null | undefined,
  options?: { allowZeroStock?: boolean; selectedModel?: string | null }
): boolean {
  if (!isProductCatalogActive(product)) return false;
  const allowZeroStock = options?.allowZeroStock !== false;
  if (allowZeroStock) return true;
  return hasPositiveOnlineStock(product, options?.selectedModel);
}

export function getAvailabilityDisplay(
  product: AvailabilityProductInput | null | undefined,
  options?: { allowZeroStock?: boolean; selectedModel?: string | null }
): {
  available: boolean;
  inStock: boolean;
  isOutOfStock: boolean;
  label: string;
  schemaUrl: string;
} {
  const active = isProductCatalogActive(product);
  const inStock = active && hasPositiveOnlineStock(product, options?.selectedModel);
  const allowZeroStock = options?.allowZeroStock !== false;
  const available = active && (inStock || allowZeroStock);

  if (!available) {
    return {
      available: false,
      inStock: false,
      isOutOfStock: true,
      label: 'Out of Stock',
      schemaUrl: 'https://schema.org/OutOfStock',
    };
  }

  return {
    available: true,
    inStock: true,
    isOutOfStock: false,
    label: 'In Stock · Ready for Immediate Dispatch',
    schemaUrl: 'https://schema.org/InStock',
  };
}

