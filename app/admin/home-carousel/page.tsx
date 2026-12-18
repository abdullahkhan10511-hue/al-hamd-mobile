'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import {
  Sparkles,
  Save,
  Check,
  Search,
  Plus,
  Trash2,
  GripVertical,
  ArrowUp,
  ArrowDown,
  Loader2,
  ExternalLink,
  AlertCircle,
  RefreshCw,
} from 'lucide-react';
import type { Product } from '@/types';
import { formatPrice } from '@/lib/utils';
import {
  DEFAULT_HOME_CAROUSEL_HEADING,
  DEFAULT_HOME_CAROUSEL_SETTINGS,
  HOME_CAROUSEL_MAX_COUNT,
  HOME_CAROUSEL_MIN_COUNT,
  HomeCarouselSettings,
} from '@/lib/db/siteUiSettings';

interface PickerProduct {
  id: string;
  name: string;
  slug?: string;
  price: number;
  images?: string[];
  status?: string;
  isActive?: boolean;
}

export default function AdminHomeCarouselPage() {
  const [settings, setSettings] = useState<HomeCarouselSettings>(DEFAULT_HOME_CAROUSEL_SETTINGS);
  const [previewProducts, setPreviewProducts] = useState<Product[]>([]);
  const [manualCatalogMap, setManualCatalogMap] = useState<Record<string, PickerProduct>>({});

  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Manual search state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<PickerProduct[]>([]);
  const [isSearching, setIsSearching] = useState(false);

  // Drag-and-drop state
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  const loadSettings = useCallback(async () => {
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const res = await fetch('/api/admin/home-carousel', {
        credentials: 'include',
        cache: 'no-store',
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setErrorMessage(data?.error || 'Could not load Home Carousel settings.');
        return;
      }
      setSettings(data.settings || DEFAULT_HOME_CAROUSEL_SETTINGS);
      const preview: Product[] = Array.isArray(data.previewProducts) ? data.previewProducts : [];
      setPreviewProducts(preview);
      setManualCatalogMap((prev) => {
        const next = { ...prev };
        for (const p of preview) {
          next[p.id] = {
            id: p.id,
            name: p.name,
            slug: p.slug,
            price: Number(p.price) || 0,
            images: p.images,
          };
        }
        return next;
      });
    } catch {
      setErrorMessage('Network error while loading Home Carousel settings.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  // Search products for Manual mode
  useEffect(() => {
    if (settings.mode !== 'manual') return;
    let active = true;
    const timer = window.setTimeout(async () => {
      setIsSearching(true);
      try {
        const params = new URLSearchParams();
        if (searchQuery.trim()) params.set('search', searchQuery.trim());
        params.set('limit', '20');
        params.set('status', 'active');
        const res = await fetch(`/api/admin/products?${params.toString()}`, {
          credentials: 'include',
          cache: 'no-store',
        });
        const data = await res.json().catch(() => null);
        if (!active) return;
        const list: PickerProduct[] = Array.isArray(data?.products)
          ? data.products
          : Array.isArray(data?.data)
            ? data.data
            : [];
        const activeOnly = list.filter(
          (p) =>
            p &&
            p.id &&
            String(p.status ?? 'active').toLowerCase() === 'active' &&
            p.isActive !== false
        );
        setSearchResults(activeOnly);
        setManualCatalogMap((prev) => {
          const next = { ...prev };
          for (const p of activeOnly) next[p.id] = p;
          return next;
        });
      } catch {
        if (active) setSearchResults([]);
      } finally {
        if (active) setIsSearching(false);
      }
    }, 220);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [searchQuery, settings.mode]);

  const handleAddManualProduct = (product: PickerProduct) => {
    if (settings.productIds.includes(product.id)) return;
    if (settings.productIds.length >= HOME_CAROUSEL_MAX_COUNT) {
      setErrorMessage(`You can select at most ${HOME_CAROUSEL_MAX_COUNT} products.`);
      return;
    }
    setErrorMessage(null);
    setManualCatalogMap((prev) => ({ ...prev, [product.id]: product }));
    setSettings((prev) => ({
      ...prev,
      productIds: [...prev.productIds, product.id],
    }));
  };

  const handleRemoveManualProduct = (id: string) => {
    setSettings((prev) => ({
      ...prev,
      productIds: prev.productIds.filter((pid) => pid !== id),
    }));
  };

  const handleMoveManual = (fromIndex: number, toIndex: number) => {
    if (toIndex < 0 || toIndex >= settings.productIds.length || fromIndex === toIndex) return;
    setSettings((prev) => {
      const next = [...prev.productIds];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return { ...prev, productIds: next };
    });
  };

  const handleSave = async () => {
    setIsSaving(true);
    setErrorMessage(null);
    setSaveMessage(null);

    try {
      const res = await fetch('/api/admin/home-carousel', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: settings.mode,
          count: settings.count,
          heading: settings.heading.trim() || DEFAULT_HOME_CAROUSEL_HEADING,
          productIds: settings.productIds,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setErrorMessage(data?.error || 'Failed to save Home Carousel settings.');
        setIsSaving(false);
        return;
      }
      setSettings(data.settings || settings);
      setPreviewProducts(Array.isArray(data.previewProducts) ? data.previewProducts : []);
      setSaveMessage('Saved! Storefront carousel cache has been cleared.');
      window.setTimeout(() => setSaveMessage(null), 4000);
    } catch {
      setErrorMessage('Network error while saving settings.');
    } finally {
      setIsSaving(false);
    }
  };

  if (isLoading) {
    return (
      <div className="py-20 text-center space-y-3">
        <Loader2 className="w-7 h-7 animate-spin text-neutral-400 mx-auto" />
        <p className="text-xs text-neutral-500">Loading Home Carousel settings...</p>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <span className="text-xs font-bold uppercase tracking-wider text-neutral-400">
            Homepage Hero
          </span>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-neutral-950 tracking-tight mt-0.5 flex items-center gap-2">
            <Sparkles className="w-6 h-6 text-amber-500" />
            <span>Home Carousel</span>
          </h1>
          <p className="text-xs text-neutral-500 mt-1">
            Configure the 3D &ldquo;Weekly Best Sellers&rdquo; product ring shown at the top of the home page.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <Link
            href="/"
            target="_blank"
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full border border-neutral-300 hover:bg-neutral-100 text-neutral-800 text-xs font-semibold transition-colors"
          >
            <span>View Storefront</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </Link>
          <button
            type="button"
            onClick={handleSave}
            disabled={isSaving}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-neutral-950 hover:bg-neutral-800 disabled:bg-neutral-400 text-white text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer shadow-xs"
          >
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            <span>{isSaving ? 'Saving...' : 'Save Carousel'}</span>
          </button>
        </div>
      </div>

      {errorMessage && (
        <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center gap-2.5">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {saveMessage && (
        <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-center gap-2.5">
          <Check className="w-4 h-4 shrink-0" />
          <span>{saveMessage}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Settings Form (Left) */}
        <div className="lg:col-span-7 space-y-6">
          {/* Core Controls */}
          <div className="bg-white rounded-3xl border border-neutral-200/80 p-6 space-y-5 shadow-2xs">
            {/* Mode Toggle */}
            <div>
              <label className="block text-xs font-bold text-neutral-700 mb-2">
                Selection Mode
              </label>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setSettings((prev) => ({ ...prev, mode: 'automatic' }))}
                  className={`p-4 rounded-2xl border text-left transition-all cursor-pointer ${
                    settings.mode === 'automatic'
                      ? 'bg-neutral-950 text-white border-neutral-950 shadow-sm'
                      : 'bg-neutral-50 text-neutral-800 border-neutral-200 hover:border-neutral-300'
                  }`}
                >
                  <p className="text-sm font-bold">Automatic</p>
                  <p
                    className={`text-[11px] mt-1 leading-relaxed ${
                      settings.mode === 'automatic' ? 'text-neutral-300' : 'text-neutral-500'
                    }`}
                  >
                    Best sellers of the last 7 days (Pakistan time), filling from 30 days, then newest active products.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setSettings((prev) => ({ ...prev, mode: 'manual' }))}
                  className={`p-4 rounded-2xl border text-left transition-all cursor-pointer ${
                    settings.mode === 'manual'
                      ? 'bg-neutral-950 text-white border-neutral-950 shadow-sm'
                      : 'bg-neutral-50 text-neutral-800 border-neutral-200 hover:border-neutral-300'
                  }`}
                >
                  <p className="text-sm font-bold">Manual</p>
                  <p
                    className={`text-[11px] mt-1 leading-relaxed ${
                      settings.mode === 'manual' ? 'text-neutral-300' : 'text-neutral-500'
                    }`}
                  >
                    Search and pick products yourself, then drag to set the exact ring order.
                  </p>
                </button>
              </div>
            </div>

            {/* Heading & Product Count */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
              <div className="sm:col-span-2">
                <label
                  htmlFor="carousel-heading"
                  className="block text-xs font-bold text-neutral-700 mb-1.5"
                >
                  Heading Text <span className="font-normal text-neutral-400">(Optional)</span>
                </label>
                <input
                  id="carousel-heading"
                  type="text"
                  maxLength={80}
                  value={settings.heading}
                  onChange={(e) => setSettings((prev) => ({ ...prev, heading: e.target.value }))}
                  placeholder={DEFAULT_HOME_CAROUSEL_HEADING}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-neutral-200 bg-neutral-50 focus:bg-white text-xs text-neutral-950 focus:outline-none focus:border-neutral-950"
                />
              </div>

              <div>
                <label
                  htmlFor="carousel-count"
                  className="block text-xs font-bold text-neutral-700 mb-1.5"
                >
                  Number of Products ({HOME_CAROUSEL_MIN_COUNT}–{HOME_CAROUSEL_MAX_COUNT})
                </label>
                <select
                  id="carousel-count"
                  value={settings.count}
                  onChange={(e) =>
                    setSettings((prev) => ({ ...prev, count: Number(e.target.value) || 8 }))
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl border border-neutral-200 bg-neutral-50 focus:bg-white text-xs font-semibold text-neutral-950 focus:outline-none focus:border-neutral-950 cursor-pointer"
                >
                  {Array.from(
                    { length: HOME_CAROUSEL_MAX_COUNT - HOME_CAROUSEL_MIN_COUNT + 1 },
                    (_, i) => HOME_CAROUSEL_MIN_COUNT + i
                  ).map((n) => (
                    <option key={n} value={n}>
                      {n} products
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Manual Picker & Drag-to-Order */}
          {settings.mode === 'manual' && (
            <div className="bg-white rounded-3xl border border-neutral-200/80 p-6 space-y-5 shadow-2xs">
              <div>
                <h2 className="text-sm font-bold text-neutral-950">Pick &amp; Order Products</h2>
                <p className="text-xs text-neutral-500 mt-0.5">
                  Search active products to add them. Drag rows (or use arrows) to set their order. Inactive or deleted products are skipped automatically.
                </p>
              </div>

              {/* Search box */}
              <div className="relative">
                <Search className="w-4 h-4 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search active products by name..."
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-neutral-200 bg-neutral-50 focus:bg-white text-xs text-neutral-950 focus:outline-none focus:border-neutral-950"
                />
              </div>

              {/* Search results */}
              <div className="max-h-56 overflow-y-auto divide-y divide-neutral-100 rounded-2xl border border-neutral-200/80">
                {isSearching ? (
                  <div className="py-6 text-center text-xs text-neutral-400">Searching...</div>
                ) : searchResults.length === 0 ? (
                  <div className="py-6 text-center text-xs text-neutral-400">
                    No matching active products found.
                  </div>
                ) : (
                  searchResults.map((prod) => {
                    const alreadyAdded = settings.productIds.includes(prod.id);
                    const thumb = Array.isArray(prod.images) ? prod.images[0] : '';
                    return (
                      <div
                        key={prod.id}
                        className="flex items-center justify-between gap-3 p-2.5 hover:bg-neutral-50 text-xs"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-9 h-9 rounded-lg bg-neutral-100 border border-neutral-200 overflow-hidden shrink-0 flex items-center justify-center">
                            {thumb ? (
                              <img
                                src={thumb}
                                alt={prod.name}
                                className="w-full h-full object-contain"
                              />
                            ) : (
                              <span className="text-[10px] text-neutral-400">—</span>
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="font-semibold text-neutral-900 truncate">{prod.name}</p>
                            <p className="text-[11px] text-neutral-500">
                              {formatPrice(Number(prod.price) || 0)}
                            </p>
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={alreadyAdded || settings.productIds.length >= HOME_CAROUSEL_MAX_COUNT}
                          onClick={() => handleAddManualProduct(prod)}
                          className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-[11px] font-semibold transition-colors shrink-0 ${
                            alreadyAdded
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-neutral-950 hover:bg-neutral-800 text-white cursor-pointer disabled:opacity-40'
                          }`}
                        >
                          {alreadyAdded ? (
                            <>
                              <Check className="w-3 h-3" />
                              <span>Added</span>
                            </>
                          ) : (
                            <>
                              <Plus className="w-3 h-3" />
                              <span>Add</span>
                            </>
                          )}
                        </button>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Selected orderable list */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold text-neutral-700">
                    Selected Order ({settings.productIds.length} / {settings.count} shown)
                  </h3>
                  {settings.productIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSettings((prev) => ({ ...prev, productIds: [] }))}
                      className="text-[11px] font-semibold text-rose-600 hover:underline cursor-pointer"
                    >
                      Clear all
                    </button>
                  )}
                </div>

                {settings.productIds.length === 0 ? (
                  <p className="text-xs text-neutral-400 p-4 rounded-2xl border border-dashed border-neutral-200 text-center">
                    No products selected yet. Search above and click Add.
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {settings.productIds.map((id, idx) => {
                      const info = manualCatalogMap[id];
                      const thumb = Array.isArray(info?.images) ? info.images[0] : '';
                      return (
                        <li
                          key={id}
                          draggable
                          onDragStart={() => setDragIndex(idx)}
                          onDragOver={(e) => e.preventDefault()}
                          onDrop={() => {
                            if (dragIndex !== null && dragIndex !== idx) {
                              handleMoveManual(dragIndex, idx);
                            }
                            setDragIndex(null);
                          }}
                          onDragEnd={() => setDragIndex(null)}
                          className={`flex items-center justify-between gap-3 p-2.5 rounded-xl border bg-neutral-50/70 text-xs transition-colors ${
                            dragIndex === idx ? 'border-neutral-950 bg-neutral-100' : 'border-neutral-200'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <GripVertical className="w-4 h-4 text-neutral-400 cursor-grab shrink-0" />
                            <span className="w-5 text-center font-mono text-[11px] font-bold text-neutral-500">
                              {idx + 1}
                            </span>
                            <div className="w-8 h-8 rounded-lg bg-white border border-neutral-200 overflow-hidden shrink-0 flex items-center justify-center">
                              {thumb ? (
                                <img
                                  src={thumb}
                                  alt={info?.name || id}
                                  className="w-full h-full object-contain"
                                />
                              ) : (
                                <span className="text-[10px] text-neutral-400">—</span>
                              )}
                            </div>
                            <div className="min-w-0">
                              <p className="font-semibold text-neutral-900 truncate">
                                {info?.name || id}
                              </p>
                              {info && (
                                <p className="text-[11px] text-neutral-500">
                                  {formatPrice(Number(info.price) || 0)}
                                </p>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleMoveManual(idx, idx - 1)}
                              disabled={idx === 0}
                              aria-label="Move up"
                              className="p-1.5 rounded-lg hover:bg-neutral-200 text-neutral-600 disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleMoveManual(idx, idx + 1)}
                              disabled={idx === settings.productIds.length - 1}
                              aria-label="Move down"
                              className="p-1.5 rounded-lg hover:bg-neutral-200 text-neutral-600 disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRemoveManualProduct(id)}
                              aria-label="Remove product"
                              className="p-1.5 rounded-lg hover:bg-rose-100 text-rose-600 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Live Preview List (Right) */}
        <div className="lg:col-span-5 bg-white rounded-3xl border border-neutral-200/80 p-6 space-y-4 shadow-2xs">
          <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
            <div>
              <h2 className="text-sm font-bold text-neutral-950">
                Current Storefront Preview
              </h2>
              <p className="text-[11px] text-neutral-500 mt-0.5">
                Heading: <strong>{settings.heading.trim() || DEFAULT_HOME_CAROUSEL_HEADING}</strong> ·{' '}
                {previewProducts.length} active products
              </p>
            </div>
            <button
              type="button"
              onClick={loadSettings}
              className="p-2 rounded-xl border border-neutral-200 hover:bg-neutral-50 text-neutral-600 cursor-pointer"
              title="Refresh preview"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>

          {previewProducts.length === 0 ? (
            <p className="text-xs text-neutral-400 py-8 text-center">
              No active products in the carousel preview yet. Save settings to refresh.
            </p>
          ) : (
            <ol className="divide-y divide-neutral-100">
              {previewProducts.map((p, idx) => {
                const thumb = Array.isArray(p.images) ? p.images[0] : '';
                return (
                  <li key={p.id} className="py-2.5 flex items-center gap-3 text-xs">
                    <span className="w-5 text-center font-mono font-bold text-[11px] text-neutral-400">
                      {idx + 1}
                    </span>
                    <div className="w-10 h-10 rounded-xl bg-neutral-100 border border-neutral-200 overflow-hidden shrink-0 flex items-center justify-center">
                      {thumb ? (
                        <img
                          src={thumb}
                          alt={p.name}
                          className="w-full h-full object-contain"
                        />
                      ) : (
                        <span className="text-[10px] text-neutral-400">—</span>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-neutral-900 truncate">{p.name}</p>
                      <p className="text-[11px] text-neutral-500">
                        {Number(p.price) > 0 ? formatPrice(Number(p.price)) : 'Price on Request'}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      </div>
    </div>
  );
}

