'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import {
  ClipboardCheck,
  Search,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  Edit3,
  ChevronLeft,
  ChevronRight,
  Package,
  Tag,
  Building2,
  Crown,
  HelpCircle,
} from 'lucide-react';
import { formatPrice } from '@/lib/utils';
import { getCategoryPlaceholder } from '@/lib/placeholders';
import type {
  PricingCheckFilter,
  PricingCheckRow,
  PricingCheckSummary,
  PriceSource,
} from '@/lib/billing/pricingCheck';

const FILTER_TABS: Array<{ id: PricingCheckFilter; label: string }> = [
  { id: 'missing_retail', label: 'Missing Retail' },
  { id: 'missing_wholesale', label: 'Missing Wholesale' },
  { id: 'missing_super_wholesale', label: 'Missing Super-Wholesale' },
  { id: 'missing_both', label: 'Missing Both' },
  { id: 'all', label: 'All Active' },
];

function SourceBadge({ source }: { source: PriceSource }) {
  if (source === 'model') {
    return (
      <span className="inline-block px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wide bg-indigo-50 text-indigo-700 border border-indigo-200">
        model
      </span>
    );
  }
  if (source === 'product') {
    return (
      <span className="inline-block px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wide bg-neutral-100 text-neutral-600 border border-neutral-200">
        product
      </span>
    );
  }
  return (
    <span className="inline-block px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wide bg-rose-50 text-rose-600 border border-rose-200">
      none
    </span>
  );
}

function PricingProductThumbnail({ row }: { row: PricingCheckRow }) {
  const [failedSrcs, setFailedSrcs] = useState<Set<string>>(() => new Set());

  const candidates = useMemo(() => {
    const list: string[] = [];
    if (Array.isArray(row.images)) {
      for (const src of row.images) {
        if (typeof src === 'string' && src.trim() && !list.includes(src.trim())) {
          list.push(src.trim());
        }
      }
    }
    if (row.image && row.image.trim() && !list.includes(row.image.trim())) {
      list.unshift(row.image.trim());
    }
    return list;
  }, [row.image, row.images]);

  const activeSrc = useMemo(
    () => candidates.find((src) => !failedSrcs.has(src)) || null,
    [candidates, failedSrcs]
  );

  const placeholderSrc = useMemo(
    () => getCategoryPlaceholder(row.categorySlug || row.category, row.name),
    [row.categorySlug, row.category, row.name]
  );

  const handleImageError = (src: string) => {
    setFailedSrcs((prev) => {
      if (prev.has(src)) return prev;
      const next = new Set(prev);
      next.add(src);
      return next;
    });
  };

  return (
    <div className="relative w-10 h-10 rounded-lg overflow-hidden border border-neutral-200 bg-[#f5f5f5] shrink-0">
      {activeSrc ? (
        <Image
          src={activeSrc}
          alt={row.name}
          fill
          sizes="40px"
          unoptimized={
            activeSrc.startsWith('http://') ||
            activeSrc.startsWith('https://') ||
            activeSrc.toLowerCase().endsWith('.svg') ||
            activeSrc.startsWith('data:')
          }
          onError={() => handleImageError(activeSrc)}
          className="object-contain p-0.5"
        />
      ) : (
        <Image
          src={placeholderSrc}
          alt={row.name}
          fill
          sizes="40px"
          unoptimized
          data-placeholder="true"
          className="object-contain p-1"
        />
      )}
    </div>
  );
}

export default function AdminPricingCheckPage() {
  const [filter, setFilter] = useState<PricingCheckFilter>('missing_both');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<PricingCheckSummary>({
    totalActive: 0,
    withRetail: 0,
    withWholesale: 0,
    withSuperWholesale: 0,
    missingRetail: 0,
    missingWholesale: 0,
    missingSuperWholesale: 0,
    withNeither: 0,
    withWarnings: 0,
  });
  const [categories, setCategories] = useState<string[]>([]);
  const [items, setItems] = useState<PricingCheckRow[]>([]);
  const [pagination, setPagination] = useState({
    page: 1,
    pageSize: 50,
    totalItems: 0,
    totalPages: 1,
  });

  // Debounce search input so typing is smooth even with 586+ products
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        filter,
        page: String(page),
        pageSize: '50',
      });
      if (debouncedSearch) params.set('search', debouncedSearch);
      if (category && category !== 'all') params.set('category', category);

      const res = await fetch(`/api/admin/pricing-check?${params.toString()}`, {
        credentials: 'include',
        cache: 'no-store',
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        setError(json?.error || `Failed to load pricing check (HTTP ${res.status}).`);
        return;
      }

      setSummary(json.summary);
      setCategories(Array.isArray(json.categories) ? json.categories : []);
      setItems(Array.isArray(json.items) ? json.items : []);
      if (json.pagination) setPagination(json.pagination);
    } catch {
      setError('Network error while loading pricing check.');
    } finally {
      setLoading(false);
    }
  }, [filter, debouncedSearch, category, page]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleFilterChange = (next: PricingCheckFilter) => {
    setFilter(next);
    setPage(1);
  };

  const handleCategoryChange = (next: string) => {
    setCategory(next);
    setPage(1);
  };

  return (
    <div className="space-y-6" data-testid="pricing-check-page">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <ClipboardCheck className="w-6 h-6 text-neutral-900" />
            <h1 className="text-2xl font-extrabold text-neutral-950 tracking-tight">
              Pricing Check
            </h1>
          </div>
          <p className="text-xs text-neutral-500 mt-1">
            Audit active products for missing retail, wholesale &amp; super-wholesale prices (checks both product and model prices).
          </p>
        </div>

        <button
          type="button"
          onClick={loadData}
          disabled={loading}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white border border-neutral-200 text-neutral-800 font-semibold text-xs hover:bg-neutral-50 transition-colors cursor-pointer disabled:opacity-50 self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
        <button
          type="button"
          onClick={() => handleFilterChange('all')}
          className={`text-left bg-white p-5 rounded-2xl border shadow-xs transition-colors cursor-pointer ${
            filter === 'all' ? 'border-neutral-900 ring-1 ring-neutral-900' : 'border-neutral-200/80 hover:border-neutral-300'
          }`}
          data-testid="pricing-card-total-active"
        >
          <div className="flex items-center justify-between text-neutral-500 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider">Active Products</span>
            <Package className="w-4 h-4 text-neutral-700" />
          </div>
          <p className="text-2xl font-extrabold text-neutral-950 font-mono">
            {summary.totalActive}
          </p>
          <span className="text-[11px] text-neutral-500 mt-1 block">
            {summary.withWarnings > 0 ? `${summary.withWarnings} missing prices` : 'All prices set'}
          </span>
        </button>

        <button
          type="button"
          onClick={() => handleFilterChange('missing_retail')}
          className={`text-left bg-white p-5 rounded-2xl border shadow-xs transition-colors cursor-pointer ${
            filter === 'missing_retail' ? 'border-neutral-900 ring-1 ring-neutral-900' : 'border-neutral-200/80 hover:border-neutral-300'
          }`}
          data-testid="pricing-card-missing-retail"
        >
          <div className="flex items-center justify-between text-neutral-500 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider">Missing Retail</span>
            <Tag className="w-4 h-4 text-rose-600" />
          </div>
          <p className="text-2xl font-extrabold text-rose-700 font-mono">
            {summary.missingRetail}
          </p>
          <span className="text-[11px] text-neutral-500 mt-1 block">
            {summary.withRetail} with retail set
          </span>
        </button>

        <button
          type="button"
          onClick={() => handleFilterChange('missing_wholesale')}
          className={`text-left bg-white p-5 rounded-2xl border shadow-xs transition-colors cursor-pointer ${
            filter === 'missing_wholesale' ? 'border-neutral-900 ring-1 ring-neutral-900' : 'border-neutral-200/80 hover:border-neutral-300'
          }`}
          data-testid="pricing-card-wholesale"
        >
          <div className="flex items-center justify-between text-neutral-500 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider">Missing Wholesale</span>
            <Building2 className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-2xl font-extrabold text-emerald-700 font-mono">
            {summary.missingWholesale}
          </p>
          <span className="text-[11px] text-neutral-500 mt-1 block">
            {summary.withWholesale} with wholesale set
          </span>
        </button>

        <button
          type="button"
          onClick={() => handleFilterChange('missing_super_wholesale')}
          className={`text-left bg-white p-5 rounded-2xl border shadow-xs transition-colors cursor-pointer ${
            filter === 'missing_super_wholesale' ? 'border-neutral-900 ring-1 ring-neutral-900' : 'border-neutral-200/80 hover:border-neutral-300'
          }`}
          data-testid="pricing-card-super-wholesale"
        >
          <div className="flex items-center justify-between text-neutral-500 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider">Missing Super-Wholesale</span>
            <Crown className="w-4 h-4 text-indigo-600" />
          </div>
          <p className="text-2xl font-extrabold text-indigo-700 font-mono">
            {summary.missingSuperWholesale}
          </p>
          <span className="text-[11px] text-neutral-500 mt-1 block">
            {summary.withSuperWholesale} with super-wholesale set
          </span>
        </button>

        <button
          type="button"
          onClick={() => handleFilterChange('missing_both')}
          className={`text-left bg-white p-5 rounded-2xl border shadow-xs transition-colors cursor-pointer ${
            filter === 'missing_both' ? 'border-neutral-900 ring-1 ring-neutral-900' : 'border-neutral-200/80 hover:border-neutral-300'
          }`}
          data-testid="pricing-card-missing-both"
        >
          <div className="flex items-center justify-between text-neutral-500 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider">Missing Both</span>
            <HelpCircle className="w-4 h-4 text-amber-600" />
          </div>
          <p className="text-2xl font-extrabold text-amber-700 font-mono">
            {summary.withNeither}
          </p>
          <span className="text-[11px] text-neutral-500 mt-1 block">
            Missing wholesale &amp; super-wholesale
          </span>
        </button>
      </div>

      {/* Filters & Search Bar */}
      <div className="bg-white rounded-2xl border border-neutral-200/80 p-4 space-y-3 shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          {FILTER_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => handleFilterChange(tab.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                filter === tab.id
                  ? 'bg-neutral-950 text-white shadow-xs'
                  : 'bg-neutral-100 text-neutral-700 hover:bg-neutral-200'
              }`}
              data-testid={`pricing-filter-${tab.id}`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search by product name, SKU, brand, or category..."
              className="w-full pl-9 pr-3 py-2 bg-neutral-50 border border-neutral-200 rounded-xl text-xs text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:ring-1 focus:ring-neutral-900 focus:bg-white"
              data-testid="pricing-search-input"
            />
          </div>

          <select
            value={category}
            onChange={(e) => handleCategoryChange(e.target.value)}
            aria-label="Filter by category"
            className="sm:w-56 px-3 py-2 bg-neutral-50 border border-neutral-200 rounded-xl text-xs font-semibold text-neutral-800 focus:outline-none focus:ring-1 focus:ring-neutral-900 cursor-pointer"
            data-testid="pricing-category-select"
          >
            <option value="all">All Categories</option>
            {categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
          {error}
        </div>
      )}

      {/* Table */}
      <div className="bg-white rounded-2xl border border-neutral-200/80 shadow-xs overflow-hidden">
        <div className="px-4 py-3 border-b border-neutral-100 flex items-center justify-between text-xs text-neutral-500">
          <span>
            Showing <strong className="text-neutral-900">{items.length}</strong> of{' '}
            <strong className="text-neutral-900">{pagination.totalItems}</strong> matching products
          </span>
          <span>
            Page <strong className="text-neutral-900">{pagination.page}</strong> of{' '}
            <strong className="text-neutral-900">{pagination.totalPages}</strong> (50 / page)
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-neutral-50 text-neutral-500 uppercase tracking-wider font-semibold border-b border-neutral-100">
              <tr>
                <th className="py-3 px-4">Product</th>
                <th className="py-3 px-3">Category</th>
                <th className="py-3 px-3">Retail</th>
                <th className="py-3 px-3">Wholesale</th>
                <th className="py-3 px-3">Super-Wholesale</th>
                <th className="py-3 px-3">Status</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100">
              {loading && items.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-neutral-400">
                    Loading pricing audit...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-neutral-400">
                    No active products match the current filter.
                  </td>
                </tr>
              ) : (
                items.map((row) => (
                  <tr key={row.id} className="hover:bg-neutral-50/70 transition-colors">
                    {/* Image + Name */}
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-3 min-w-[200px]">
                        <PricingProductThumbnail row={row} />
                        <div className="min-w-0">
                          <p className="font-semibold text-neutral-900 truncate max-w-[260px]" title={row.name}>
                            {row.name}
                          </p>
                          <p className="text-[10px] text-neutral-400 truncate">
                            {row.sku ? `SKU: ${row.sku}` : row.id}
                            {row.modelCount > 0 ? ` · ${row.modelCount} model${row.modelCount > 1 ? 's' : ''}` : ''}
                          </p>
                        </div>
                      </div>
                    </td>

                    {/* Category */}
                    <td className="py-3 px-3 text-neutral-700 font-medium whitespace-nowrap">
                      {row.category}
                    </td>

                    {/* Retail + Source */}
                    <td className="py-3 px-3 whitespace-nowrap">
                      <div className="flex flex-col items-start gap-1">
                        <span className={`font-mono font-bold ${row.retailPrice <= 0 ? 'text-rose-600' : 'text-neutral-900'}`}>
                          {row.retailPrice > 0 ? formatPrice(row.retailPrice) : '—'}
                        </span>
                        <SourceBadge source={row.retailSource} />
                      </div>
                    </td>

                    {/* Wholesale + Source */}
                    <td className="py-3 px-3 whitespace-nowrap">
                      <div className="flex flex-col items-start gap-1">
                        <span className={`font-mono font-semibold ${row.wholesalePrice ? 'text-neutral-900' : 'text-neutral-400'}`}>
                          {row.wholesalePrice ? formatPrice(row.wholesalePrice) : '—'}
                        </span>
                        <SourceBadge source={row.wholesaleSource} />
                      </div>
                    </td>

                    {/* Super-Wholesale + Source */}
                    <td className="py-3 px-3 whitespace-nowrap">
                      <div className="flex flex-col items-start gap-1">
                        <span className={`font-mono font-semibold ${row.superWholesalePrice ? 'text-neutral-900' : 'text-neutral-400'}`}>
                          {row.superWholesalePrice ? formatPrice(row.superWholesalePrice) : '—'}
                        </span>
                        <SourceBadge source={row.superWholesaleSource} />
                      </div>
                    </td>

                    {/* Missing Prices / All prices set */}
                    <td className="py-3 px-3">
                      {row.warnings.length === 0 ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 whitespace-nowrap">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          <span>All prices set</span>
                        </span>
                      ) : (
                        <div className="flex flex-wrap gap-1">
                          {row.warnings.map((w) => (
                            <span
                              key={w.code}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200 whitespace-nowrap"
                            >
                              <AlertTriangle className="w-3 h-3 shrink-0" />
                              <span>{w.label}</span>
                            </span>
                          ))}
                        </div>
                      )}
                    </td>

                    {/* Edit Action */}
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <Link
                        href={`/admin/products/${encodeURIComponent(row.id)}`}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-neutral-900 hover:bg-neutral-800 text-white font-semibold text-[11px] transition-colors"
                      >
                        <Edit3 className="w-3 h-3" />
                        <span>Edit</span>
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {pagination.totalPages > 1 && (
          <div className="px-4 py-3 border-t border-neutral-100 flex items-center justify-between text-xs">
            <button
              type="button"
              disabled={pagination.page <= 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-neutral-200 bg-white hover:bg-neutral-50 text-neutral-700 font-semibold cursor-pointer disabled:opacity-40"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>Previous</span>
            </button>
            <span className="text-neutral-500 font-medium">
              Page {pagination.page} of {pagination.totalPages}
            </span>
            <button
              type="button"
              disabled={pagination.page >= pagination.totalPages || loading}
              onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-neutral-200 bg-white hover:bg-neutral-50 text-neutral-700 font-semibold cursor-pointer disabled:opacity-40"
            >
              <span>Next</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
