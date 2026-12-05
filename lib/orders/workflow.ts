/**
 * One orders workflow, shared by the server (enforcement) and the admin UI (tabs, buttons, locks).
 * Client-safe: no DB / Node imports.
 *
 *   Online payment  : Payment pending ──Verify──▶ Packing ─Mark packed▶ (Packing) ─Mark shipped▶ Shipped ─Mark delivered▶ Delivered
 *                                     └─Reject (reason)─▶ Cancelled (stock restored once)
 *   Cash on delivery: starts in Packing (no payment verification)
 *   POS             : paid at the counter (never in Payment pending)
 */
import type { Order, OrderStatus } from '@/types/admin';

export type OrdersTab = 'payment-pending' | 'packing' | 'shipped' | 'delivered' | 'cancelled' | 'all';

export const ORDERS_TABS: Array<{ id: OrdersTab; label: string }> = [
  { id: 'payment-pending', label: 'Payment pending' },
  { id: 'packing', label: 'Packing' },
  { id: 'shipped', label: 'Shipped' },
  { id: 'delivered', label: 'Delivered' },
  { id: 'cancelled', label: 'Cancelled/Returned' },
  { id: 'all', label: 'All' },
];

type WorkflowOrder = Pick<Order, 'status' | 'paymentStatus' | 'paymentMethod'> &
  Partial<Pick<Order, 'paymentMethodId' | 'orderSource' | 'orderType'>>;

const CLOSED_STATUSES = ['cancelled', 'canceled', 'refunded', 'returned', 'void', 'voided'];

export function isClosedOrder(o: Pick<Order, 'status'>): boolean {
  return CLOSED_STATUSES.includes(String(o.status || '').trim().toLowerCase());
}

export function isPosOrder(o: Partial<Pick<Order, 'orderSource' | 'orderType'>>): boolean {
  return String(o.orderSource || '').toUpperCase() === 'POS' || o.orderType === 'walk_in';
}

export function isCodOrder(o: Partial<Pick<Order, 'paymentMethodId' | 'paymentMethod'>>): boolean {
  const id = String(o.paymentMethodId || '').trim().toLowerCase();
  if (id) return id === 'cod';
  const name = String(o.paymentMethod || '').trim().toLowerCase();
  return name === 'cod' || name.includes('cash on delivery');
}

/** True while an online-payment order still waits for staff to verify the payment. */
export function needsPaymentVerification(o: WorkflowOrder): boolean {
  if (isClosedOrder(o) || isPosOrder(o) || isCodOrder(o)) return false;
  return o.paymentStatus !== 'Paid';
}

export function getOrderTab(o: WorkflowOrder): Exclude<OrdersTab, 'all'> {
  if (isClosedOrder(o)) return 'cancelled';
  if (o.status === 'Delivered') return 'delivered';
  if (o.status === 'Shipped' || o.status === 'Out for Delivery') return 'shipped';
  if (needsPaymentVerification(o)) return 'payment-pending';
  return 'packing';
}

export function countOrdersByTab(orders: WorkflowOrder[]): Record<OrdersTab, number> {
  const counts: Record<OrdersTab, number> = {
    'payment-pending': 0, packing: 0, shipped: 0, delivered: 0, cancelled: 0, all: orders.length,
  };
  for (const o of orders) counts[getOrderTab(o)]++;
  return counts;
}

/** Fulfilment statuses that must wait until an online payment is verified. */
const PAYMENT_LOCKED_TARGETS: OrderStatus[] = ['Confirmed', 'Processing', 'Packed', 'Shipped', 'Out for Delivery', 'Delivered'];

export function isStatusLockedByPayment(o: WorkflowOrder, target: OrderStatus): boolean {
  return needsPaymentVerification(o) && PAYMENT_LOCKED_TARGETS.includes(target);
}

export const PAYMENT_LOCK_MESSAGE = 'Verify payment first';

/** Next single fulfilment step (steps unlock one by one). */
export function getNextFulfilmentStep(o: WorkflowOrder): { status: OrderStatus; label: string } | null {
  if (isClosedOrder(o)) return null;
  switch (o.status) {
    case 'Pending':
    case 'Confirmed':
    case 'Processing':
      return { status: 'Packed', label: 'Mark packed' };
    case 'Packed':
      return { status: 'Shipped', label: 'Mark shipped' };
    case 'Shipped':
    case 'Out for Delivery':
      return { status: 'Delivered', label: 'Mark delivered' };
    default:
      return null;
  }
}

export const FULFILMENT_STEPS: Array<{ status: OrderStatus; label: string }> = [
  { status: 'Packed', label: 'Mark packed' },
  { status: 'Shipped', label: 'Mark shipped' },
  { status: 'Delivered', label: 'Mark delivered' },
];

const STEP_RANK: Partial<Record<OrderStatus, number>> = {
  Pending: 0, Confirmed: 0, Processing: 0, Packed: 1, Shipped: 2, 'Out for Delivery': 2, Delivered: 3,
};

/** 'done' | 'next' | 'later' | 'locked' for each fulfilment step, for rendering the step buttons. */
export function getStepStates(o: WorkflowOrder): Array<{ status: OrderStatus; label: string; state: 'done' | 'next' | 'later' | 'locked' }> {
  const locked = needsPaymentVerification(o);
  const rank = STEP_RANK[o.status] ?? 0;
  return FULFILMENT_STEPS.map((step, i) => {
    const stepRank = i + 1;
    if (isClosedOrder(o)) return { ...step, state: 'later' as const };
    if (locked) return { ...step, state: 'locked' as const };
    if (stepRank <= rank) return { ...step, state: 'done' as const };
    if (stepRank === rank + 1) return { ...step, state: 'next' as const };
    return { ...step, state: 'later' as const };
  });
}

/** Payment line for invoices / cards. */
export function getPaymentSummaryLine(
  o: WorkflowOrder & Pick<Order, 'total'> & Partial<Pick<Order, 'paymentReference'>>,
  formatMoney: (n: number) => string
): string {
  const method = o.paymentMethod || 'Not recorded';
  const tid = o.paymentReference ? `, TID ${o.paymentReference}` : '';
  if (o.paymentStatus === 'Paid') {
    if (isPosOrder(o)) return `Paid – ${method}`;
    return `Paid – verified (${method}${tid})`;
  }
  if (isCodOrder(o) && !isClosedOrder(o)) return `Cash on delivery – collect ${formatMoney(o.total)}`;
  if (isClosedOrder(o)) return `Not payable – order ${String(o.status).toLowerCase()}`;
  return `Payment pending (${method}${tid})`;
}
