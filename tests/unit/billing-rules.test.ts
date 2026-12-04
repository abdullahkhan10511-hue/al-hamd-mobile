import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  roundPKR,
  computeShippingFee,
  computeOrderTotals,
  isRevenueOrderStatus,
} from '../../lib/billing/money';
import { evaluatePromo, parsePromoBoundary } from '../../lib/billing/promoRules';
import type { PromoCode } from '../../types/admin';

const basePromo: PromoCode = {
  id: 'p1',
  code: 'TEST',
  discountType: 'percentage',
  discountValue: 10,
  maximumDiscount: null,
  minimumOrderAmount: 0,
  usageLimit: null,
  perCustomerLimit: null,
  isActive: true,
  applicableType: 'all',
  applicableProducts: [],
  applicableCategories: [],
  customerRestrictions: 'all',
  specificCustomerEmails: [],
  posAllowed: true,
  onlineAllowed: true,
  usedCount: 0,
  createdAt: '2026-01-01',
  updatedAt: '2026-01-01',
};
const lines = [{ productId: 'a', categorySlug: 'chargers', lineTotal: 1999 }];

describe('PKR money rules', () => {
  it('rounds to whole rupees, half up, never -0', () => {
    assert.equal(roundPKR(299.85), 300);
    assert.equal(roundPKR(139.93), 140);
    assert.equal(roundPKR(0.5), 1);
    assert.equal(roundPKR(-0.2), 0);
    assert.equal(Object.is(roundPKR(-0.2), -0), false);
    assert.equal(roundPKR('abc'), 0);
  });

  it('shipping: free at/above threshold on subtotal, fee below, express fee', () => {
    const settings = { freeShippingThreshold: 5000, standardShippingFee: 200, expressShippingFee: 450 };
    assert.equal(computeShippingFee({ subtotal: 5000, settings }), 0);
    assert.equal(computeShippingFee({ subtotal: 4999, settings }), 200);
    assert.equal(computeShippingFee({ subtotal: 4999, settings, method: 'express' }), 450);
    assert.equal(computeShippingFee({ subtotal: 0, settings, hasItems: false }), 0);
  });

  it('totals: discount clamped to [0, subtotal], tax on (subtotal − discount), total adds up', () => {
    assert.deepEqual(computeOrderTotals({ subtotal: 1000, discount: 5000, shipping: 200 }), {
      subtotal: 1000, discount: 1000, shipping: 200, tax: 0, total: 200,
    });
    assert.deepEqual(computeOrderTotals({ subtotal: 1000, discount: -50, shipping: 0 }).discount, 0);
    const t = computeOrderTotals({ subtotal: 1999, discount: 300, shipping: 200, taxPercentage: 5 });
    assert.equal(t.tax, 85); // 5% of 1699 = 84.95 → 85
    assert.equal(t.total, 1999 - 300 + 200 + 85);
  });

  it('cancelled / refunded / voided orders are not revenue', () => {
    for (const s of ['Cancelled', 'canceled', 'Refunded', 'Returned', 'voided']) assert.equal(isRevenueOrderStatus(s), false);
    for (const s of ['Pending', 'Confirmed', 'Delivered']) assert.equal(isRevenueOrderStatus(s), true);
  });
});

describe('Promo rules (server)', () => {
  const now = new Date('2026-12-04T10:00:00Z');

  it('percentage discount rounds to whole rupees and respects the cap', () => {
    const r = evaluatePromo({ ...basePromo, discountValue: 15 }, { channel: 'ONLINE', subtotal: 1999, lines, now });
    assert.deepEqual(r.ok && r.discount, 300);
    const capped = evaluatePromo({ ...basePromo, maximumDiscount: 100 }, { channel: 'ONLINE', subtotal: 1999, lines, now });
    assert.deepEqual(capped.ok && capped.discount, 100);
  });

  it('percentage above 100 is clamped; fixed never exceeds subtotal', () => {
    const r = evaluatePromo({ ...basePromo, discountValue: 150 }, { channel: 'ONLINE', subtotal: 1999, lines, now });
    assert.deepEqual(r.ok && r.discount, 1999);
    const f = evaluatePromo({ ...basePromo, discountType: 'fixed', discountValue: 5000 }, { channel: 'ONLINE', subtotal: 1999, lines, now });
    assert.deepEqual(f.ok && f.discount, 1999);
  });

  it('usage limit 0 / null means unlimited; reached limit is rejected', () => {
    assert.equal(evaluatePromo({ ...basePromo, usageLimit: 0, usedCount: 7 }, { channel: 'ONLINE', subtotal: 1999, lines, now }).ok, true);
    assert.equal(evaluatePromo({ ...basePromo, usageLimit: 5, usedCount: 5 }, { channel: 'ONLINE', subtotal: 1999, lines, now }).ok, false);
  });

  it('date-only expiry is valid until the end of that Pakistan day', () => {
    // 2026-12-04 23:30 PKT = 18:30 UTC
    const late = new Date('2026-12-04T18:30:00Z');
    assert.equal(evaluatePromo({ ...basePromo, expiryDate: '2026-12-04' }, { channel: 'ONLINE', subtotal: 1999, lines, now: late }).ok, true);
    const nextDay = new Date('2026-12-04T19:00:01Z'); // 00:00:01 PKT on 5 Dec
    assert.equal(evaluatePromo({ ...basePromo, expiryDate: '2026-12-04' }, { channel: 'ONLINE', subtotal: 1999, lines, now: nextDay }).ok, false);
    assert.equal(parsePromoBoundary('2026-12-05', 'start')?.toISOString(), '2026-12-04T19:00:00.000Z');
  });

  it('min order, inactive, channel, specific/new/existing customers and per-customer limit', () => {
    const ctx = { channel: 'ONLINE' as const, subtotal: 1999, lines, now };
    assert.equal(evaluatePromo({ ...basePromo, minimumOrderAmount: 2000 }, ctx).ok, false);
    assert.equal(evaluatePromo({ ...basePromo, isActive: false }, ctx).ok, false);
    assert.equal(evaluatePromo({ ...basePromo, onlineAllowed: false }, ctx).ok, false);
    assert.equal(evaluatePromo({ ...basePromo, posAllowed: false }, { ...ctx, channel: 'POS' }).ok, false);
    const specific = { ...basePromo, customerRestrictions: 'specific' as const, specificCustomerEmails: ['vip@x.pk'] };
    assert.equal(evaluatePromo(specific, { ...ctx, customerEmail: 'other@x.pk' }).ok, false);
    assert.equal(evaluatePromo(specific, { ...ctx, customerEmail: 'VIP@x.pk' }).ok, true);
    assert.equal(evaluatePromo({ ...basePromo, customerRestrictions: 'new' }, { ...ctx, pastOrderCount: 1 }).ok, false);
    assert.equal(evaluatePromo({ ...basePromo, customerRestrictions: 'existing' }, { ...ctx, pastOrderCount: 0 }).ok, false);
    assert.equal(evaluatePromo({ ...basePromo, perCustomerLimit: 1 }, { ...ctx, customerUsageCount: 1 }).ok, false);
  });

  it('product / category restricted codes discount only the eligible lines', () => {
    const mixed = [
      { productId: 'cable-1', categorySlug: 'cables', lineTotal: 800 },
      { productId: 'chg-1', categorySlug: 'chargers', lineTotal: 1000 },
      { productId: 'deal-1', isDeal: true, lineTotal: 500 },
    ];
    const cat = evaluatePromo(
      { ...basePromo, discountValue: 20, applicableType: 'categories', applicableCategories: ['Cables'] },
      { channel: 'ONLINE', subtotal: 2300, lines: mixed, now }
    );
    assert.deepEqual(cat.ok && cat.discount, 160);
    const prod = evaluatePromo(
      { ...basePromo, discountType: 'fixed', discountValue: 2000, applicableType: 'products', applicableProducts: ['chg-1'] },
      { channel: 'ONLINE', subtotal: 2300, lines: mixed, now }
    );
    assert.deepEqual(prod.ok && prod.discount, 1000); // fixed amount capped at the eligible line total
    const none = evaluatePromo(
      { ...basePromo, applicableType: 'categories', applicableCategories: ['earbuds'] },
      { channel: 'ONLINE', subtotal: 2300, lines: mixed, now }
    );
    assert.equal(none.ok, false);
  });
});
