import type { Product } from '@/types';
import { DEFAULT_PRODUCT_IMAGE } from '@/lib/utils';
import { getProductEffectivePrice } from '@/lib/wholesale';
import { getAvailabilityDisplay } from '@/lib/catalog/availability';

export const DEFAULT_SITE_URL = 'https://alhamdshop.com';

export function getCanonicalSiteUrl(): string {
  const raw = (process.env.NEXT_PUBLIC_APP_URL || DEFAULT_SITE_URL).trim();
  return (raw || DEFAULT_SITE_URL).replace(/\/+$/, '');
}

export function toAbsoluteUrl(urlOrPath: string | null | undefined, siteUrl = getCanonicalSiteUrl()): string {
  const base = siteUrl.replace(/\/+$/, '');
  const trimmed = (urlOrPath || '').trim();
  if (!trimmed) return `${base}${DEFAULT_PRODUCT_IMAGE}`;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `${base}${trimmed.startsWith('/') ? '' : '/'}${trimmed}`;
}

export function getProductCanonicalUrl(product: Pick<Product, 'id' | 'slug'>, siteUrl = getCanonicalSiteUrl()): string {
  const base = siteUrl.replace(/\/+$/, '');
  const slug = product.slug?.trim();
  return slug
    ? `${base}/product/${encodeURIComponent(slug)}`
    : `${base}/p/${encodeURIComponent(product.id)}`;
}

/**
 * Safely serializes JSON-LD so `</script>` or HTML-unsafe characters can never break markup.
 */
export function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}

export interface ProductJsonLdOptions {
  siteUrl?: string;
  allowZeroStock?: boolean;
}

/**
 * Builds a Schema.org Product JSON-LD object using the exact same retail price
 * and availability logic as the public product page (for guests / crawlers).
 */
export function buildProductJsonLd(
  product: Product,
  options: ProductJsonLdOptions = {}
): Record<string, unknown> {
  const siteUrl = (options.siteUrl || getCanonicalSiteUrl()).replace(/\/+$/, '');
  const productUrl = getProductCanonicalUrl(product, siteUrl);
  const availability = getAvailabilityDisplay(product, {
    allowZeroStock: options.allowZeroStock !== false,
  });

  // Same price logic as product page / product cards (RETAIL tier for guests)
  const retailPrice = getProductEffectivePrice(product, 'RETAIL');

  const rawImages = Array.isArray(product.images)
    ? product.images.filter((img): img is string => typeof img === 'string' && img.trim().length > 0)
    : [];
  const legacyImage = (product as { image?: string }).image;
  const imageList =
    rawImages.length > 0
      ? rawImages.map((img) => toAbsoluteUrl(img, siteUrl))
      : [toAbsoluteUrl(legacyImage || DEFAULT_PRODUCT_IMAGE, siteUrl)];

  const description = (product.description || product.tagline || product.name || '').trim();
  const sku = (product.sku || `ALH-${product.id}`).trim();
  const brandName = (product.brand || 'AL-HAMD').trim();

  const offer: Record<string, unknown> = {
    '@type': 'Offer',
    url: productUrl,
    priceCurrency: 'PKR',
    availability: availability.schemaUrl,
    itemCondition: 'https://schema.org/NewCondition',
    seller: {
      '@type': 'Organization',
      name: 'AL-HAMD SHOP',
    },
  };

  if (Number.isFinite(retailPrice) && retailPrice > 0) {
    offer.price = retailPrice;
  }

  const schema: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.name,
    image: imageList,
    description,
    sku,
    brand: {
      '@type': 'Brand',
      name: brandName,
    },
    offers: offer,
  };

  if (product.rating && product.reviewCount && product.reviewCount > 0) {
    schema.aggregateRating = {
      '@type': 'AggregateRating',
      ratingValue: product.rating,
      reviewCount: product.reviewCount,
    };
  }

  return schema;
}

export interface ItemListJsonLdInput {
  name: string;
  url: string;
  products: Product[];
  siteUrl?: string;
  maxItems?: number;
}

/**
 * Builds a Schema.org ItemList JSON-LD object for Home and Category listing pages.
 */
export function buildItemListJsonLd({
  name,
  url,
  products,
  siteUrl = getCanonicalSiteUrl(),
  maxItems = 24,
}: ItemListJsonLdInput): Record<string, unknown> {
  const base = siteUrl.replace(/\/+$/, '');
  const seen = new Set<string>();
  const uniqueProducts: Product[] = [];

  for (const p of products) {
    if (!p || !p.id || seen.has(p.id)) continue;
    seen.add(p.id);
    uniqueProducts.push(p);
    if (uniqueProducts.length >= maxItems) break;
  }

  const itemListElement = uniqueProducts.map((product, index) => {
    const firstImg =
      (Array.isArray(product.images) && product.images.find((i) => typeof i === 'string' && i.trim())) ||
      (product as { image?: string }).image ||
      DEFAULT_PRODUCT_IMAGE;

    return {
      '@type': 'ListItem',
      position: index + 1,
      name: product.name,
      url: getProductCanonicalUrl(product, base),
      image: toAbsoluteUrl(firstImg, base),
    };
  });

  return {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name,
    url: toAbsoluteUrl(url, base),
    numberOfItems: itemListElement.length,
    itemListElement,
  };
}

