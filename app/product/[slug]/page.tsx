import React from 'react';
import type { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import {
  getServerProductBySlug,
  getServerRelatedProducts,
} from '@/lib/db/serverCatalog';
import { ProductDetailClient } from '@/components/products/ProductDetailClient';
import { DEFAULT_PRODUCT_IMAGE } from '@/lib/utils';
import { sanitizeProductsForPublic } from '@/lib/productSanitizer';
import { getAvailabilityDisplay } from '@/lib/catalog/availability';
import { isDbConfigured } from '@/lib/db/mysql';
import { getStoreSettingsFromDb } from '@/lib/db/repositories/settings';

export const revalidate = 300;

interface PageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const product = await getServerProductBySlug(slug);

  if (!product) {
    return {
      title: 'Product Not Found',
      description: 'The requested product is not available in our catalog.',
      robots: {
        index: false,
        follow: false,
      },
    };
  }

  const siteUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://alhamdshop.com';
  const encodedSlug = encodeURIComponent(product.slug);
  const canonicalUrl = `${siteUrl.replace(/\/$/, '')}/product/${encodedSlug}`;
  const title = product.name;
  const description =
    product.description ||
    product.tagline ||
    `Buy authentic ${product.name} at AL-HAMD SHOP. Fast cash-on-delivery across Pakistan with guaranteed quality.`;
  const imageUrl = product.images?.[0] || (product as any).image || DEFAULT_PRODUCT_IMAGE;

  return {
    title,
    description,
    alternates: {
      canonical: canonicalUrl,
    },
    openGraph: {
      title,
      description,
      url: canonicalUrl,
      siteName: 'AL-HAMD SHOP',
      images: [
        {
          url: imageUrl,
          width: 800,
          height: 800,
          alt: product.name,
        },
      ],
      type: 'website',
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [imageUrl],
    },
    robots: {
      index: true,
      follow: true,
    },
  };
}

export default async function ProductDetailPage({ params }: PageProps) {
  const { slug } = await params;
  const product = await getServerProductBySlug(slug);

  // If product does not exist, return genuine HTTP 404
  if (!product) {
    notFound();
  }

  // 301/308 redirect to canonical slug if accessed via ID or unnormalized slug
  const decodedRawSlug = decodeURIComponent(slug || '').trim().toLowerCase();
  if (product.slug && product.slug.trim() && decodedRawSlug !== product.slug.trim().toLowerCase()) {
    permanentRedirect(`/product/${encodeURIComponent(product.slug.trim())}`);
  }

  // Fetch related products and store settings on the server
  const [relatedProducts, storeSettings] = await Promise.all([
    getServerRelatedProducts(product.categorySlug, product.id, 4),
    isDbConfigured() ? getStoreSettingsFromDb().catch(() => null) : Promise.resolve(null),
  ]);
  const allowZeroStock = storeSettings?.allowZeroStockOnlineOrders !== false;
  const availability = getAvailabilityDisplay(product, { allowZeroStock });

  const siteUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://alhamdshop.com';
  const productUrl = `${siteUrl.replace(/\/$/, '')}/product/${encodeURIComponent(product.slug)}`;
  const stockCount = product.shopStock ?? product.stock ?? 0;

  // Schema.org Product structured data for Googlebot
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.name,
    image: product.images?.[0] || (product as any).image || DEFAULT_PRODUCT_IMAGE,
    description: product.description || product.tagline || product.name,
    sku: product.sku || `ALH-${product.id}`,
    brand: {
      '@type': 'Brand',
      name: product.brand || 'AL-HAMD',
    },
    offers: {
      '@type': 'Offer',
      url: productUrl,
      priceCurrency: 'PKR',
      ...(Number(product.price) > 0 ? { price: Number(product.price) } : {}),
      availability: availability.schemaUrl,
      itemCondition: 'https://schema.org/NewCondition',
      seller: {
        '@type': 'Organization',
        name: 'AL-HAMD SHOP',
      },
    },
    ...(product.rating && product.reviewCount
      ? {
          aggregateRating: {
            '@type': 'AggregateRating',
            ratingValue: product.rating,
            reviewCount: product.reviewCount,
          },
        }
      : {}),
  };

  // Strip wholesale/super-wholesale prices from SSR RSC payload
  const safeProduct = sanitizeProductsForPublic([product], 'RETAIL')[0];
  const safeRelatedProducts = sanitizeProductsForPublic(relatedProducts, 'RETAIL');

  return (
    <>
      {/* JSON-LD Structured Data for Search Engines */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      {/* Interactive Product Details with Server Hydrated Initial Data */}
      <ProductDetailClient
        initialProduct={safeProduct}
        initialRelatedProducts={safeRelatedProducts}
        allowZeroStockOnlineOrders={allowZeroStock}
      />
    </>
  );
}
