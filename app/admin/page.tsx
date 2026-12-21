'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import {
  DollarSign,
  ShoppingBag,
  Package,
  AlertTriangle,
  XCircle,
  Users,
  TrendingUp,
  ArrowUpRight,
  Clock,
  CheckCircle2,
  ChevronRight,
  Plus,
  RefreshCw,
  MessageSquare,
  ClipboardCheck,
} from 'lucide-react';
import { formatPrice, getAdminGreeting } from '@/lib/utils';
import { useAdminAuth } from '@/context/AdminAuthContext';
import type { DashboardSummary } from '@/lib/db/repositories/dashboard';
import type { PricingCheckSummary } from '@/lib/billing/pricingCheck';

function formatHHMM(isoString?: string | null): string {
  if (!isoString) return '--:--';
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return '--:--';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
}

export default function AdminDashboardPage() {
  const { admin, isSuperAdmin, hasPermission } = useAdminAuth();
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [tabCounts, setTabCounts] = useState<Record<string, number> | null>(null);
  const [pricingSummary, setPricingSummary] = useState<PricingCheckSummary | null>(null);

  // Same counts as the Orders tabs (Payment pending | Packing | Shipped | Delivered | Cancelled)
  useEffect(() => {
    let active = true;
    fetch('/api/admin/orders/summary', { credentials: 'include', cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data?.success) setTabCounts(data.counts || null);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const canViewDashboard = Boolean(admin?.isOwner || hasPermission('dashboard.view'));
  const canAddProducts = hasPermission('products.add');
  const canViewInventory = hasPermission('inventory.view');
  const canViewOrders = hasPermission('orders.view');
  const canViewPricingCheck = hasPermission('pricing.check');

  useEffect(() => {
    if (!canViewPricingCheck) {
      setPricingSummary(null);
      return;
    }
    let active = true;
    fetch('/api/admin/pricing-check?summaryOnly=1', { credentials: 'include', cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data?.success && data.summary) {
          setPricingSummary(data.summary as PricingCheckSummary);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [canViewPricingCheck]);

  const loadDashboard = useCallback(async (forceFresh = false) => {
    if (forceFresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setFetchError(null);
    try {
      const url = forceFresh ? `/api/admin/dashboard?refresh=1&t=${Date.now()}` : '/api/admin/dashboard';
      const res = await fetch(url, {
        credentials: 'include',
        cache: 'no-store',
      });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.success && json.summary) {
        setSummary(json.summary as DashboardSummary);
      } else {
        setFetchError(json?.error || 'Could not load dashboard metrics.');
      }
    } catch {
      setFetchError('Network error while loading dashboard metrics.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (!canViewDashboard) return;
    loadDashboard(false);
  }, [canViewDashboard, loadDashboard]);

  if (!canViewDashboard) return null;

  const productsBlock = summary?.products;
  const salesBlock = summary?.sales;
  const ordersBlock = summary?.orders;
  const customersBlock = summary?.customers;
  const inventoryBlock = summary?.inventory;
  const inquiriesBlock = summary?.inquiries;
  const salesOverviewBlock = summary?.salesOverview;
  const topSellingBlock = summary?.topSelling;
  const recentOrdersBlock = summary?.recentOrders;

  const lastUpdatedLabel = summary?.generatedAt
    ? `Last updated ${formatHHMM(summary.generatedAt)}`
    : loading
    ? 'Loading...'
    : 'Not loaded';

  // =========================================================================
  // MANAGER / STAFF OPERATIONAL DASHBOARD
  // =========================================================================
  if (!isSuperAdmin) {
    const recentOrders = recentOrdersBlock?.ok && recentOrdersBlock.data ? recentOrdersBlock.data.items : [];

    return (
      <div className="space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-gradient-to-r from-amber-500/10 via-neutral-50 to-transparent p-6 rounded-3xl border border-amber-200/60">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-amber-500 text-white shadow-xs">
                ADMIN PANEL
              </span>
              <span className="text-xs font-semibold text-neutral-700">
                {getAdminGreeting(admin?.name)}
              </span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-neutral-950 tracking-tight">
              Operational Workspace
            </h1>
            <p className="text-xs sm:text-sm text-neutral-600 mt-1">
              {lastUpdatedLabel} · {admin?.permissions?.length || 0} active permissions
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => loadDashboard(true)}
              disabled={refreshing}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-white border border-neutral-200 text-neutral-800 font-semibold text-xs hover:bg-neutral-50 transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            {canAddProducts && (
              <Link
                href="/admin/products/new"
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-neutral-950 text-white font-semibold text-xs tracking-wider uppercase hover:bg-neutral-800 transition-colors shadow-sm"
              >
                <Plus className="w-4 h-4" />
                <span>Add Product</span>
              </Link>
            )}
            {canViewInventory && (
              <Link
                href="/admin/inventory"
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-white border border-neutral-200 text-neutral-800 font-semibold text-xs hover:bg-neutral-50 transition-colors"
              >
                <span>Warehouse Inventory</span>
              </Link>
            )}
          </div>
        </div>

        {canViewOrders && (
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <Link
              href="/admin/orders?tab=payment-pending"
              className="p-4 rounded-2xl bg-amber-50/60 border border-amber-200/80 text-center hover:bg-amber-50 transition-colors"
              data-testid="dashboard-tile-payment-pending"
            >
              <span className="text-[11px] uppercase font-bold text-amber-700 block">Payment pending</span>
              <p className="text-2xl font-mono font-extrabold text-amber-900 mt-1">
                {tabCounts ? tabCounts['payment-pending'] ?? 0 : '—'}
              </p>
            </Link>
            <Link
              href="/admin/orders?tab=packing"
              className="p-4 rounded-2xl bg-sky-50/60 border border-sky-200/80 text-center hover:bg-sky-50 transition-colors"
              data-testid="dashboard-tile-packing"
            >
              <span className="text-[11px] uppercase font-bold text-sky-700 block">Packing</span>
              <p className="text-2xl font-mono font-extrabold text-sky-900 mt-1">
                {tabCounts ? tabCounts['packing'] ?? 0 : '—'}
              </p>
            </Link>
            <Link
              href="/admin/orders?tab=shipped"
              className="p-4 rounded-2xl bg-indigo-50/60 border border-indigo-200/80 text-center hover:bg-indigo-50 transition-colors"
              data-testid="dashboard-tile-shipped"
            >
              <span className="text-[11px] uppercase font-bold text-indigo-700 block">Shipped</span>
              <p className="text-2xl font-mono font-extrabold text-indigo-900 mt-1">
                {tabCounts ? tabCounts['shipped'] ?? 0 : '—'}
              </p>
            </Link>
            <Link
              href="/admin/orders?tab=delivered"
              className="p-4 rounded-2xl bg-emerald-50/60 border border-emerald-200/80 text-center hover:bg-emerald-50 transition-colors"
              data-testid="dashboard-tile-delivered"
            >
              <span className="text-[11px] uppercase font-bold text-emerald-700 block">Delivered</span>
              <p className="text-2xl font-mono font-extrabold text-emerald-900 mt-1">
                {tabCounts ? tabCounts['delivered'] ?? 0 : '—'}
              </p>
            </Link>
            <Link
              href="/admin/orders?tab=cancelled"
              className="p-4 rounded-2xl bg-rose-50/60 border border-rose-200/80 text-center hover:bg-rose-50 transition-colors"
              data-testid="dashboard-tile-cancelled"
            >
              <span className="text-[11px] uppercase font-bold text-rose-700 block">Cancelled</span>
              <p className="text-2xl font-mono font-extrabold text-rose-900 mt-1">
                {tabCounts ? tabCounts['cancelled'] ?? 0 : '—'}
              </p>
            </Link>
          </div>
        )}

        {canViewPricingCheck && (
          <Link
            href="/admin/pricing-check"
            className="p-4 rounded-2xl bg-white hover:bg-neutral-50 border border-neutral-200/80 flex items-center justify-between gap-4 transition-colors shadow-xs"
            data-testid="dashboard-card-pricing-check"
          >
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200/80 flex items-center justify-center text-amber-700 shrink-0">
                <ClipboardCheck className="w-5 h-5" />
              </div>
              <div>
                <span className="text-xs font-bold text-neutral-900 block">Pricing Check</span>
                <span className="text-[11px] text-neutral-500 block">
                  {pricingSummary
                    ? `${pricingSummary.withNeither} missing both · ${pricingSummary.withWholesale}/${pricingSummary.totalActive} wholesale · ${pricingSummary.withSuperWholesale}/${pricingSummary.totalActive} super-wholesale`
                    : 'Inspect wholesale & super-wholesale pricing coverage'}
                </span>
              </div>
            </div>
            <ArrowUpRight className="w-4 h-4 text-neutral-400 shrink-0" />
          </Link>
        )}

        {canViewOrders && (
          <div className="bg-white rounded-3xl border border-neutral-200/80 shadow-xs overflow-hidden">
            <div className="p-6 border-b border-neutral-100 flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-neutral-950 uppercase tracking-tight">
                  Recent Orders To Process
                </h2>
                <p className="text-xs text-neutral-400">Fulfillment dispatch queue and status updates</p>
              </div>
              <Link
                href="/admin/orders"
                className="text-xs font-semibold text-neutral-900 hover:underline flex items-center gap-1"
              >
                <span>Manage All Orders</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </Link>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-neutral-50/80 text-neutral-500 uppercase tracking-wider font-semibold border-b border-neutral-100">
                  <tr>
                    <th className="p-4 pl-6">Order ID</th>
                    <th className="p-4">Customer</th>
                    <th className="p-4">Destination</th>
                    <th className="p-4">Date</th>
                    <th className="p-4">Items</th>
                    <th className="p-4">Status</th>
                    <th className="p-4 pr-6 text-right">Process</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100 font-medium">
                  {recentOrders.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="p-8 text-center text-neutral-400 text-xs">
                        {recentOrdersBlock && !recentOrdersBlock.ok ? 'Could not load recent orders.' : 'No orders placed yet.'}
                      </td>
                    </tr>
                  ) : (
                    recentOrders.map((o) => (
                      <tr key={o.id} className="hover:bg-neutral-50/60 transition-colors">
                        <td className="p-4 pl-6 font-mono font-bold text-neutral-950">{o.id}</td>
                        <td className="p-4">
                          <span className="font-semibold text-neutral-900 block">{o.customerName}</span>
                          <span className="text-[10px] text-neutral-400">{o.customerPhone}</span>
                        </td>
                        <td className="p-4 text-neutral-600">{o.city}</td>
                        <td className="p-4 text-neutral-500">{new Date(o.createdAt).toLocaleDateString()}</td>
                        <td className="p-4 text-neutral-700 font-semibold">{o.itemCount} items</td>
                        <td className="p-4">
                          <span className="inline-flex px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase bg-amber-100 text-amber-800">
                            {o.status}
                          </span>
                        </td>
                        <td className="p-4 pr-6 text-right">
                          <Link
                            href={`/admin/orders/${o.id}`}
                            className="px-3 py-1.5 rounded-lg bg-neutral-900 text-white hover:bg-neutral-800 transition-colors text-xs font-semibold inline-flex items-center gap-1"
                          >
                            <span>Process</span>
                            <ChevronRight className="w-3 h-3" />
                          </Link>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // ADMIN / SUPER_ADMIN EXECUTIVE DASHBOARD
  // =========================================================================
  const weeks = salesOverviewBlock?.ok && salesOverviewBlock.data ? salesOverviewBlock.data.weeks : [];
  const maxWeekRevenue = Math.max(1, ...weeks.map((w) => w.revenue));
  const topSelling = topSellingBlock?.ok && topSellingBlock.data ? topSellingBlock.data.items : [];
  const recentOrders = recentOrdersBlock?.ok && recentOrdersBlock.data ? recentOrdersBlock.data.items : [];

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-emerald-600 text-white shadow-xs">
              ADMIN PANEL
            </span>
            <span className="text-xs font-semibold text-neutral-700">{getAdminGreeting(admin?.name)}</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-neutral-950 tracking-tight">
            Store Performance
          </h1>
          <p className="text-xs sm:text-sm text-neutral-500 mt-1">
            Live MariaDB analytics · <span className="font-mono font-medium text-neutral-700">{lastUpdatedLabel}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => loadDashboard(true)}
            disabled={refreshing}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-white border border-neutral-200 text-neutral-800 font-semibold text-xs hover:bg-neutral-50 transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <Link
            href="/admin/products/new"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-neutral-950 text-white font-semibold text-xs tracking-wider uppercase hover:bg-neutral-800 transition-colors shadow-sm"
          >
            <Plus className="w-4 h-4" />
            <span>New Product</span>
          </Link>
          <Link
            href="/admin/homepage"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-white border border-neutral-200 text-neutral-800 font-semibold text-xs hover:bg-neutral-50 transition-colors"
          >
            <span>Edit Homepage</span>
          </Link>
        </div>
      </div>

      {fetchError && (
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
          {fetchError}
        </div>
      )}

      {/* Primary Metric Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-3 xl:grid-cols-5 gap-4">
        {/* Total Sales */}
        <Link
          href="/admin/orders"
          className="bg-white p-5 rounded-2xl border border-neutral-200/80 shadow-xs hover:border-neutral-300 transition-colors block"
          title={!salesBlock?.ok ? 'Could not load' : undefined}
        >
          <div className="flex items-center justify-between text-neutral-500 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider">Total Sales</span>
            <DollarSign className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-2xl font-extrabold text-neutral-950 font-mono">
            {salesBlock?.ok && salesBlock.data ? formatPrice(salesBlock.data.lifetimeTotal) : '—'}
          </p>
          <span className="text-[11px] text-emerald-600 font-medium mt-1 block">
            {salesBlock?.ok && salesBlock.data
              ? `Online ${formatPrice(salesBlock.data.onlineTotal)} · POS ${formatPrice(salesBlock.data.posTotal)}`
              : 'Could not load'}
          </span>
        </Link>

        {/* Today's Sales (Asia/Karachi) */}
        <Link
          href="/admin/orders"
          className="bg-white p-5 rounded-2xl border border-neutral-200/80 shadow-xs hover:border-neutral-300 transition-colors block"
          title={!salesBlock?.ok ? 'Could not load' : undefined}
        >
          <div className="flex items-center justify-between text-neutral-500 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider">Today&apos;s Sales</span>
            <TrendingUp className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-2xl font-extrabold text-neutral-950 font-mono">
            {salesBlock?.ok && salesBlock.data ? formatPrice(salesBlock.data.todayTotal) : '—'}
          </p>
          <span className="text-[11px] text-neutral-500 font-medium mt-1 block">
            {salesBlock?.ok && salesBlock.data
              ? `${salesBlock.data.todayOrderCount} orders today (PKT)`
              : 'Could not load'}
          </span>
        </Link>

        {/* Total Orders */}
        <Link
          href="/admin/orders"
          className="bg-white p-5 rounded-2xl border border-neutral-200/80 shadow-xs hover:border-neutral-300 transition-colors block"
          title={!ordersBlock?.ok ? 'Could not load' : undefined}
        >
          <div className="flex items-center justify-between text-neutral-500 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider">Total Orders</span>
            <ShoppingBag className="w-4 h-4 text-neutral-800" />
          </div>
          <p className="text-2xl font-extrabold text-neutral-950 font-mono">
            {ordersBlock?.ok && ordersBlock.data ? ordersBlock.data.total : '—'}
          </p>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-neutral-500 mt-1">
            {ordersBlock?.ok && ordersBlock.data ? (
              <>
                <span className="text-amber-600 font-semibold">{ordersBlock.data.pending} pending</span>
                <span>•</span>
                <span className="text-sky-600 font-semibold">{ordersBlock.data.processing} processing</span>
                <span>•</span>
                <span className="text-emerald-600 font-semibold">{ordersBlock.data.delivered} delivered</span>
                <span>•</span>
                <span className="text-rose-600 font-semibold">{ordersBlock.data.cancelled} cancelled</span>
              </>
            ) : (
              <span>Could not load</span>
            )}
          </div>
        </Link>

        {/* Low Stock Alert */}
        <Link
          href="/admin/inventory?filter=low-stock"
          className="bg-white p-5 rounded-2xl border border-neutral-200/80 shadow-xs hover:border-neutral-300 transition-colors block"
          title={!inventoryBlock?.ok ? 'Could not load' : undefined}
        >
          <div className="flex items-center justify-between text-neutral-500 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider">Low Stock Alert</span>
            <AlertTriangle className="w-4 h-4 text-amber-500" />
          </div>
          <p className="text-2xl font-extrabold text-amber-600 font-mono">
            {inventoryBlock?.ok && inventoryBlock.data ? inventoryBlock.data.warehouseLowStock : '—'}
          </p>
          <span className="text-[11px] text-neutral-500 mt-1 block">
            {inventoryBlock?.ok && inventoryBlock.data
              ? inventoryBlock.data.hasShopStock && inventoryBlock.data.shopLowStock !== null
                ? `Warehouse · Shop (POS): ${inventoryBlock.data.shopLowStock}`
                : 'Warehouse active SKUs'
              : 'Could not load'}
          </span>
        </Link>

        {/* Out of Stock */}
        <Link
          href="/admin/inventory?filter=out-of-stock"
          className="bg-white p-5 rounded-2xl border border-neutral-200/80 shadow-xs hover:border-neutral-300 transition-colors block"
          title={!inventoryBlock?.ok ? 'Could not load' : undefined}
        >
          <div className="flex items-center justify-between text-neutral-500 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider">Out of Stock</span>
            <XCircle className="w-4 h-4 text-rose-500" />
          </div>
          <p className="text-2xl font-extrabold text-rose-600 font-mono">
            {inventoryBlock?.ok && inventoryBlock.data ? inventoryBlock.data.warehouseOutOfStock : '—'}
          </p>
          <span className="text-[11px] text-neutral-500 mt-1 block">
            {inventoryBlock?.ok && inventoryBlock.data
              ? inventoryBlock.data.hasShopStock && inventoryBlock.data.shopOutOfStock !== null
                ? `Warehouse · Shop (POS): ${inventoryBlock.data.shopOutOfStock}`
                : 'Warehouse stock = 0'
              : 'Could not load'}
          </span>
        </Link>
      </div>

      {/* Secondary Metrics Bar */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
        <Link
          href="/admin/products"
          className="p-4 rounded-2xl bg-white hover:bg-neutral-50 border border-neutral-200/80 flex items-center gap-3.5 transition-colors"
          title={!productsBlock?.ok ? 'Could not load' : undefined}
        >
          <div className="w-10 h-10 rounded-xl bg-neutral-100 flex items-center justify-center text-neutral-800 shrink-0">
            <Package className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <span className="text-xs text-neutral-500 font-medium block">Catalog Products</span>
            <p className="text-lg font-bold text-neutral-950 font-mono">
              {productsBlock?.ok && productsBlock.data ? productsBlock.data.activeCount : '—'}
            </p>
            <span className="text-[10px] text-neutral-400 block">
              {productsBlock?.ok && productsBlock.data
                ? `${productsBlock.data.totalCount} total incl. inactive`
                : 'Could not load'}
            </span>
          </div>
        </Link>

        {canViewPricingCheck && (
          <Link
            href="/admin/pricing-check"
            className="p-4 rounded-2xl bg-white hover:bg-neutral-50 border border-neutral-200/80 flex items-center gap-3.5 transition-colors"
            data-testid="dashboard-card-pricing-check"
          >
            <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200/80 flex items-center justify-center text-amber-700 shrink-0">
              <ClipboardCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <span className="text-xs text-neutral-500 font-medium block">Pricing Check</span>
              <p className="text-lg font-bold text-neutral-950 font-mono">
                {pricingSummary ? `${pricingSummary.withNeither} missing` : '—'}
              </p>
              <span className="text-[10px] text-neutral-500 block truncate">
                {pricingSummary
                  ? `W: ${pricingSummary.withWholesale} · SW: ${pricingSummary.withSuperWholesale}${pricingSummary.withWarnings > 0 ? ` · ${pricingSummary.withWarnings} warn` : ''}`
                  : 'Audit tier prices'}
              </span>
            </div>
          </Link>
        )}

        <Link
          href="/admin/customers"
          className="p-4 rounded-2xl bg-white hover:bg-neutral-50 border border-neutral-200/80 flex items-center gap-3.5 transition-colors"
          title={!customersBlock?.ok ? 'Could not load' : undefined}
        >
          <div className="w-10 h-10 rounded-xl bg-neutral-100 flex items-center justify-center text-neutral-800 shrink-0">
            <Users className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <span className="text-xs text-neutral-500 font-medium block">Total Customers</span>
            <p className="text-lg font-bold text-neutral-950 font-mono">
              {customersBlock?.ok && customersBlock.data ? customersBlock.data.registeredCount : '—'}
            </p>
            <span className="text-[10px] text-neutral-400 block">
              {customersBlock?.ok && customersBlock.data
                ? `+ ${customersBlock.data.guestPhoneCount} unique guest phones`
                : 'Could not load'}
            </span>
          </div>
        </Link>

        <Link
          href="/admin/orders?tab=payment-pending"
          className="p-4 rounded-2xl bg-white hover:bg-neutral-50 border border-neutral-200/80 flex items-center gap-3.5 transition-colors"
          title={!ordersBlock?.ok ? 'Could not load' : undefined}
        >
          <div className="w-10 h-10 rounded-xl bg-neutral-100 flex items-center justify-center text-neutral-800 shrink-0">
            <Clock className="w-5 h-5" />
          </div>
          <div>
            <span className="text-xs text-neutral-500 font-medium block">Pending Orders</span>
            <p className="text-lg font-bold text-amber-600 font-mono">
              {ordersBlock?.ok && ordersBlock.data ? ordersBlock.data.pending : '—'}
            </p>
          </div>
        </Link>

        <Link
          href="/admin/orders?tab=delivered"
          className="p-4 rounded-2xl bg-white hover:bg-neutral-50 border border-neutral-200/80 flex items-center gap-3.5 transition-colors"
          title={!ordersBlock?.ok ? 'Could not load' : undefined}
        >
          <div className="w-10 h-10 rounded-xl bg-neutral-100 flex items-center justify-center text-neutral-800 shrink-0">
            <CheckCircle2 className="w-5 h-5" />
          </div>
          <div>
            <span className="text-xs text-neutral-500 font-medium block">Delivered Orders</span>
            <p className="text-lg font-bold text-emerald-600 font-mono">
              {ordersBlock?.ok && ordersBlock.data ? ordersBlock.data.delivered : '—'}
            </p>
          </div>
        </Link>

        {/* Customer Inquiries Card */}
        <Link
          href="/admin/inquiries"
          className="p-4 rounded-2xl bg-white hover:bg-neutral-50 border border-neutral-200/80 flex items-center justify-between gap-3 transition-colors group cursor-pointer"
          title={!inquiriesBlock?.ok ? inquiriesBlock?.error || 'Could not load' : undefined}
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-amber-50 group-hover:bg-amber-100 flex items-center justify-center text-amber-700 shrink-0 transition-colors">
              <MessageSquare className="w-5 h-5" />
            </div>
            <div className="truncate">
              <span className="text-xs text-neutral-500 font-medium block truncate">Inquiries</span>
              <p className="text-lg font-bold text-neutral-950 font-mono">
                {inquiriesBlock?.ok && inquiriesBlock.data && inquiriesBlock.data.total !== null
                  ? inquiriesBlock.data.total
                  : '—'}
              </p>
              {inquiriesBlock?.data?.tableMissing && (
                <span className="text-[10px] text-amber-700 block truncate">
                  Run inquiries migration{inquiriesBlock.data.fallbackCount > 0 ? ` (${inquiriesBlock.data.fallbackCount} in file)` : ''}
                </span>
              )}
            </div>
          </div>
          {inquiriesBlock?.ok && inquiriesBlock.data && (
            <div className="flex flex-col items-end gap-1 text-[10px] font-bold shrink-0">
              <span className="px-1.5 py-0.5 rounded-md bg-amber-100 text-amber-800">
                {inquiriesBlock.data.newCount ?? 0} New
              </span>
            </div>
          )}
        </Link>
      </div>

      {/* Visual Charts & Overview */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Sales Overview (Last 8 Weeks) */}
        <div className="lg:col-span-7 bg-white p-6 rounded-3xl border border-neutral-200/80 shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
            <div>
              <h2 className="text-base font-bold text-neutral-950 uppercase tracking-tight">
                Sales Overview
              </h2>
              <p className="text-xs text-neutral-400">Weekly revenue over the last 8 weeks (non-cancelled)</p>
            </div>
            <span className="text-xs font-mono font-bold text-neutral-600 bg-neutral-100 px-2.5 py-1 rounded-full">
              {weeks.some((w) => w.revenue > 0)
                ? formatPrice(weeks.reduce((sum, w) => sum + w.revenue, 0))
                : 'No sales yet'}
            </span>
          </div>

          <div className="h-56 w-full pt-4">
            {!salesOverviewBlock?.ok ? (
              <div className="h-full w-full flex flex-col items-center justify-center text-neutral-400 text-xs" title="Could not load">
                <span>— Could not load sales overview</span>
              </div>
            ) : !weeks.some((w) => w.revenue > 0) ? (
              <div className="h-full w-full flex flex-col items-center justify-center text-neutral-400 text-xs">
                <TrendingUp className="w-8 h-8 text-neutral-300 mb-2" />
                <span>No sales data yet</span>
              </div>
            ) : (
              <div className="h-full flex flex-col justify-end">
                <div className="flex-1 flex items-end gap-2 sm:gap-3 px-1">
                  {weeks.map((w) => {
                    const heightPct = Math.max(4, Math.round((w.revenue / maxWeekRevenue) * 100));
                    return (
                      <div key={w.weekStart} className="flex-1 flex flex-col items-center justify-end h-full group">
                        <div className="text-[10px] font-mono text-neutral-500 mb-1 opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap">
                          {formatPrice(w.revenue)}
                        </div>
                        <div
                          className="w-full max-w-[38px] bg-neutral-900 group-hover:bg-emerald-600 rounded-t-lg transition-colors"
                          style={{ height: `${w.revenue > 0 ? heightPct : 3}%` }}
                          title={`${w.label}: ${formatPrice(w.revenue)} (${w.orderCount} orders)`}
                        />
                      </div>
                    );
                  })}
                </div>
                <div className="flex justify-between gap-2 text-[10px] font-mono text-neutral-400 mt-2 pt-2 border-t border-neutral-100">
                  {weeks.map((w) => (
                    <span key={w.weekStart} className="flex-1 text-center truncate">
                      {w.label}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Top Selling Products (Last 30 Days) */}
        <div className="lg:col-span-5 bg-white p-6 rounded-3xl border border-neutral-200/80 shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
            <div>
              <h2 className="text-base font-bold text-neutral-950 uppercase tracking-tight">
                Top Selling Products
              </h2>
              <p className="text-xs text-neutral-400">Last 30 days by quantity sold</p>
            </div>
            <Link href="/admin/sales" className="text-xs font-semibold text-neutral-600 hover:text-neutral-950">
              View All
            </Link>
          </div>

          <div className="divide-y divide-neutral-100">
            {!topSellingBlock?.ok ? (
              <p className="text-xs text-neutral-400 py-8 text-center" title="Could not load">
                — Could not load top selling products.
              </p>
            ) : topSelling.length === 0 ? (
              <p className="text-xs text-neutral-400 py-8 text-center">No sales data yet.</p>
            ) : (
              topSelling.map((prod) => (
                <div key={`${prod.productId}-${prod.sku}`} className="py-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <img
                      src={prod.image || '/placeholder.png'}
                      alt={prod.name}
                      className="w-11 h-11 rounded-xl object-cover border border-neutral-200/80 shrink-0"
                    />
                    <div className="truncate">
                      <h4 className="text-xs font-bold text-neutral-900 truncate">{prod.name}</h4>
                      <p className="text-[10px] text-neutral-400 font-mono">SKU: {prod.sku || 'N/A'}</p>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="text-xs font-mono font-bold text-neutral-950 block">
                      {formatPrice(prod.revenue)}
                    </span>
                    <span className="text-[10px] text-neutral-500">{prod.units} units sold</span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Recent Orders Section */}
      <div className="bg-white rounded-3xl border border-neutral-200/80 shadow-xs overflow-hidden">
        <div className="p-6 border-b border-neutral-100 flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-neutral-950 uppercase tracking-tight">
              Recent Orders
            </h2>
            <p className="text-xs text-neutral-400">Incoming purchases and fulfillment progress</p>
          </div>
          <Link
            href="/admin/orders"
            className="text-xs font-semibold text-neutral-900 hover:underline flex items-center gap-1"
          >
            <span>Manage All Orders</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-neutral-50/80 text-neutral-500 uppercase tracking-wider font-semibold border-b border-neutral-100">
              <tr>
                <th className="p-4 pl-6">Order ID</th>
                <th className="p-4">Customer</th>
                <th className="p-4">Date</th>
                <th className="p-4">Items</th>
                <th className="p-4">Total</th>
                <th className="p-4">Payment</th>
                <th className="p-4">Status</th>
                <th className="p-4 pr-6 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100 font-medium">
              {!recentOrdersBlock?.ok ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-neutral-400 text-xs" title="Could not load">
                    — Could not load recent orders.
                  </td>
                </tr>
              ) : recentOrders.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-neutral-400 text-xs">
                    No orders placed yet.
                  </td>
                </tr>
              ) : (
                recentOrders.map((o) => (
                  <tr key={o.id} className="hover:bg-neutral-50/60 transition-colors">
                    <td className="p-4 pl-6 font-mono font-bold text-neutral-950">{o.id}</td>
                    <td className="p-4">
                      <span className="font-semibold text-neutral-900 block">{o.customerName}</span>
                      <span className="text-[10px] text-neutral-400">{o.customerEmail || o.customerPhone}</span>
                    </td>
                    <td className="p-4 text-neutral-500">{new Date(o.createdAt).toLocaleDateString()}</td>
                    <td className="p-4 text-neutral-600">{o.itemCount} items</td>
                    <td className="p-4 font-mono font-bold text-neutral-950">{formatPrice(o.total)}</td>
                    <td className="p-4">
                      <span
                        className={`inline-flex px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          o.paymentStatus === 'Paid'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {o.paymentStatus}
                      </span>
                    </td>
                    <td className="p-4">
                      <span
                        className={`inline-flex px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          o.status === 'Delivered'
                            ? 'bg-emerald-100 text-emerald-800'
                            : o.status === 'Shipped'
                            ? 'bg-sky-100 text-sky-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {o.status}
                      </span>
                    </td>
                    <td className="p-4 pr-6 text-right">
                      <Link
                        href={`/admin/orders/${o.id}`}
                        className="px-3 py-1.5 rounded-lg bg-neutral-100 hover:bg-neutral-950 hover:text-white transition-colors text-xs font-semibold"
                      >
                        View
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
