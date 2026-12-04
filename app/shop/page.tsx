import React from 'react';
import { ShopClient } from '@/components/shop/ShopClient';
import { isDbConfigured } from '@/lib/db/mysql';
import { getStorefrontProductsFromDb } from '@/lib/db/repositories/products';
import {
  getServerAllCategories,
  getServerAllBrands,
  projectMinimalCardProduct,
} from '@/lib/db/serverCatalog';
import { getServerProducts } from '@/lib/db/productsServer';
import { isStorefrontVisibleProduct } from '@/lib/utils';

export const revalidate = 300;

export default async function ShopPage() {
  let initialProducts: ReturnType<typeof projectMinimalCardProduct>[] = [];
  let initialTotal = 0;

  const [categories, brands] = await Promise.all([
    getServerAllCategories().catch(() => []),
    getServerAllBrands(true).catch(() => []),
  ]);

  if (isDbConfigured()) {
    try {
      const res = await getStorefrontProductsFromDb({
        page: 1,
        limit: 16,
        minimal: true,
        sortBy: 'featured',
      });
      initialProducts = res.products.map(projectMinimalCardProduct);
      initialTotal = res.total;
    } catch (err) {
      console.error('[ShopPage SSR] Failed to load initial products:', err);
    }
  }

  if (initialProducts.length === 0) {
    try {
      const local = getServerProducts().filter(isStorefrontVisibleProduct);
      initialTotal = local.length;
      initialProducts = local.slice(0, 16).map(projectMinimalCardProduct);
    } catch { }
  }

  return (
    <ShopClient
      initialProducts={initialProducts}
      initialTotal={initialTotal}
      initialCategories={categories}
      initialBrands={brands}
    />
  );
}
