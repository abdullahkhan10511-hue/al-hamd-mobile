'use client';

import React, { useState, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { Order, OrderStatus, PaymentStatus, getOrderType } from '@/types/admin';
import { formatPrice } from '@/lib/utils';
import { useAdminAuth } from '@/context/AdminAuthContext';
import { OrderWorkflowActions, OrderStatusBadge, PaymentProofThumb } from '@/components/admin/orders/OrderWorkflowControls';
import { formatPakistanDateTime } from '@/lib/orders/format';
import {
  ArrowLeft,
  Printer,
  CheckCircle,
  Truck,
  Package,
  Clock,
  XCircle,
  CreditCard,
  MapPin,
  User,
  Mail,
  Phone,
  FileText,
  Calendar,
  AlertCircle,
  Check,
  X,
  ShieldCheck,
  Building2,
  Store,
  Globe,
  Loader2,
} from 'lucide-react';

export default function AdminOrderDetailPage() {
  const params = useParams();
  const router = useRouter();
  const orderId = params.id as string;
  const { admin } = useAdminAuth();
  const adminEmail = admin?.email || 'system';

  const [order, setOrder] = useState<Order | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ msg: string; kind: 'ok' | 'error' } | null>(null);

  const reloadOrder = async () => {
    if (!orderId) return;
    setIsLoading(true);
    try {
      const res = await fetch(`/api/admin/orders/${encodeURIComponent(orderId)}`, {
        credentials: 'include',
        cache: 'no-store',
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.success && data.order) {
          setOrder(data.order);
          return;
        }
      }
      setOrder(null);
    } catch {
      setOrder(null);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    reloadOrder();
  }, [orderId]);

  if (isLoading && !order) {
    return (
      <div className="p-16 flex flex-col items-center justify-center min-h-[400px]">
        <Loader2 className="w-8 h-8 text-neutral-400 animate-spin mb-3" />
        <p className="text-sm font-medium text-neutral-600">Loading order #{orderId}...</p>
      </div>
    );
  }

  if (!order) {
    return (
      <div className="p-12 text-center">
        <AlertCircle className="w-10 h-10 text-neutral-400 mx-auto mb-3" />
        <h2 className="text-lg font-bold text-neutral-900">Order Not Found</h2>
        <p className="text-xs text-neutral-500 mt-1 mb-4">The order ID #{orderId} was not found in production records.</p>
        <Link
          href="/admin/orders"
          className="inline-flex items-center gap-2 px-4 py-2 bg-neutral-900 text-white rounded-xl text-xs font-semibold"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Orders
        </Link>
      </div>
    );
  }

  const showFeedback = (msg: string, kind: 'ok' | 'error' = 'ok') => {
    setFeedback({ msg, kind });
    setTimeout(() => setFeedback(null), 4000);
  };

  const handleCancelOrder = async () => {
    if (!order) return;
    if (!window.confirm(`Cancel order #${order.id}? Stock will be put back once.`)) return;
    setIsSaving(true);
    try {
      const res = await fetch(`/api/admin/orders/${encodeURIComponent(order.id)}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'Cancelled' }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        showFeedback(data?.error || 'Failed to cancel order.', 'error');
        return;
      }
      if (data.order) setOrder(data.order);
      else await reloadOrder();
      showFeedback(`Order #${order.id} cancelled and stock restored.`);
    } catch {
      showFeedback('Network error updating order.', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <>
      <div className="space-y-6 max-w-6xl mx-auto pb-16 print:hidden">
      {/* Back button and page title */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div className="flex items-center gap-3">
          <Link
            href="/admin/orders"
            className="w-9 h-9 flex items-center justify-center bg-white border border-neutral-200 rounded-xl text-neutral-600 hover:text-neutral-950 transition-colors shadow-xs"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-bold text-neutral-900 tracking-tight">Order #{order.id}</h1>
              <span className="text-xs font-mono bg-neutral-100 text-neutral-700 px-2 py-0.5 rounded border border-neutral-200">
                {order.invoiceNumber}
              </span>
              {(() => {
                const orderType = getOrderType(order);
                if (orderType === 'wholesale') {
                  return (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-purple-100 text-purple-800 border border-purple-200">
                      <Building2 className="w-3.5 h-3.5" />
                      WHOLESALE ORDER
                    </span>
                  );
                }
                if (orderType === 'walk_in') {
                  return (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                      <Store className="w-3.5 h-3.5" />
                      WALK-IN CUSTOMER
                    </span>
                  );
                }
                return (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-blue-100 text-blue-800 border border-blue-200">
                    <Globe className="w-3.5 h-3.5" />
                    ONLINE ORDER
                  </span>
                );
              })()}
              {(order.hasBackorder || order.stockStatus === 'PARTIAL_STOCK' || order.stockStatus === 'BACKORDER') && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-800 border border-amber-300">
                  <AlertCircle className="w-3.5 h-3.5 text-amber-600" />
                  {order.stockStatus === 'BACKORDER' ? 'FULL BACKORDER' : 'STOCK SHORTAGE / BACKORDER'}
                </span>
              )}
            </div>
            <p className="text-xs text-neutral-500 mt-0.5">
              Placed on {formatPakistanDateTime(order.createdAt)} (PKT)
            </p>
          </div>
        </div>

        {/* PRINT BILL Button */}
        <div className="flex items-center gap-2">
          <OrderStatusBadge order={order} />
          <a
            href={`/admin/orders/${encodeURIComponent(order.id)}/print`}
            target="_blank"
            rel="noopener"
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-neutral-900 hover:bg-neutral-800 text-white rounded-xl text-xs font-semibold shadow-xs transition-all cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            Print invoice
          </a>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-xl text-xs font-medium flex items-center gap-2 shadow-xs border ${
            feedback.kind === 'ok' ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-red-50 border-red-200 text-red-900'
          }`}
          role="status"
        >
          {feedback.kind === 'ok' ? <CheckCircle className="w-4 h-4 text-emerald-600" /> : <AlertCircle className="w-4 h-4 text-red-600" />}
          <span>{feedback.msg}</span>
        </div>
      )}

      {/* Main Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left 2 Cols: Items and Fulfillment status */}
        <div className="lg:col-span-2 space-y-6">
          {/* Order Items Card */}
          <div className="bg-white rounded-2xl border border-neutral-200 shadow-xs p-6">
            <h2 className="text-sm font-bold text-neutral-900 mb-4 flex items-center justify-between">
              <span>Order Items</span>
              <span className="text-xs font-normal text-neutral-500">
                {order.items.reduce((s, i) => s + i.quantity, 0)} units total
              </span>
            </h2>

            <div className="divide-y divide-neutral-100">
              {order.items.map((item, idx) => (
                <div key={idx} className="py-4 first:pt-0 last:pb-0 flex items-center gap-4">
                  <div className="w-16 h-16 rounded-xl bg-neutral-100 border border-neutral-200 overflow-hidden relative flex-shrink-0">
                    <img
                      src={item.image}
                      alt={item.productName}
                      className="w-full h-full object-cover"
                    />
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {item.itemType === 'DEAL' && (
                        <span className="inline-block px-1.5 py-0.5 text-[9px] font-black uppercase rounded bg-indigo-100 text-indigo-700 tracking-wider">
                          Deal Bundle
                        </span>
                      )}
                      <h3 className="text-xs font-bold text-neutral-900 truncate">
                        {item.itemType === 'DEAL' ? (item.dealName || item.productName) : item.productName}
                      </h3>
                    </div>
                    <p className="text-[11px] font-mono text-neutral-500 mt-0.5">
                      SKU: <span className="font-semibold text-neutral-700">{item.sku}</span>
                    </p>
                    {item.itemType === 'DEAL' && item.dealProducts && item.dealProducts.length > 0 && (
                      <div className="mt-1.5 p-2 rounded-lg bg-neutral-50 border border-neutral-100 text-[11px] text-neutral-600 space-y-0.5">
                        <span className="font-semibold text-neutral-700 block text-[10px] uppercase">Included Products:</span>
                        {item.dealProducts.map((dp, pIdx) => (
                          <div key={pIdx} className="flex items-center gap-1.5">
                            <span className="text-neutral-400">•</span>
                            <span className="font-medium text-neutral-800">{dp.productName}</span>
                            <span className="text-neutral-400 font-mono text-[10px]">({dp.quantity || 1}x)</span>
                          </div>
                        ))}
                      </div>
                    )}
                    {item.itemType !== 'DEAL' && (item.selectedModel || item.selectedColor || item.selectedSize) && (
                      <p className="text-[11px] text-neutral-600 mt-0.5 font-medium">
                        {[
                          item.selectedModel ? `Model: ${item.selectedModel}` : null,
                          item.selectedColor ? `Color: ${item.selectedColor}` : null,
                          item.selectedSize ? `Size: ${item.selectedSize}` : null,
                        ].filter(Boolean).join(' • ')}
                      </p>
                    )}
                  </div>

                  <div className="text-right">
                    <div className="text-xs font-mono font-bold text-neutral-900">{formatPrice(item.total)}</div>
                    <div className="text-[10px] text-neutral-500 font-mono">
                      {formatPrice(item.price)} × {item.quantity}
                    </div>
                    {item.backorderedQuantity !== undefined && item.backorderedQuantity > 0 ? (
                      <div className="mt-1 space-y-0.5 text-right">
                        <span className="inline-block text-[9px] font-bold px-1.5 py-0.5 bg-amber-100 text-amber-800 rounded border border-amber-300">
                          Shortage: {item.backorderedQuantity} pending
                        </span>
                        <div className="text-[9px] text-neutral-600 font-mono">
                          Stock fulfilled: {item.fulfilledQuantity ?? 0}
                        </div>
                      </div>
                    ) : item.fulfilledQuantity !== undefined && item.fulfilledQuantity > 0 ? (
                      <div className="text-[9px] text-emerald-600 font-mono mt-0.5">
                        Stock fulfilled: {item.fulfilledQuantity}
                      </div>
                    ) : null}
                    {order.customerType === 'WHOLESALE' && (
                      <span className="inline-block text-[9px] font-semibold px-1.5 py-0.5 bg-purple-50 text-purple-700 rounded border border-purple-200 mt-1">
                        Wholesale Rate
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {/* Financial Totals */}
            <div className="mt-6 pt-4 border-t border-neutral-100 space-y-2 text-xs">
              <div className="flex justify-between text-neutral-600">
                <span>Subtotal</span>
                <span className="font-mono">{formatPrice(order.subtotal)}</span>
              </div>
              {order.discount > 0 && (
                <div className="flex justify-between text-emerald-600">
                  <span>Discount</span>
                  <span className="font-mono">-{formatPrice(order.discount)}</span>
                </div>
              )}
              <div className="flex justify-between text-neutral-600">
                <span>Shipping ({order.deliveryMethod})</span>
                <span className="font-mono">{order.shipping === 0 ? 'FREE' : formatPrice(order.shipping)}</span>
              </div>
              {order.tax > 0 && (
                <div className="flex justify-between text-neutral-600">
                  <span>Tax</span>
                  <span className="font-mono">{formatPrice(order.tax)}</span>
                </div>
              )}
              <div className="pt-2 border-t border-neutral-200 flex justify-between text-sm font-bold text-neutral-900">
                <span>Grand Total</span>
                <span className="font-mono text-base">{formatPrice(order.total)}</span>
              </div>
            </div>
          </div>

          {/* Fulfilment: same workflow as the Orders cards (payment lock enforced on the server too) */}
          <div className="bg-white rounded-2xl border border-neutral-200 shadow-xs p-6 space-y-4">
            <h2 className="text-sm font-bold text-neutral-900">Fulfilment</h2>
            <OrderWorkflowActions
              order={order}
              onUpdated={(o) => (o ? setOrder(o) : reloadOrder())}
              onMessage={showFeedback}
            />
            {!['Cancelled', 'Refunded', 'Delivered'].includes(order.status) && (
              <div className="pt-3 border-t border-neutral-100">
                <button
                  type="button"
                  onClick={handleCancelOrder}
                  disabled={isSaving}
                  className="px-3.5 py-2 rounded-xl bg-white border border-red-200 hover:bg-red-50 text-red-700 text-xs font-semibold disabled:opacity-50 cursor-pointer"
                >
                  {isSaving ? 'Cancelling…' : 'Cancel order'}
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Right Col: Customer details & Payment Info */}
        <div className="space-y-6">
          {/* Customer Card */}
          <div className="bg-white rounded-2xl border border-neutral-200 shadow-xs p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-neutral-900 flex items-center gap-2">
                <User className="w-4 h-4 text-neutral-500" />
                Customer Details
              </h2>
              {(() => {
                const orderType = getOrderType(order);
                if (orderType === 'wholesale') {
                  return (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-100 text-purple-800 border border-purple-200">
                      <Building2 className="w-3 h-3" />
                      WHOLESALE
                    </span>
                  );
                }
                if (orderType === 'walk_in') {
                  return (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                      <Store className="w-3 h-3" />
                      WALK-IN
                    </span>
                  );
                }
                return (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 text-blue-800 border border-blue-200">
                    <Globe className="w-3 h-3" />
                    ONLINE
                  </span>
                );
              })()}
            </div>

            <div className="space-y-2 text-xs">
              {getOrderType(order) === 'wholesale' ? (
                <>
                  <div>
                    <span className="text-[10px] font-semibold text-neutral-400 uppercase tracking-wider block">Shop Name</span>
                    <span className="font-bold text-neutral-900 text-sm flex items-center gap-1.5 mt-0.5">
                      <Building2 className="w-4 h-4 text-purple-600" />
                      {order.shopName || order.customer.firstName}
                    </span>
                  </div>
                  {order.customer.email ? (
                    <div className="flex items-center gap-2 text-neutral-600 pt-1">
                      <Mail className="w-3.5 h-3.5 text-neutral-400" />
                      <span>{order.customer.email}</span>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 text-neutral-400 pt-1 text-[11px] italic">
                      <Mail className="w-3.5 h-3.5 text-neutral-300" />
                      <span>No email required (Wholesale Account)</span>
                    </div>
                  )}
                  <div className="flex items-center gap-2 text-neutral-600">
                    <Phone className="w-3.5 h-3.5 text-neutral-400" />
                    <span className="font-mono">{order.customer.phone || 'No phone'}</span>
                  </div>
                </>
              ) : (
                <>
                  <div className="font-bold text-neutral-900 text-sm">
                    {order.customer.firstName} {order.customer.lastName}
                  </div>
                  {order.customer.email && (
                    <div className="flex items-center gap-2 text-neutral-600">
                      <Mail className="w-3.5 h-3.5 text-neutral-400" />
                      <span>{order.customer.email}</span>
                    </div>
                  )}
                  <div className="flex items-center gap-2 text-neutral-600">
                    <Phone className="w-3.5 h-3.5 text-neutral-400" />
                    <span className="font-mono">{order.customer.phone}</span>
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Shipping Address Card */}
          <div className="bg-white rounded-2xl border border-neutral-200 shadow-xs p-6 space-y-4">
            <h2 className="text-sm font-bold text-neutral-900 flex items-center gap-2">
              <MapPin className="w-4 h-4 text-neutral-500" />
              Shipping Destination
            </h2>

            <div className="text-xs text-neutral-700 space-y-1">
              <p className="font-medium text-neutral-900">{order.shippingAddress.street}</p>
              <p>
                {order.shippingAddress.city}, {order.shippingAddress.postalCode}
              </p>
              <p>{order.shippingAddress.country}</p>
            </div>
          </div>

          {/* Detailed Payment Information Card (Requirement 22) */}
          <div className="bg-white rounded-2xl border border-neutral-200 shadow-xs p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-neutral-900 flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-neutral-500" />
                PAYMENT INFORMATION
              </h2>
              <span className="text-[10px] font-mono text-neutral-400 uppercase">PKR</span>
            </div>

            <div className="text-xs space-y-2.5 pt-1">
              <div className="flex justify-between items-center">
                <span className="text-neutral-500">Method:</span>
                <span className="font-bold text-neutral-900">
                  {order.paymentMethod && order.paymentMethod.trim()
                    ? order.paymentMethod
                    : 'Not recorded'}
                </span>
              </div>

              <div className="flex justify-between items-center">
                <span className="text-neutral-500">Amount:</span>
                <span className="font-mono font-bold text-neutral-950 text-sm">
                  {formatPrice(order.total)}
                </span>
              </div>

              <div className="flex justify-between items-center">
                <span className="text-neutral-500">Status:</span>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${
                    order.paymentStatus === 'Paid'
                      ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                      : order.paymentStatus === 'Awaiting Verification'
                      ? 'bg-amber-100 text-amber-800 border border-amber-300'
                      : order.paymentStatus === 'Failed'
                      ? 'bg-red-100 text-red-800 border border-red-300'
                      : 'bg-blue-50 text-blue-800 border border-blue-200'
                  }`}
                >
                  {order.paymentStatus}
                </span>
              </div>

              {order.paymentReference && (
                <div className="flex justify-between items-center border-t border-neutral-100 pt-2">
                  <span className="text-neutral-500">Reference (TID):</span>
                  <code className="bg-neutral-100 px-2 py-0.5 rounded text-xs font-mono font-bold text-neutral-900 border border-neutral-200">
                    {order.paymentReference}
                  </code>
                </div>
              )}

              {/* Payment screenshot (private, admin-only) */}
              {!order.paymentMethod?.toLowerCase().includes('cash on delivery') && order.orderSource !== 'POS' && (
                <div className="pt-2 border-t border-neutral-100 space-y-1.5">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-500 block">Payment screenshot</span>
                  <PaymentProofThumb order={order} size="lg" />
                </div>
              )}

              {/* Verification metadata */}
              {order.paymentVerification && order.paymentVerification.status !== 'awaiting' && (
                <div className="p-3 bg-neutral-50 rounded-xl border border-neutral-200/80 text-[11px] space-y-1">
                  <div className="flex justify-between text-neutral-600">
                    <span>{order.paymentVerification.status === 'rejected' ? 'Rejected by:' : 'Verified by:'}</span>
                    <span className="font-mono font-semibold text-neutral-900">{order.paymentVerification.verifiedBy || '—'}</span>
                  </div>
                  {order.paymentVerification.verifiedAt && (
                    <div className="flex justify-between text-neutral-600">
                      <span>Date:</span>
                      <span>{formatPakistanDateTime(order.paymentVerification.verifiedAt)}</span>
                    </div>
                  )}
                  {(order.paymentVerification.rejectedReason || order.paymentVerification.note) && (
                    <div className="text-neutral-700 italic pt-0.5">
                      &quot;{order.paymentVerification.rejectedReason || order.paymentVerification.note}&quot;
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      </div>

    </>
  );
}
