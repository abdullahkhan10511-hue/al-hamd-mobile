import type { Product } from '@/types';

export interface AdminProductSearchParams {
  search?: string;
  category?: string;
  brand?: string;
  status?: string;
  stockStatus?: string;
  page?: number;
  limit?: number;
}

export interface AdminProductSearchResult {
  products: Product[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  hasMore: boolean;
}

/**
 * Fetches paginated products from the authoritative admin database API.
 * Used by admin product pickers (Homepage, Deals, Promo Codes) instead of legacy localStorage caches.
 */
export async function searchAdminProductsPaginated(
  params: AdminProductSearchParams = {}
): Promise<AdminProductSearchResult> {
  const qs = new URLSearchParams();
  qs.set('paginated', 'true');
  qs.set('page', String(params.page ?? 1));
  qs.set('limit', String(params.limit ?? 25));

  if (params.search && params.search.trim()) {
    qs.set('search', params.search.trim());
  }
  if (params.category && params.category !== 'all') {
    qs.set('category', params.category);
  }
  if (params.brand && params.brand !== 'all') {
    qs.set('brand', params.brand);
  }
  if (params.status && params.status !== 'all') {
    qs.set('status', params.status);
  }
  if (params.stockStatus && params.stockStatus !== 'all') {
    qs.set('stockStatus', params.stockStatus);
  }

  const res = await fetch(`/api/admin/products?${qs.toString()}`, {
    credentials: 'include',
    cache: 'no-store',
  });

  if (!res.ok) {
    throw new Error(`Failed to search products (HTTP ${res.status})`);
  }

  const data = await res.json();
  return {
    products: Array.isArray(data.products) ? data.products : [],
    total: Number(data.total ?? 0),
    page: Number(data.page ?? 1),
    limit: Number(data.limit ?? (params.limit ?? 25)),
    totalPages: Number(data.totalPages ?? 1),
    hasMore: Boolean(data.hasMore),
  };
}
