'use client';

/**
 * ONE orders system (Payment Verification is merged in here).
 * One card per order; tabs: Payment pending | Packing | Shipped | Delivered | Cancelled/Returned | All.
 * The payment lock is enforced on the server; the UI mirrors it (lib/orders/workflow.ts).
 */
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { Order, getOrderType } from '@/types/admin';
import { filterAndSortOrders } from '@/lib/db/orders';
import { getAdminAuthHeaders } from '@/lib/permissions';
import PosReceiptModal from '@/components/admin/PosReceiptModal';
import { useAdminAuth } from '@/context/AdminAuthContext';
import { formatPrice } from '@/lib/utils';
import { ORDERS_TABS, OrdersTab, countOrdersByTab, getOrderTab, isPosOrder } from '@/lib/orders/workflow';
import { formatPakistanDateTime } from '@/lib/orders/format';
import { OrderWorkflowActions, OrderStatusBadge, PaymentProofThumb } from '@/components/admin/orders/OrderWorkflowControls';
import { Search, Eye, Printer, RefreshCw, Phone, MapPin, CreditCard, Hash, CheckCircle, AlertCircle, Receipt } from 'lucide-react';

const PAGE_SIZE = 40;

const LEGACY_STATUS_TO_TAB: Record<string, OrdersTab> = {
  pending: 'payment-pending',
  payment: 'payment-pending',
  confirmed: 'packing',
  processing: 'packing',
  packed: 'packing',
  shipped: 'shipped',
  delivered: 'delivered',
  cancelled: 'cancelled',
  refunded: 'cancelled',
};

function isOrdersTab(v: string | null): v is OrdersTab {
  return !!v && ORDERS_TABS.some((t) => t.id === v);
}

export default function AdminOrdersPage() {
  const { admin } = useAdminAuth();
  const [orders, setOrders] = useState<Order[]>([]);
  const [tab, setTab] = useState<OrdersTab>('payment-pending');
  const [searchQuery, setSearchQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'online' | 'pos' | 'wholesale' | 'super_wholesale'>('all');
  const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'highest' | 'lowest'>('newest');
  const [visible, setVisible] = useState(PAGE_SIZE);
  const [isLoading, setIsLoading] = useState(false);
  const [toast, setToast] = useState<{ msg: string; kind: 'ok' | 'error' } | null>(null);
  const [selectedPosOrder, setSelectedPosOrder] = useState<Order | null>(null);

  // ?tab=payment-pending (also accepts the old ?status=… links and ?search=…)
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const t = sp.get('tab');
    const legacy = sp.get('status')?.trim().toLowerCase();
    if (isOrdersTab(t)) setTab(t);
    else if (legacy && LEGACY_STATUS_TO_TAB[legacy]) setTab(LEGACY_STATUS_TO_TAB[legacy]);
    const q = sp.get('search');
    if (q) {
      setSearchQuery(q);
      if (!t && !legacy) setTab('all');
    }
  }, []);

  const selectTab = (t: OrdersTab) => {
    setTab(t);
    setVisible(PAGE_SIZE);
    const url = new URL(window.location.href);
    url.searchParams.set('tab', t);
    url.searchParams.delete('status');
    window.history.replaceState(null, '', url.toString());
  };

  const fetchOrders = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await fetch('/api/orders', {
        headers: getAdminAuthHeaders(admin?.email),
        credentials: 'include',
        cache: 'no-store',
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success && Array.isArray(data.orders)) {
        setOrders(data.orders);
      } else {
        setToast({ msg: data?.error || 'Could not load orders.', kind: 'error' });
      }
    } catch {
      setToast({ msg: 'Could not load orders from database.', kind: 'error' });
    } finally {
      setIsLoading(false);
    }
  }, [admin?.email]);

  useEffect(() => {
    fetchOrders();
  }, [fetchOrders]);

  const showMessage = (msg: string, kind: 'ok' | 'error') => {
    setToast({ msg, kind });
    setTimeout(() => setToast(null), kind === 'ok' ? 3000 : 6000);
  };

  const onUpdated = (updated: Order | undefined) => {
    if (updated) {
      setOrders((prev) => prev.map((o) => (o.id === updated.id ? { ...o, ...updated } : o)));
    } else {
      fetchOrders();
    }
    // Tell the sidebar badge / dashboard to refresh their counts
    window.dispatchEvent(new Event('orders:changed'));
  };

  const searched = useMemo(
    () => filterAndSortOrders(orders, { query: searchQuery, source: sourceFilter, sortBy }),
    [orders, searchQuery, sourceFilter, sortBy]
  );
  const counts = useMemo(() => countOrdersByTab(searched), [searched]);
  const tabOrders = useMemo(
    () => (tab === 'all' ? searched : searched.filter((o) => getOrderTab(o) === tab)),
    [searched, tab]
  );

  return (
    <>
      <div className="space-y-5 max-w-6xl mx-auto pb-16">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-neutral-900 tracking-tight">Orders</h1>
            <p className="text-xs text-neutral-500 mt-0.5">
              Verify online payments, then pack, ship and deliver. COD orders start in Packing.
            </p>
          </div>
          <button
            type="button"
            onClick={fetchOrders}
            disabled={isLoading}
            className="inline-flex items-center gap-2 px-3.5 py-2 bg-white border border-neutral-200 rounded-xl text-xs font-semibold text-neutral-700 hover:bg-neutral-50 disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        {/* Tabs with counts */}
        <div className="flex gap-1.5 overflow-x-auto pb-1 -mx-1 px-1" role="tablist" aria-label="Order tabs">
          {ORDERS_TABS.map((t) => {
            const active = t.id === tab;
            const highlight = t.id === 'payment-pending' && counts['payment-pending'] > 0;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => selectTab(t.id)}
                className={`shrink-0 inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                  active ? 'bg-neutral-900 text-white border-neutral-900' : 'bg-white text-neutral-700 border-neutral-200 hover:bg-neutral-50'
                }`}
              >
                {t.label}
                <span
                  data-testid={`tab-count-${t.id}`}
                  className={`min-w-[1.5rem] px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                    highlight ? 'bg-amber-500 text-white' : active ? 'bg-white/20 text-white' : 'bg-neutral-100 text-neutral-600'
                  }`}
                >
                  {counts[t.id]}
                </span>
              </button>
            );
          })}
        </div>

        {/* Search / filters */}
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => { setSearchQuery(e.target.value); setVisible(PAGE_SIZE); }}
              placeholder="Search order no., name, phone, TID, product…"
              className="w-full pl-9 pr-3 py-2.5 bg-white border border-neutral-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-neutral-900"
            />
          </div>
          <select
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value as typeof sourceFilter)}
            className="px-3 py-2.5 bg-white border border-neutral-200 rounded-xl text-xs font-medium cursor-pointer"
            aria-label="Order source"
          >
            <option value="all">All sources</option>
            <option value="online">Online (retail)</option>
            <option value="wholesale">Wholesale</option>
            <option value="super_wholesale">Super wholesale</option>
            <option value="pos">POS / walk-in</option>
          </select>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
            className="px-3 py-2.5 bg-white border border-neutral-200 rounded-xl text-xs font-medium cursor-pointer"
            aria-label="Sort"
          >
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="highest">Highest amount</option>
            <option value="lowest">Lowest amount</option>
          </select>
        </div>

        {toast && (
          <div
            role="status"
            className={`p-3 rounded-xl text-xs font-medium flex items-center gap-2 border ${
              toast.kind === 'ok' ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-red-50 border-red-200 text-red-900'
            }`}
          >
            {toast.kind === 'ok' ? <CheckCircle className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
            {toast.msg}
          </div>
        )}

        {/* Cards */}
        {isLoading && orders.length === 0 ? (
          <div className="p-12 text-center text-xs text-neutral-500">Loading orders…</div>
        ) : tabOrders.length === 0 ? (
          <div className="p-12 text-center bg-white rounded-2xl border border-neutral-200 text-xs text-neutral-500">
            No orders in this tab.
          </div>
        ) : (
          <div className="space-y-3">
            {tabOrders.slice(0, visible).map((order) => (
              <OrderCard key={order.id} order={order} onUpdated={onUpdated} onMessage={showMessage} onPosReceipt={setSelectedPosOrder} />
            ))}
            {tabOrders.length > visible && (
              <div className="text-center pt-2">
                <button
                  type="button"
                  onClick={() => setVisible((v) => v + PAGE_SIZE)}
                  className="px-4 py-2 bg-white border border-neutral-200 rounded-xl text-xs font-semibold hover:bg-neutral-50 cursor-pointer"
                >
                  Show more ({tabOrders.length - visible} left)
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {selectedPosOrder && (
        <PosReceiptModal
          isOpen={!!selectedPosOrder}
          order={selectedPosOrder}
          onClose={() => setSelectedPosOrder(null)}
          onNewSale={() => setSelectedPosOrder(null)}
        />
      )}
    </>
  );
}

function OrderCard({
  order,
  onUpdated,
  onMessage,
  onPosReceipt,
}: {
  order: Order;
  onUpdated: (o: Order | undefined) => void;
  onMessage: (msg: string, kind: 'ok' | 'error') => void;
  onPosReceipt: (o: Order) => void;
}) {
  const type = getOrderType(order);
  const pos = isPosOrder(order);
  const name =
    type === 'wholesale' && order.shopName
      ? order.shopName
      : [order.customer?.firstName, order.customer?.lastName].filter(Boolean).join(' ') || 'Walk-in customer';
  const itemsCount = order.items.reduce((s, i) => s + (Number(i.quantity) || 0), 0);
  const itemNames = order.items
    .slice(0, 3)
    .map((i) => `${i.itemType === 'DEAL' ? i.dealName || i.productName : i.productName}${i.selectedModel ? ` (${i.selectedModel})` : ''} × ${i.quantity}`)
    .join(', ');
  const showProof = !pos && !(order.paymentMethodId === 'cod' || /cash on delivery/i.test(order.paymentMethod || ''));

  return (
    <article className="bg-white rounded-2xl border border-neutral-200 shadow-xs p-4 sm:p-5" data-testid="order-card" data-order-id={order.id}>
      <div className="flex flex-col sm:flex-row gap-4">
        {/* Details */}
        <div className="flex-1 min-w-0 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Link href={`/admin/orders/${encodeURIComponent(order.id)}`} className="text-sm font-bold text-neutral-900 hover:underline">
              #{order.id}
            </Link>
            <OrderStatusBadge order={order} />
            {type === 'wholesale' && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-100 text-purple-800 border border-purple-200">WHOLESALE</span>
            )}
            {pos && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">POS</span>
            )}
            <span className="text-[11px] text-neutral-500 ml-auto">{formatPakistanDateTime(order.createdAt)}</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
            <div className="font-semibold text-neutral-900 truncate">{name}</div>
            <div className="flex items-center gap-1.5 text-neutral-600">
              <Phone className="w-3.5 h-3.5 text-neutral-400" />
              <span className="font-mono">{order.customer?.phone || '—'}</span>
            </div>
            <div className="flex items-center gap-1.5 text-neutral-600">
              <MapPin className="w-3.5 h-3.5 text-neutral-400" />
              <span>{order.shippingAddress?.city || '—'}</span>
            </div>
            <div className="flex items-center gap-1.5 text-neutral-600">
              <CreditCard className="w-3.5 h-3.5 text-neutral-400" />
              <span>{order.paymentMethod || 'Not recorded'}</span>
            </div>
            {order.paymentReference && (
              <div className="flex items-center gap-1.5 text-neutral-600 sm:col-span-2">
                <Hash className="w-3.5 h-3.5 text-neutral-400" />
                <span>
                  TID: <code className="font-mono font-bold text-neutral-900 bg-neutral-100 px-1.5 py-0.5 rounded">{order.paymentReference}</code>
                </span>
              </div>
            )}
          </div>

          <div className="text-xs text-neutral-600">
            <span className="font-semibold text-neutral-800">{itemsCount} item{itemsCount === 1 ? '' : 's'}:</span>{' '}
            <span className="break-words">{itemNames}{order.items.length > 3 ? ` +${order.items.length - 3} more` : ''}</span>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <span className="text-base font-bold font-mono text-neutral-950">{formatPrice(order.total)}</span>
            <span className="text-[11px] text-neutral-500">Payment: {order.paymentStatus}</span>
            {order.status === 'Cancelled' && order.paymentVerification?.rejectedReason && (
              <span className="text-[11px] text-red-700">Rejected: {order.paymentVerification.rejectedReason}</span>
            )}
          </div>

          <OrderWorkflowActions order={order} onUpdated={onUpdated} onMessage={onMessage} compact />

          <div className="flex flex-wrap gap-2 pt-1">
            <Link
              href={`/admin/orders/${encodeURIComponent(order.id)}`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-neutral-200 text-[11px] font-semibold text-neutral-700 hover:bg-neutral-50"
            >
              <Eye className="w-3.5 h-3.5" /> Details
            </Link>
            <a
              href={`/admin/orders/${encodeURIComponent(order.id)}/print`}
              target="_blank"
              rel="noopener"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-neutral-200 text-[11px] font-semibold text-neutral-700 hover:bg-neutral-50"
            >
              <Printer className="w-3.5 h-3.5" /> Print invoice
            </a>
            {pos && (
              <button
                type="button"
                onClick={() => onPosReceipt(order)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-neutral-200 text-[11px] font-semibold text-neutral-700 hover:bg-neutral-50 cursor-pointer"
              >
                <Receipt className="w-3.5 h-3.5" /> POS receipt
              </button>
            )}
          </div>
        </div>

        {/* Screenshot: right on desktop, under the details on mobile */}
        {showProof && (
          <div className="sm:w-36 shrink-0">
            <PaymentProofThumb order={order} />
          </div>
        )}
      </div>
    </article>
  );
}
