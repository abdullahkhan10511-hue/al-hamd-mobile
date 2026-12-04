/**
 * Server-authoritative promo code rules (pure functions, no DB access).
 * The caller loads the promo row, the customer's past order / usage counts and the priced lines
 * from the database, then calls evaluatePromo(). Client-sent discount values are never used.
 */
import type { PromoCode } from '@/types/admin';
import { roundPKR } from './money';
import { PAKISTAN_UTC_OFFSET_MS } from '@/lib/time/pakistanTime';

export interface PromoLine {
  productId?: string | null;
  categorySlug?: string | null;
  categoryName?: string | null;
  isDeal?: boolean;
  lineTotal: number;
}

export interface PromoContext {
  channel: 'ONLINE' | 'POS';
  subtotal: number;
  lines: PromoLine[];
  now?: Date;
  customerEmail?: string | null;
  /** Non-cancelled past orders of this customer (for 'new' / 'existing' restrictions). */
  pastOrderCount?: number;
  /** Times this customer already used this code (per-customer limit). */
  customerUsageCount?: number;
}

export type PromoEvaluation =
  | { ok: true; discount: number; eligibleSubtotal: number }
  | { ok: false; error: string };

/**
 * Promo dates are entered as calendar days in the admin (Pakistan time). A date-only value
 * (or midnight with no zone) starts at 00:00 PKT and expires at the END of that PKT day.
 */
export function parsePromoBoundary(value: unknown, edge: 'start' | 'end'): Date | null {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  const s = String(value).trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?)?$/.exec(s);
  if (m) {
    const [, y, mo, d, hh, mm, ss] = m;
    const isMidnight = !hh || (Number(hh) === 0 && Number(mm) === 0 && Number(ss || 0) === 0);
    if (isMidnight) {
      const dayStartUtc = Date.UTC(Number(y), Number(mo) - 1, Number(d)) - PAKISTAN_UTC_OFFSET_MS;
      return new Date(edge === 'start' ? dayStartUtc : dayStartUtc + 24 * 3600 * 1000 - 1);
    }
    // Local wall-clock time without a zone = Pakistan time
    return new Date(
      Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(hh), Number(mm), Number(ss || 0)) - PAKISTAN_UTC_OFFSET_MS
    );
  }
  const parsed = new Date(s);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function lineIsEligible(promo: PromoCode, line: PromoLine): boolean {
  const type = promo.applicableType || 'all';
  if (type === 'all') return true;
  if (line.isDeal) return false;
  if (type === 'products') {
    const ids = (promo.applicableProducts || []).map((x) => String(x));
    return Boolean(line.productId) && ids.includes(String(line.productId));
  }
  if (type === 'categories') {
    const targets = (promo.applicableCategories || []).map((c) => String(c).trim().toLowerCase()).filter(Boolean);
    const keys = [line.categorySlug, line.categoryName]
      .map((c) => String(c || '').trim().toLowerCase())
      .filter(Boolean);
    return keys.some((k) => targets.includes(k));
  }
  return false;
}

export function evaluatePromo(promo: PromoCode | null | undefined, ctx: PromoContext): PromoEvaluation {
  if (!promo) return { ok: false, error: 'Promo code is invalid.' };
  const code = promo.code;
  if (!promo.isActive) return { ok: false, error: `Promo code "${code}" is invalid or inactive.` };
  if (ctx.channel === 'ONLINE' && !promo.onlineAllowed) {
    return { ok: false, error: `Promo code "${code}" is invalid or inactive.` };
  }
  if (ctx.channel === 'POS' && !promo.posAllowed) {
    return { ok: false, error: `Promo code "${code}" is not allowed on POS.` };
  }

  const now = (ctx.now || new Date()).getTime();
  const start = parsePromoBoundary(promo.startDate, 'start');
  if (start && start.getTime() > now) return { ok: false, error: `Promo code "${code}" is not active yet.` };
  const end = parsePromoBoundary(promo.expiryDate, 'end');
  if (end && end.getTime() < now) return { ok: false, error: `Promo code "${code}" has expired.` };

  // null or 0 = unlimited (as documented on PromoCode.usageLimit)
  const usageLimit = Number(promo.usageLimit || 0);
  if (usageLimit > 0 && Number(promo.usedCount || 0) >= usageLimit) {
    return { ok: false, error: `Promo code "${code}" has reached its usage limit.` };
  }

  const subtotal = Math.max(0, roundPKR(ctx.subtotal));
  const minOrder = Number(promo.minimumOrderAmount || 0);
  if (minOrder > 0 && subtotal < minOrder) {
    return { ok: false, error: `Minimum order of Rs. ${minOrder.toLocaleString('en-PK')} required for promo "${code}".` };
  }

  const restriction = promo.customerRestrictions || 'all';
  if (restriction === 'specific') {
    const allowed = (promo.specificCustomerEmails || []).map((e) => String(e).trim().toLowerCase());
    const email = String(ctx.customerEmail || '').trim().toLowerCase();
    if (!email || !allowed.includes(email)) {
      return { ok: false, error: `Promo code "${code}" is not available for this account.` };
    }
  } else if (restriction === 'new' && Number(ctx.pastOrderCount || 0) > 0) {
    return { ok: false, error: `Promo code "${code}" is only valid for first-time customers.` };
  } else if (restriction === 'existing' && Number(ctx.pastOrderCount || 0) === 0) {
    return { ok: false, error: `Promo code "${code}" is only valid for existing customers.` };
  }

  const perCustomer = Number(promo.perCustomerLimit || 0);
  if (perCustomer > 0 && Number(ctx.customerUsageCount || 0) >= perCustomer) {
    return { ok: false, error: `You have already used promo code "${code}".` };
  }

  const eligibleSubtotal = roundPKR(
    ctx.lines.filter((l) => lineIsEligible(promo, l)).reduce((sum, l) => sum + Math.max(0, Number(l.lineTotal) || 0), 0)
  );
  if (eligibleSubtotal <= 0) {
    return { ok: false, error: `Promo code "${code}" is not applicable to these products.` };
  }

  let discount: number;
  if (promo.discountType === 'percentage') {
    const pct = Math.min(100, Math.max(0, Number(promo.discountValue) || 0));
    discount = roundPKR((eligibleSubtotal * pct) / 100);
    const cap = Number(promo.maximumDiscount || 0);
    if (cap > 0) discount = Math.min(discount, roundPKR(cap));
  } else {
    discount = roundPKR(Math.max(0, Number(promo.discountValue) || 0));
  }
  discount = Math.max(0, Math.min(discount, eligibleSubtotal, subtotal));
  return { ok: true, discount, eligibleSubtotal };
}
