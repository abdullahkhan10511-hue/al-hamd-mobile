import React from 'react';
import { notFound, permanentRedirect } from 'next/navigation';
import { isDbConfigured } from '@/lib/db/mysql';
import { getProductByIdFromDb } from '@/lib/db/repositories/products';
import { getServerRelatedProducts } from '@/lib/db/serverCatalog';
import { getProducts } from '@/lib/db/products';
import { isStorefrontVisibleProduct } from '@/lib/utils';
import { sanitizeProductsForPublic } from '@/lib/productSanitizer';
import { ProductDetailClient } from '@/components/products/ProductDetailClient';
import { allowDevMockFallback } from '@/lib/env';

interface PageProps {
  params: Promise<{ id: string }>;
}

export default async function ProductByIdFallbackPage({ params }: PageProps) {
  const { id } = await params;
  const cleanId = decodeURIComponent(id || '').trim();
  if (!cleanId) notFound();

  let product: any = null;
  if (isDbConfigured()) {
    try {
      product = await getProductByIdFromDb(cleanId);
    } catch {
      product = null;
    }
  } else if (allowDevMockFallback()) {
    product = getProducts().find((p) => p.id === cleanId) || null;
  }

  if (!product || !isStorefrontVisibleProduct(product)) {
    notFound();
  }

  if (product.slug && typeof product.slug === 'string' && product.slug.trim()) {
    permanentRedirect(`/product/${encodeURIComponent(product.slug.trim())}`);
  }

  const [sanitizedProduct] = sanitizeProductsForPublic([product], 'RETAIL');
  const relatedRaw = await getServerRelatedProducts(
    product.categorySlug || '',
    product.id,
    4
  ).catch(() => []);
  const relatedProducts = sanitizeProductsForPublic(relatedRaw, 'RETAIL');

  const allowZeroStock = isDbConfigured()
    ? await import('@/lib/db/repositories/settings')
      .then((m) => m.getStoreSettingsFromDb())
      .then((s) => s?.allowZeroStockOnlineOrders !== false)
      .catch(() => true)
    : true;

  return (
    <ProductDetailClient
      initialProduct={sanitizedProduct}
      initialRelatedProducts={relatedProducts}
      allowZeroStockOnlineOrders={allowZeroStock}
    />
  );
}
