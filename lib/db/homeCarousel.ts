import 'server-only';
import { RowDataPacket } from 'mysql2/promise';
import type { Product } from '@/types';
import { isDbConfigured, query } from '@/lib/db/mysql';
import { getAllProductsFromDb } from '@/lib/db/repositories/products';
import { getServerProducts } from '@/lib/db/productsServer';
import { projectMinimalCardProduct } from '@/lib/db/serverCatalog';
import { serverCache } from '@/lib/cache/memoryCache';
import { toUtcSqlDateTime } from '@/lib/time/pakistanTime';
import {
  DEFAULT_HOME_CAROUSEL_HEADING,
  HomeCarouselSettings,
} from '@/lib/db/siteUiSettings';
import { getHomeCarouselSettings } from '@/lib/db/repositories/siteUiSettings';
import {
  getCarouselSalesWindows,
  SalesAggregateRow,
  selectAutoCarouselProducts,
  selectManualCarouselProducts,
} from '@/lib/homeCarouselLogic';

export const HOME_CAROUSEL_CACHE_KEY = 'home_carousel:public';
export const HOME_CAROUSEL_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

const EXCLUDED_ORDER_STATUSES_SQL =
  "LOWER(TRIM(COALESCE(o.status, ''))) NOT IN ('cancelled', 'canceled', 'returned', 'refunded', 'void', 'voided')";

export interface HomeCarouselPublicData {
  heading: string;
  mode: HomeCarouselSettings['mode'];
  count: number;
  products: Product[];
}

export function invalidateHomeCarouselCache(): void {
  serverCache.invalidate('home_carousel:');
}

async function querySalesRankingSince(startUtcSql: string): Promise<SalesAggregateRow[]> {
  if (!isDbConfigured()) return [];
  try {
    const rows = await query<RowDataPacket[]>(
      `SELECT oi.product_id AS product_id, COALESCE(SUM(oi.quantity), 0) AS units_sold
       FROM order_items oi
       INNER JOIN orders o ON o.id = oi.order_id
       WHERE ${EXCLUDED_ORDER_STATUSES_SQL}
         AND o.created_at >= ?
         AND oi.product_id IS NOT NULL
         AND TRIM(oi.product_id) != ''
       GROUP BY oi.product_id
       ORDER BY units_sold DESC`,
      [startUtcSql]
    );
    return (rows || []).map((r) => ({
      productId: String(r.product_id),
      unitsSold: Number(r.units_sold || 0),
    }));
  } catch (err) {
    console.warn('[HomeCarousel] Sales ranking query failed:', err);
    return [];
  }
}

async function loadAllCatalogProducts(): Promise<Product[]> {
  if (isDbConfigured()) {
    try {
      const dbProducts = await getAllProductsFromDb();
      if (Array.isArray(dbProducts) && dbProducts.length > 0) {
        return dbProducts;
      }
    } catch (err) {
      console.warn('[HomeCarousel] getAllProductsFromDb failed, falling back:', err);
    }
  }
  return getServerProducts();
}

async function computeHomeCarouselData(options?: {
  now?: Date;
  settingsOverride?: HomeCarouselSettings;
  projectPublic?: boolean;
}): Promise<HomeCarouselPublicData> {
  const settings = options?.settingsOverride ?? (await getHomeCarouselSettings()).settings;
  const heading = settings.heading?.trim() || DEFAULT_HOME_CAROUSEL_HEADING;
  const count = settings.count || 8;
  const allProducts = await loadAllCatalogProducts();

  let selected: Product[] = [];
  if (settings.mode === 'manual') {
    selected = selectManualCarouselProducts({
      productIds: settings.productIds,
      products: allProducts,
      count,
    });
  } else {
    const now = options?.now ?? new Date();
    const { sevenDaysStart, thirtyDaysStart } = getCarouselSalesWindows(now);
    const [sales7d, sales30d] = await Promise.all([
      querySalesRankingSince(toUtcSqlDateTime(sevenDaysStart)),
      querySalesRankingSince(toUtcSqlDateTime(thirtyDaysStart)),
    ]);
    selected = selectAutoCarouselProducts({
      sales7d,
      sales30d,
      products: allProducts,
      count,
    });
  }

  const products =
    options?.projectPublic === false
      ? selected
      : selected.map((p) => projectMinimalCardProduct(p));

  return {
    heading,
    mode: settings.mode,
    count,
    products,
  };
}

/**
 * Returns the public Home Carousel data, cached on the server for 5 minutes.
 * Pass `bypassCache: true` for admin preview or testing.
 */
export async function getHomeCarouselData(options?: {
  bypassCache?: boolean;
  now?: Date;
  settingsOverride?: HomeCarouselSettings;
  projectPublic?: boolean;
}): Promise<HomeCarouselPublicData> {
  if (options?.bypassCache || options?.now || options?.settingsOverride || options?.projectPublic === false) {
    return computeHomeCarouselData(options);
  }
  return serverCache.getOrSet(
    HOME_CAROUSEL_CACHE_KEY,
    () => computeHomeCarouselData({ projectPublic: true }),
    HOME_CAROUSEL_CACHE_TTL_MS
  );
}

