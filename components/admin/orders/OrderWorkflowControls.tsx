'use client';

/**
 * Shared order workflow UI for the Orders cards page and the order detail page:
 * payment screenshot (click to enlarge), Verify / Reject (reason required), and the
 * Mark packed → Mark shipped → Mark delivered steps, locked until an online payment is verified.
 * The server enforces the same lock (lib/db/repositories/orders.ts → updateOrderStatusInDb).
 */
import React, { useState } from 'react';
import { Check, X, Lock, Package, Truck, CheckCircle, ImageOff, Loader2, ZoomIn } from 'lucide-react';
import type { Order, OrderStatus } from '@/types/admin';
import { useAdminAuth } from '@/context/AdminAuthContext';
import {
  getOrderTab,
  getStepStates,
  needsPaymentVerification,
  isClosedOrder,
  PAYMENT_LOCK_MESSAGE,
} from '@/lib/orders/workflow';

const TAB_BADGE: Record<string, { label: string; cls: string }> = {
  'payment-pending': { label: 'Payment pending', cls: 'bg-amber-100 text-amber-800 border-amber-300' },
  packing: { label: 'Packing', cls: 'bg-blue-100 text-blue-800 border-blue-300' },
  shipped: { label: 'Shipped', cls: 'bg-indigo-100 text-indigo-800 border-indigo-300' },
  delivered: { label: 'Delivered', cls: 'bg-emerald-100 text-emerald-800 border-emerald-300' },
  cancelled: { label: 'Cancelled', cls: 'bg-red-100 text-red-800 border-red-300' },
};

export function OrderStatusBadge({ order }: { order: Order }) {
  const tab = getOrderTab(order);
  const b = TAB_BADGE[tab];
  const label = tab === 'packing' && order.status === 'Packed' ? 'Packed' : tab === 'cancelled' ? order.status : b.label;
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${b.cls}`}>
      {label}
    </span>
  );
}

export function PaymentProofThumb({ order, size = 'md' }: { order: Order; size?: 'md' | 'lg' }) {
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const hasProof = Boolean(order.paymentVerification?.proofFile);
  const box = size === 'lg' ? 'w-full h-64' : 'w-full sm:w-36 h-40 sm:h-36';

  if (!hasProof || failed) {
    return (
      <div className={`${box} rounded-xl border border-dashed border-neutral-300 bg-neutral-50 flex flex-col items-center justify-center text-neutral-400 text-[11px] gap-1`}>
        <ImageOff className="w-5 h-5" />
        <span>{failed ? 'Screenshot unavailable' : 'No screenshot'}</span>
      </div>
    );
  }
  const src = `/api/admin/orders/${encodeURIComponent(order.id)}/payment-proof`;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`${box} relative rounded-xl overflow-hidden border border-neutral-200 bg-neutral-100 group cursor-zoom-in`}
        title="Click to enlarge"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt={`Payment screenshot for order ${order.id}`} className="w-full h-full object-cover" onError={() => setFailed(true)} />
        <span className="absolute bottom-1 right-1 bg-black/60 text-white rounded-md p-1 opacity-80 group-hover:opacity-100">
          <ZoomIn className="w-3.5 h-3.5" />
        </span>
      </button>
      {open && (
        <div
          className="fixed inset-0 z-[70] bg-black/80 flex items-center justify-center p-4"
          onClick={() => setOpen(false)}
          role="dialog"
          aria-label="Payment screenshot"
        >
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/90 flex items-center justify-center"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={src} alt="Payment screenshot" className="max-w-full max-h-[90vh] rounded-lg shadow-2xl" onClick={(e) => e.stopPropagation()} />
        </div>
      )}
    </>
  );
}

const STEP_ICON: Partial<Record<OrderStatus, React.ComponentType<{ className?: string }>>> = {
  Packed: Package,
  Shipped: Truck,
  Delivered: CheckCircle,
};

async function postJson(url: string, method: 'POST' | 'PATCH', body: unknown) {
  const res = await fetch(url, {
    method,
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) throw new Error(data?.error || 'Request failed.');
  return data.order as Order | undefined;
}

export function OrderWorkflowActions({
  order,
  onUpdated,
  onMessage,
  compact = false,
}: {
  order: Order;
  onUpdated: (order: Order | undefined) => void;
  onMessage?: (msg: string, kind: 'ok' | 'error') => void;
  compact?: boolean;
}) {
  const { hasPermission } = useAdminAuth();
  const canProcess = hasPermission('orders.process') || hasPermission('orders.manage');
  const canUpdate = hasPermission('orders.update_status') || hasPermission('orders.manage');
  const [busy, setBusy] = useState<string | null>(null);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [reason, setReason] = useState('');

  const needsVerify = needsPaymentVerification(order);
  const steps = getStepStates(order);
  const closed = isClosedOrder(order);
  const base = `/api/admin/orders/${encodeURIComponent(order.id)}`;

  const run = async (key: string, fn: () => Promise<Order | undefined>, okMsg: string) => {
    setBusy(key);
    try {
      const updated = await fn();
      onUpdated(updated);
      onMessage?.(okMsg, 'ok');
      return true;
    } catch (err: any) {
      onMessage?.(err?.message || 'Failed to update order.', 'error');
      return false;
    } finally {
      setBusy(null);
    }
  };

  const btn = compact ? 'px-3 py-1.5 text-[11px]' : 'px-3.5 py-2 text-xs';

  return (
    <div className="space-y-2">
      {needsVerify && !closed && (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={!canProcess || busy !== null}
            onClick={() => run('verify', () => postJson(`${base}/payment`, 'POST', { action: 'verify' }), `Order #${order.id}: payment verified → Packing.`)}
            className={`${btn} rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer`}
          >
            {busy === 'verify' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
            Verify payment
          </button>
          <button
            type="button"
            disabled={!canProcess || busy !== null}
            onClick={() => { setReason(''); setRejectOpen(true); }}
            className={`${btn} rounded-xl bg-white border border-red-200 hover:bg-red-50 text-red-700 font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer`}
          >
            <X className="w-3.5 h-3.5" />
            Reject
          </button>
        </div>
      )}

      {!closed && (
        <div className="flex flex-wrap gap-2">
          {steps.map((step) => {
            const Icon = step.state === 'locked' ? Lock : STEP_ICON[step.status] || Package;
            if (step.state === 'done') {
              return (
                <span key={step.status} className={`${btn} rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 font-semibold inline-flex items-center gap-1.5`}>
                  <Check className="w-3.5 h-3.5" />
                  {step.label.replace('Mark ', '')}
                </span>
              );
            }
            const disabled = step.state !== 'next' || !canUpdate || busy !== null;
            return (
              <button
                key={step.status}
                type="button"
                disabled={disabled}
                title={step.state === 'locked' ? PAYMENT_LOCK_MESSAGE : step.state === 'later' ? 'Finish the previous step first' : undefined}
                onClick={() =>
                  run(step.status, () => postJson(base, 'PATCH', { status: step.status }), `Order #${order.id}: ${step.label.replace('Mark ', 'marked ')}.`)
                }
                className={`${btn} rounded-xl font-semibold inline-flex items-center gap-1.5 border disabled:cursor-not-allowed cursor-pointer ${
                  step.state === 'next'
                    ? 'bg-neutral-900 hover:bg-neutral-800 text-white border-neutral-900 disabled:opacity-50'
                    : 'bg-neutral-50 text-neutral-400 border-neutral-200'
                }`}
              >
                {busy === step.status ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Icon className="w-3.5 h-3.5" />}
                {step.label}
              </button>
            );
          })}
        </div>
      )}
      {needsVerify && !closed && (
        <p className="text-[11px] text-amber-700 font-medium inline-flex items-center gap-1">
          <Lock className="w-3 h-3" /> {PAYMENT_LOCK_MESSAGE}
        </p>
      )}

      {rejectOpen && (
        <div className="fixed inset-0 z-[60] bg-black/60 flex items-center justify-center p-4" role="dialog" aria-label="Reject payment">
          <div className="bg-white rounded-2xl max-w-md w-full border border-neutral-200 shadow-2xl p-6 space-y-4">
            <h3 className="text-base font-bold text-red-600">Reject payment – order #{order.id}</h3>
            <p className="text-xs text-neutral-600">
              The order will be cancelled and its stock put back (once). This cannot be undone.
            </p>
            <div>
              <label className="block text-xs font-semibold text-neutral-700 mb-1" htmlFor={`reject-${order.id}`}>
                Reason *
              </label>
              <input
                id={`reject-${order.id}`}
                type="text"
                maxLength={500}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Transaction ID not found in the account statement"
                className="w-full px-3 py-2 bg-neutral-50 border border-neutral-200 rounded-xl text-xs text-neutral-900"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setRejectOpen(false)} className="px-4 py-2 bg-neutral-100 hover:bg-neutral-200 rounded-xl text-xs font-semibold cursor-pointer">
                Back
              </button>
              <button
                type="button"
                disabled={!reason.trim() || busy !== null}
                onClick={async () => {
                  const ok = await run(
                    'reject',
                    () => postJson(`${base}/payment`, 'POST', { action: 'reject', reason: reason.trim() }),
                    `Order #${order.id}: payment rejected, order cancelled and stock restored.`
                  );
                  if (ok) setRejectOpen(false);
                }}
                className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {busy === 'reject' ? 'Rejecting…' : 'Reject & cancel order'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
