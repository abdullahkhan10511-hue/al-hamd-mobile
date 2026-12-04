'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import Link from 'next/link';
import {
  Package,
  Plus,
  Search,
  Trash2,
  Edit2,
  Copy,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Download,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { deleteProduct, createProduct } from '@/lib/db/products';
import { deduplicateCategoriesById, syncCategoriesFromApi } from '@/lib/db/categories';
import { syncBrandsFromApi } from '@/lib/db/brands';
import { formatPrice } from '@/lib/utils';
import { Product, Category } from '@/types';
import { Brand } from '@/types/admin';
import { useAdminAuth } from '@/context/AdminAuthContext';

export default function AdminProductsPage() {
  const { admin, isManager } = useAdminAuth();

  // Never initialize from localStorage/seed data — wait for authoritative SQL response
  const [products, setProducts] = useState<Product[]>([]);
  const [totalCount, setTotalCount] = useState<number | null>(null);
  const [totalPages, setTotalPages] = useState<number>(1);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(50);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Categories & Brands for filter dropdowns (fetched from API, not localStorage)
  const [categories, setCategories] = useState<Category[]>([]);
  const [brands, setBrands] = useState<Brand[]>([]);

  // SQL Filter & Sort states
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [selectedBrand, setSelectedBrand] = useState('all');
  const [selectedStatus, setSelectedStatus] = useState('all');
  const [selectedStockStatus, setSelectedStockStatus] = useState('all');
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [sortBy, setSortBy] = useState('newest');

  // Single delete state
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Bulk selection & actions state
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [selectAllMatching, setSelectAllMatching] = useState<boolean>(false);
  const [bulkActionPending, setBulkActionPending] = useState<boolean>(false);
  const [bulkConfirmModal, setBulkConfirmModal] = useState<{
    action: 'archive' | 'restore' | 'status';
    statusValue?: 'active' | 'inactive';
  } | null>(null);

  const [toastMessage, setToastMessage] = useState<{ type: 'success' | 'info' | 'error'; text: string } | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const showToast = (text: string, type: 'success' | 'info' | 'error' = 'success') => {
    setToastMessage({ text, type });
    setTimeout(() => setToastMessage(null), 4000);
  };

  // Debounce search input
  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(searchQuery);
      setCurrentPage(1);
    }, 250);
    return () => clearTimeout(t);
  }, [searchQuery]);

  // Load filter dropdown options from API
  useEffect(() => {
    syncCategoriesFromApi(true, true)
      .then((cats) => {
        if (Array.isArray(cats)) setCategories(deduplicateCategoriesById(cats));
      })
      .catch(() => {});
    syncBrandsFromApi()
      .then((brs) => {
        if (Array.isArray(brs)) setBrands(brs);
      })
      .catch(() => {});
  }, []);

  const buildFilterQueryParams = useCallback(
    (overridePage?: number, forExport = false) => {
      const params = new URLSearchParams();
      if (forExport) {
        params.set('export', 'true');
      } else {
        params.set('paginated', 'true');
        params.set('page', String(overridePage ?? currentPage));
        params.set('limit', String(pageSize));
      }
      if (debouncedSearch.trim()) params.set('search', debouncedSearch.trim());
      if (selectedCategory !== 'all') params.set('category', selectedCategory);
      if (selectedBrand !== 'all') params.set('brand', selectedBrand);
      if (selectedStatus !== 'all') params.set('status', selectedStatus);
      if (selectedStockStatus !== 'all') params.set('stockStatus', selectedStockStatus);
      if (minPrice.trim() && !isNaN(Number(minPrice))) params.set('minPrice', minPrice.trim());
      if (maxPrice.trim() && !isNaN(Number(maxPrice))) params.set('maxPrice', maxPrice.trim());
      if (sortBy) params.set('sort', sortBy);
      return params;
    },
    [
      currentPage,
      pageSize,
      debouncedSearch,
      selectedCategory,
      selectedBrand,
      selectedStatus,
      selectedStockStatus,
      minPrice,
      maxPrice,
      sortBy,
    ]
  );

  const fetchProducts = useCallback(
    async (pageToFetch = currentPage) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setIsLoading(true);
      setLoadError(null);
      try {
        const params = buildFilterQueryParams(pageToFetch, false);
        const res = await fetch(`/api/admin/products?${params.toString()}`, {
          cache: 'no-store',
          credentials: 'include',
          signal: controller.signal,
        });
        if (!res.ok) {
          throw new Error(`Server returned HTTP ${res.status}`);
        }
        const data = await res.json();
        if (!data.success) {
          throw new Error(data.error || 'Failed to load products');
        }
        setProducts(Array.isArray(data.products) ? data.products : []);
        setTotalCount(typeof data.total === 'number' ? data.total : 0);
        setTotalPages(typeof data.totalPages === 'number' ? data.totalPages : 1);
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
        setLoadError(err?.message || 'Failed to load products from server.');
      } finally {
        if (abortRef.current === controller && !controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    },
    [buildFilterQueryParams, currentPage]
  );

  useEffect(() => {
    fetchProducts(currentPage);
    return () => {
      abortRef.current?.abort();
    };
  }, [fetchProducts, currentPage]);

  const handleDelete = async (id: string) => {
    setIsDeleting(true);
    try {
      const res = await deleteProduct(id, admin?.email);
      setDeleteConfirmId(null);
      setIsDeleting(false);
      if (res.success) {
        showToast(res.message || 'Product deleted successfully.', 'success');
        fetchProducts(currentPage);
      } else {
        showToast(res.message || res.error || 'Failed to delete product.', 'error');
      }
    } catch {
      setIsDeleting(false);
      showToast('An error occurred while deleting product.', 'error');
    }
  };

  const handleDuplicate = async (p: any) => {
    const randomSuffix = Math.floor(100 + Math.random() * 900);
    await createProduct({
      ...p,
      name: `${p.name} (Copy)`,
      slug: `${p.slug}-copy-${randomSuffix}`,
      sku: `${p.sku}-CP${randomSuffix}`,
    });
    showToast('Product duplicated.', 'success');
    fetchProducts(currentPage);
  };

  const toggleRowSelect = (id: string) => {
    setSelectAllMatching(false);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectPage = () => {
    setSelectAllMatching(false);
    const allPageSelected = products.length > 0 && products.every((p) => selectedIds.has(p.id));
    if (allPageSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(products.map((p) => p.id)));
    }
  };

  const handleExportAllMatching = async () => {
    try {
      setBulkActionPending(true);
      const params = buildFilterQueryParams(1, true);
      const res = await fetch(`/api/admin/products?${params.toString()}`, {
        cache: 'no-store',
        credentials: 'include',
      });
      const data = await res.json();
      if (!res.ok || !data.success || !Array.isArray(data.products)) {
        throw new Error(data.error || 'Failed to export products');
      }
      const rowsToExport: Product[] = selectAllMatching || selectedIds.size === 0
        ? data.products
        : data.products.filter((p: Product) => selectedIds.has(p.id));

      const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const header = ['ID', 'Name', 'SKU', 'Category', 'Brand', 'Price', 'Stock', 'ShopStock', 'Status'].join(',');
      const lines = rowsToExport.map((p) =>
        [
          esc(p.id),
          esc(p.name),
          esc((p as any).sku || ''),
          esc(p.category || ''),
          esc(p.brand || ''),
          p.price ?? 0,
          p.stock ?? 0,
          (p as any).shopStock ?? 0,
          esc(p.status || 'active'),
        ].join(',')
      );
      const csv = [header, ...lines].join('\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `alhamd-products-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      showToast(`Exported ${rowsToExport.length} product(s) to CSV.`, 'success');
    } catch (err: any) {
      showToast(err?.message || 'Export failed.', 'error');
    } finally {
      setBulkActionPending(false);
    }
  };

  const executeBulkAction = async () => {
    if (!bulkConfirmModal) return;
    if (selectedCountDisplay > 200) {
      showToast('Maximum 200 products allowed per bulk request. Please narrow your filters.', 'error');
      return;
    }

    try {
      setBulkActionPending(true);
      const res = await fetch('/api/admin/products/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          scope: selectAllMatching ? 'all_matching' : 'selected',
          ids: Array.from(selectedIds),
          filters: {
            search: debouncedSearch.trim() || undefined,
            category: selectedCategory !== 'all' ? selectedCategory : undefined,
            brand: selectedBrand !== 'all' ? selectedBrand : undefined,
            status: selectedStatus !== 'all' ? selectedStatus : undefined,
            stockStatus: selectedStockStatus !== 'all' ? selectedStockStatus : undefined,
            minPrice: minPrice.trim() ? Number(minPrice) : undefined,
            maxPrice: maxPrice.trim() ? Number(maxPrice) : undefined,
          },
          action: bulkConfirmModal.action,
          value: bulkConfirmModal.action === 'status' ? { status: bulkConfirmModal.statusValue } : {},
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Bulk action failed');
      }
      showToast(`Updated ${data.affected ?? 0} product(s).`, 'success');
      setBulkConfirmModal(null);
      setSelectedIds(new Set());
      setSelectAllMatching(false);
      fetchProducts(currentPage);
    } catch (err: any) {
      showToast(err?.message || 'Bulk action failed.', 'error');
    } finally {
      setBulkActionPending(false);
    }
  };

  const resetFilters = () => {
    setSearchQuery('');
    setDebouncedSearch('');
    setSelectedCategory('all');
    setSelectedBrand('all');
    setSelectedStatus('all');
    setSelectedStockStatus('all');
    setMinPrice('');
    setMaxPrice('');
    setSortBy('newest');
    setCurrentPage(1);
  };

  const selectedCountDisplay = selectAllMatching ? (totalCount ?? 0) : selectedIds.size;
  const allPageSelected = products.length > 0 && products.every((p) => selectedIds.has(p.id));

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <span className="text-xs font-bold uppercase tracking-wider text-neutral-400">
            Inventory & Catalog
          </span>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-neutral-950 tracking-tight mt-1">
            {totalCount === null ? 'Products' : `Products (${totalCount})`}
          </h1>
          <p className="text-xs text-neutral-500 mt-1">
            {isLoading && totalCount === null
              ? 'Loading products...'
              : 'Manage SKU allocations, pricing, stock levels, images, and homepage badges.'}
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <button
            type="button"
            onClick={handleExportAllMatching}
            disabled={bulkActionPending || (totalCount ?? 0) === 0}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full border border-neutral-200 bg-white text-neutral-800 font-bold text-xs tracking-wider uppercase hover:bg-neutral-50 transition-colors cursor-pointer disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>

          <Link
            href="/admin/products/new"
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-neutral-950 text-white font-bold text-xs tracking-wider uppercase hover:bg-neutral-800 transition-colors shadow-sm cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Add Product</span>
          </Link>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="bg-white p-4 rounded-2xl border border-neutral-200/80 shadow-xs space-y-3 text-xs">
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by name, SKU, brand..."
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-neutral-50 border border-neutral-200 focus:outline-none focus:border-neutral-950"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedCategory}
              onChange={(e) => {
                setSelectedCategory(e.target.value);
                setCurrentPage(1);
              }}
              className="p-2 rounded-xl border border-neutral-200 bg-neutral-50 font-medium"
            >
              <option value="all">All Categories</option>
              {categories.map((c) => (
                <option key={c.id} value={c.slug}>
                  {c.name}
                </option>
              ))}
            </select>

            <select
              value={selectedBrand}
              onChange={(e) => {
                setSelectedBrand(e.target.value);
                setCurrentPage(1);
              }}
              className="p-2 rounded-xl border border-neutral-200 bg-neutral-50 font-medium"
            >
              <option value="all">All Brands</option>
              {brands.map((b) => (
                <option key={b.id} value={b.slug}>
                  {b.name}
                </option>
              ))}
            </select>

            <select
              value={selectedStatus}
              onChange={(e) => {
                setSelectedStatus(e.target.value);
                setCurrentPage(1);
              }}
              className="p-2 rounded-xl border border-neutral-200 bg-neutral-50 font-medium"
            >
              <option value="all">All Statuses</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
              <option value="archived">Archived</option>
            </select>

            <select
              value={selectedStockStatus}
              onChange={(e) => {
                setSelectedStockStatus(e.target.value);
                setCurrentPage(1);
              }}
              className="p-2 rounded-xl border border-neutral-200 bg-neutral-50 font-medium"
            >
              <option value="all">All Stock</option>
              <option value="in">In Stock</option>
              <option value="low">Low Stock</option>
              <option value="out">Out of Stock</option>
            </select>

            <input
              type="number"
              min="0"
              value={minPrice}
              onChange={(e) => {
                setMinPrice(e.target.value);
                setCurrentPage(1);
              }}
              placeholder="Min Rs."
              className="w-24 p-2 rounded-xl border border-neutral-200 bg-neutral-50"
            />
            <input
              type="number"
              min="0"
              value={maxPrice}
              onChange={(e) => {
                setMaxPrice(e.target.value);
                setCurrentPage(1);
              }}
              placeholder="Max Rs."
              className="w-24 p-2 rounded-xl border border-neutral-200 bg-neutral-50"
            />

            <select
              value={sortBy}
              onChange={(e) => {
                setSortBy(e.target.value);
                setCurrentPage(1);
              }}
              className="p-2 rounded-xl border border-neutral-200 bg-neutral-50 font-medium"
            >
              <option value="newest">Sort: Newest</option>
              <option value="oldest">Sort: Oldest</option>
              <option value="name-asc">Name: A-Z</option>
              <option value="name-desc">Name: Z-A</option>
              <option value="price-low">Price: Low to High</option>
              <option value="price-high">Price: High to Low</option>
              <option value="stock-low">Stock: Low to High</option>
              <option value="stock-high">Stock: High to Low</option>
            </select>

            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setCurrentPage(1);
              }}
              aria-label="Products per page"
              className="p-2 rounded-xl border border-neutral-200 bg-neutral-50 font-semibold"
            >
              <option value={25}>25 / page</option>
              <option value={50}>50 / page</option>
              <option value={100}>100 / page</option>
            </select>

            <button
              type="button"
              onClick={resetFilters}
              className="p-2 rounded-xl border border-neutral-200 hover:bg-neutral-100 text-neutral-600 cursor-pointer"
              title="Reset Filters"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Bulk Action Bar */}
      {selectedCountDisplay > 0 && (
        <div className="p-3.5 rounded-2xl bg-neutral-950 text-white text-xs flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 flex-wrap">
            <span className="font-bold">
              {selectedCountDisplay} product{selectedCountDisplay === 1 ? '' : 's'} selected
            </span>
            {!selectAllMatching && allPageSelected && (totalCount ?? 0) > products.length && (
              <button
                type="button"
                onClick={() => setSelectAllMatching(true)}
                className="underline text-amber-300 hover:text-amber-200 font-semibold cursor-pointer"
              >
                Select all {totalCount} matching products across all pages
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => setBulkConfirmModal({ action: 'restore' })}
              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 font-semibold cursor-pointer"
            >
              Restore Selected
            </button>
            <button
              type="button"
              onClick={() => setBulkConfirmModal({ action: 'status', statusValue: 'inactive' })}
              className="px-3 py-1.5 rounded-lg bg-neutral-700 hover:bg-neutral-600 font-semibold cursor-pointer"
            >
              Set Inactive
            </button>
            <button
              type="button"
              onClick={() => setBulkConfirmModal({ action: 'archive' })}
              className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 font-semibold cursor-pointer"
            >
              Archive Selected
            </button>
            <button
              type="button"
              onClick={handleExportAllMatching}
              className="px-3 py-1.5 rounded-lg bg-white text-neutral-950 hover:bg-neutral-200 font-semibold cursor-pointer"
            >
              Export Selected
            </button>
          </div>
        </div>
      )}

      {/* Products Table */}
      <div className="bg-white rounded-3xl border border-neutral-200/80 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-neutral-50/80 text-neutral-500 uppercase tracking-wider font-semibold border-b border-neutral-100">
              <tr>
                <th className="p-4 pl-6 w-10">
                  <input
                    type="checkbox"
                    checked={allPageSelected}
                    onChange={toggleSelectPage}
                    aria-label="Select all products on page"
                    className="w-4 h-4 rounded accent-neutral-950 cursor-pointer"
                  />
                </th>
                <th className="p-4">Product</th>
                <th className="p-4">SKU</th>
                <th className="p-4">Category</th>
                <th className="p-4">Brand</th>
                <th className="p-4">Price</th>
                <th className="p-4">Stock (WH / Shop)</th>
                <th className="p-4">Badges</th>
                <th className="p-4 pr-6 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100 font-medium">
              {isLoading ? (
                Array.from({ length: 8 }).map((_, idx) => (
                  <tr key={idx} className="animate-pulse">
                    <td className="p-4 pl-6">
                      <div className="w-4 h-4 bg-neutral-200 rounded" />
                    </td>
                    <td className="p-4">
                      <div className="flex items-center gap-3">
                        <div className="w-12 h-12 rounded-xl bg-neutral-200 shrink-0" />
                        <div className="space-y-1.5">
                          <div className="h-3.5 w-36 bg-neutral-200 rounded" />
                          <div className="h-2.5 w-24 bg-neutral-100 rounded" />
                        </div>
                      </div>
                    </td>
                    <td className="p-4"><div className="h-3 w-16 bg-neutral-200 rounded" /></td>
                    <td className="p-4"><div className="h-3 w-20 bg-neutral-200 rounded" /></td>
                    <td className="p-4"><div className="h-3 w-16 bg-neutral-200 rounded" /></td>
                    <td className="p-4"><div className="h-3 w-16 bg-neutral-200 rounded" /></td>
                    <td className="p-4"><div className="h-3 w-16 bg-neutral-200 rounded" /></td>
                    <td className="p-4"><div className="h-3 w-12 bg-neutral-200 rounded" /></td>
                    <td className="p-4 pr-6"><div className="h-3 w-16 bg-neutral-200 rounded ml-auto" /></td>
                  </tr>
                ))
              ) : loadError ? (
                <tr>
                  <td colSpan={9} className="p-8 text-center">
                    <p className="text-rose-600 font-semibold">{loadError}</p>
                    <button
                      type="button"
                      onClick={() => fetchProducts(currentPage)}
                      className="mt-3 px-4 py-2 rounded-full bg-neutral-950 text-white text-xs font-bold cursor-pointer"
                    >
                      Retry
                    </button>
                  </td>
                </tr>
              ) : products.length === 0 ? (
                <tr>
                  <td colSpan={9} className="p-8 text-center text-neutral-400">
                    No products matched your search filters.
                  </td>
                </tr>
              ) : (
                products.map((p) => (
                  <tr key={p.id} className="hover:bg-neutral-50/50 transition-colors">
                    <td className="p-4 pl-6">
                      <input
                        type="checkbox"
                        checked={selectAllMatching || selectedIds.has(p.id)}
                        onChange={() => toggleRowSelect(p.id)}
                        aria-label={`Select ${p.name}`}
                        className="w-4 h-4 rounded accent-neutral-950 cursor-pointer"
                      />
                    </td>
                    <td className="p-4">
                      <div className="flex items-center gap-3">
                        <div className="relative w-12 h-12 rounded-xl overflow-hidden bg-neutral-100 border border-neutral-200/80 shrink-0 flex items-center justify-center">
                          {p.images && p.images[0] ? (
                            <img src={p.images[0]} alt={p.name || 'Product'} className="w-full h-full object-cover" />
                          ) : (
                            <Package className="w-5 h-5 text-neutral-300" />
                          )}
                        </div>
                        <div>
                          <Link href={`/admin/products/${p.id}`} className="font-bold text-neutral-900 text-sm hover:underline block">
                            {p.name || 'Untitled Product'}
                          </Link>
                          <span className="text-[10px] text-neutral-400 font-mono">/{p.slug}</span>
                        </div>
                      </div>
                    </td>

                    <td className="p-4 font-mono font-bold text-neutral-700">{(p as any).sku || '—'}</td>

                    <td className="p-4 text-neutral-600">{p.category || '—'}</td>

                    <td className="p-4 text-neutral-600">{p.brand || '—'}</td>

                    <td className="p-4">
                      <span className="font-mono font-bold text-neutral-950 block">
                        {Number(p.price) > 0 ? formatPrice(p.price) : 'Price on request'}
                      </span>
                      {p.compareAtPrice && Number(p.compareAtPrice) > 0 && (
                        <span className="text-[10px] text-neutral-400 line-through font-mono">
                          {formatPrice(p.compareAtPrice)}
                        </span>
                      )}
                    </td>

                    <td className="p-4">
                      <div className="space-y-1 text-xs">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[10px] uppercase font-bold text-neutral-400">WH:</span>
                          <span className={`font-mono font-bold ${p.stock > 0 ? 'text-neutral-800' : 'text-rose-600'}`}>{p.stock}</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span className="text-[10px] uppercase font-bold text-sky-600">Shop:</span>
                          <span className={`font-mono font-bold ${((p as any).shopStock ?? 0) > 0 ? 'text-emerald-700' : 'text-rose-600'}`}>
                            {(p as any).shopStock ?? 0}
                          </span>
                        </div>
                      </div>
                    </td>

                    <td className="p-4">
                      <div className="flex flex-wrap gap-1">
                        {p.status === 'inactive' && (
                          <span className="px-2 py-0.5 rounded bg-neutral-200 text-neutral-700 text-[10px] font-bold uppercase">
                            Inactive
                          </span>
                        )}
                        {(p.isNew || (p as any).isNewArrival) && (
                          <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold uppercase">
                            New
                          </span>
                        )}
                        {p.isBestSeller && (
                          <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold uppercase">
                            Best
                          </span>
                        )}
                      </div>
                    </td>

                    <td className="p-4 pr-6 text-right space-x-1.5">
                      <Link
                        href={`/admin/products/${p.id}`}
                        className="p-1.5 rounded-lg hover:bg-neutral-100 inline-block text-neutral-600 hover:text-neutral-950"
                        title="Edit Product"
                      >
                        <Edit2 className="w-4 h-4" />
                      </Link>

                      <button
                        onClick={() => handleDuplicate(p)}
                        className="p-1.5 rounded-lg hover:bg-neutral-100 text-neutral-600 hover:text-neutral-950 cursor-pointer"
                        title="Duplicate Product"
                      >
                        <Copy className="w-4 h-4" />
                      </button>

                      {(admin?.role === 'SUPER_ADMIN' || admin?.isOwner) && (
                        <button
                          onClick={() => setDeleteConfirmId(p.id)}
                          className="p-1.5 rounded-lg hover:bg-rose-50 text-neutral-400 hover:text-rose-600 cursor-pointer"
                          title="Delete Product (SUPER_ADMIN Only)"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Server-side Pagination Controls */}
        {totalCount !== null && totalCount > 0 && (
          <div className="px-6 py-4 border-t border-neutral-100 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-neutral-600">
            <span>
              Page <strong>{currentPage}</strong> of <strong>{totalPages}</strong> · Showing{' '}
              <strong>{(currentPage - 1) * pageSize + 1}</strong>–
              <strong>{Math.min(currentPage * pageSize, totalCount)}</strong> of{' '}
              <strong>{totalCount}</strong> products
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={currentPage <= 1 || isLoading}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-full border border-neutral-200 hover:bg-neutral-50 disabled:opacity-40 cursor-pointer font-semibold"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Previous</span>
              </button>
              <button
                type="button"
                disabled={currentPage >= totalPages || isLoading}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-full border border-neutral-200 hover:bg-neutral-50 disabled:opacity-40 cursor-pointer font-semibold"
              >
                <span>Next</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Toast Notification */}
      <AnimatePresence>
        {toastMessage && (
          <motion.div
            initial={{ opacity: 0, y: -20, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -20, scale: 0.95 }}
            className={`fixed top-6 right-6 z-50 px-5 py-3.5 rounded-2xl shadow-xl border flex items-center gap-3 text-xs font-bold ${
              toastMessage.type === 'success'
                ? 'bg-emerald-950 text-emerald-100 border-emerald-800'
                : toastMessage.type === 'error'
                ? 'bg-rose-950 text-rose-100 border-rose-800'
                : 'bg-neutral-900 text-white border-neutral-800'
            }`}
          >
            {toastMessage.type === 'success' && <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />}
            {toastMessage.type === 'error' && <XCircle className="w-4 h-4 text-rose-400 shrink-0" />}
            {toastMessage.type === 'info' && <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />}
            <span>{toastMessage.text}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Single Delete Confirmation Modal */}
      {deleteConfirmId && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-6 sm:p-8 max-w-sm w-full shadow-2xl space-y-4">
            <h3 className="text-lg font-bold text-neutral-950">Delete Product?</h3>
            <p className="text-xs text-neutral-500">
              This action cannot be undone. Are you sure you want to remove this item from your catalog?
            </p>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                onClick={() => setDeleteConfirmId(null)}
                disabled={isDeleting}
                className="px-4 py-2 rounded-xl border border-neutral-200 text-xs font-semibold hover:bg-neutral-50 cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                onClick={() => handleDelete(deleteConfirmId)}
                disabled={isDeleting}
                className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700 cursor-pointer disabled:opacity-50"
              >
                {isDeleting ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bulk Confirmation Modal (Archive / Restore / Status, max 200 per request) */}
      {bulkConfirmModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-6 sm:p-8 max-w-md w-full shadow-2xl space-y-4">
            <h3 className="text-lg font-bold text-neutral-950">
              {bulkConfirmModal.action === 'archive'
                ? `Archive ${selectedCountDisplay} product${selectedCountDisplay === 1 ? '' : 's'}?`
                : bulkConfirmModal.action === 'restore'
                ? `Restore ${selectedCountDisplay} product${selectedCountDisplay === 1 ? '' : 's'}?`
                : `Set ${selectedCountDisplay} product${selectedCountDisplay === 1 ? '' : 's'} to ${bulkConfirmModal.statusValue}?`}
            </h3>
            <p className="text-xs text-neutral-500">
              {bulkConfirmModal.action === 'archive'
                ? `Archived products disappear from the storefront but remain reversible under the "Archived" filter.`
                : bulkConfirmModal.action === 'restore'
                ? `Restored products become active on the storefront again.`
                : `This will update the status of ${selectedCountDisplay} product(s) in MySQL.`}
            </p>
            {selectedCountDisplay > 200 && (
              <p className="text-xs text-rose-600 font-semibold">
                Maximum 200 products allowed per bulk request. Please narrow your filter or select fewer products.
              </p>
            )}
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setBulkConfirmModal(null)}
                disabled={bulkActionPending}
                className="px-4 py-2 rounded-xl border border-neutral-200 text-xs font-semibold hover:bg-neutral-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={executeBulkAction}
                disabled={bulkActionPending || selectedCountDisplay > 200}
                className={`px-4 py-2 rounded-xl text-white text-xs font-semibold cursor-pointer disabled:opacity-40 ${
                  bulkConfirmModal.action === 'archive'
                    ? 'bg-amber-600 hover:bg-amber-700'
                    : 'bg-neutral-950 hover:bg-neutral-800'
                }`}
              >
                {bulkActionPending ? 'Processing...' : 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
