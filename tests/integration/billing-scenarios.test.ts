import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { createLocalTestDb, seedSyntheticMoneyFixtures } from '../helpers/localTestDb';
import { POST as postOrders } from '../../app/api/orders/route';
import { POST as postQuote } from '../../app/api/orders/quote/route';
import { updateOrderStatusInDb, getOrderByIdFromDb } from '../../lib/db/repositories/orders';
import { createPosSaleInDb } from '../../lib/db/repositories/pos';
import { createSignedCustomerToken } from '../../lib/db/customerSession';
import { isRevenueOrderStatus } from '../../lib/billing/money';
import { getPakistanDateKey } from '../../lib/time/pakistanTime';

/**
 * Billing scenarios on the local in-memory SQLite test DB (fake data only).
 * Store settings = seed defaults: standard delivery Rs 200, express Rs 450, free at Rs 5,000, tax 0%.
 * Every expected number below is worked out by hand in the comment next to it.
 */

type Expect = { subtotal: number; discount: number; shipping: number; tax: number; total: number };
interface Scenario {
  name: string;
  items: Array<{ productId: string; quantity: number; selectedModel?: string }>;
  promoCode?: string;
  deliveryMethod?: 'standard' | 'express';
  tier?: 'RETAIL' | 'WHOLESALE' | 'SUPER_WHOLESALE';
  expect: Expect;
}

const e = (subtotal: number, discount: number, shipping: number, total: number, tax = 0): Expect => ({
  subtotal, discount, shipping, tax, total,
});

const SCENARIOS: Scenario[] = [
  // 1 × 1000 = 1000; below 5000 → +200
  { name: 'retail single item', items: [{ productId: 'prod-normal', quantity: 1 }], expect: e(1000, 0, 200, 1200) },
  // sale price 1500 (not 2000) × 2 = 3000 + 200
  { name: 'retail sale price', items: [{ productId: 'prod-sale', quantity: 2 }], expect: e(3000, 0, 200, 3200) },
  // 1000 × 5 = 5000 → exactly at threshold → free delivery
  { name: 'free shipping exactly at Rs 5,000', items: [{ productId: 'prod-normal', quantity: 5 }], expect: e(5000, 0, 0, 5000) },
  // 4999 × 1 → just below threshold → +200
  { name: 'just below Rs 5,000', items: [{ productId: 'prod-4999', quantity: 1 }], expect: e(4999, 0, 200, 5199) },
  // 1000 + 1500 + 2×500 = 3500 + 200
  {
    name: 'multiple items',
    items: [
      { productId: 'prod-normal', quantity: 1 },
      { productId: 'prod-sale', quantity: 1 },
      { productId: 'prod-bulk', quantity: 2 },
    ],
    expect: e(3500, 0, 200, 3700),
  },
  // bulk tier 10+ → 20% off 500 = 400 × 10 = 4000 + 200
  { name: 'bulk pricing tier', items: [{ productId: 'prod-bulk', quantity: 10 }], expect: e(4000, 0, 200, 4200) },
  // wholesale_price 750 × 3 = 2250 + 200
  { name: 'wholesale customer price', tier: 'WHOLESALE', items: [{ productId: 'prod-normal', quantity: 3 }], expect: e(2250, 0, 200, 2450) },
  // super_wholesale_price 1000 × 2 = 2000 + 200
  { name: 'super-wholesale price', tier: 'SUPER_WHOLESALE', items: [{ productId: 'prod-sale', quantity: 2 }], expect: e(2000, 0, 200, 2200) },
  // model "Pro" price 3500 (product base 3000) + 200
  { name: 'model / variant price', items: [{ productId: 'prod-model', quantity: 1, selectedModel: 'Pro' }], expect: e(3500, 0, 200, 3700) },
  // SAVE10: 10% of 2000 = 200; 2000 − 200 + 200
  { name: 'promo 10%', promoCode: 'SAVE10', items: [{ productId: 'prod-normal', quantity: 2 }], expect: e(2000, 200, 200, 2000) },
  // SAVE10 cap 500: 10% of 6000 = 600 → 500; 6000 ≥ 5000 → free; 6000 − 500
  { name: 'promo % with cap', promoCode: 'SAVE10', items: [{ productId: 'prod-normal', quantity: 6 }], expect: e(6000, 500, 0, 5500) },
  // FLAT200 (min 1000): 1000 − 200 + 200
  { name: 'promo fixed Rs 200', promoCode: 'FLAT200', items: [{ productId: 'prod-normal', quantity: 1 }], expect: e(1000, 200, 200, 1000) },
  // PCT15: 15% of 1999 = 299.85 → Rs 300 (whole rupees); 1999 − 300 + 200
  { name: 'promo % rounds to whole rupees', promoCode: 'PCT15', items: [{ productId: 'prod-odd', quantity: 1 }], expect: e(1999, 300, 200, 1899) },
  // Free delivery is decided on the subtotal BEFORE discount: 5000 → free; 10% = 500
  { name: 'free shipping on pre-discount subtotal', promoCode: 'SAVE10', items: [{ productId: 'prod-normal', quantity: 5 }], expect: e(5000, 500, 0, 4500) },
  // CAT20 only for "cables": 20% of 800 = 160 (charger line not discounted); 1800 − 160 + 200
  {
    name: 'category-restricted promo',
    promoCode: 'CAT20',
    items: [
      { productId: 'prod-cable', quantity: 1 },
      { productId: 'prod-normal', quantity: 1 },
    ],
    expect: e(1800, 160, 200, 1840),
  },
  // stock 0, zero-stock orders allowed: 500 × 3 = 1500 + 200
  { name: 'qty > stock (zero-stock allowed)', items: [{ productId: 'prod-oos', quantity: 3 }], expect: e(1500, 0, 200, 1700) },
  // express delivery: 1000 + 450
  { name: 'express delivery', deliveryMethod: 'express', items: [{ productId: 'prod-normal', quantity: 1 }], expect: e(1000, 0, 450, 1450) },
  // date-only expiry = today (Pakistan) → still valid; fixed 100: 1000 − 100 + 200
  { name: 'promo expiring today (date only)', promoCode: 'TODAYONLY', items: [{ productId: 'prod-normal', quantity: 1 }], expect: e(1000, 100, 200, 1100) },
  // usage_limit 0 = unlimited; 10% of 1000 = 100
  { name: 'promo with usage limit 0 (unlimited)', promoCode: 'UNLIM0', items: [{ productId: 'prod-normal', quantity: 1 }], expect: e(1000, 100, 200, 1100) },
  // Owner decision #13 — model-level wholesale prices. prod-model: retail 3000, wholesale 2500, super 2400.
  // Model "Max": price 4000, wholesale 2000, super 1800. Model "Pro": price 3500, no wholesale prices.
  // wholesale + model with its own wholesale price: 2000 + 200
  { name: 'wholesale + model wholesale price', tier: 'WHOLESALE', items: [{ productId: 'prod-model', quantity: 1, selectedModel: 'Max' }], expect: e(2000, 0, 200, 2200) },
  // wholesale + model without it → product wholesale 2500 + 200
  { name: 'wholesale + model without wholesale price (fallback)', tier: 'WHOLESALE', items: [{ productId: 'prod-model', quantity: 1, selectedModel: 'Pro' }], expect: e(2500, 0, 200, 2700) },
  // super-wholesale + model super price: 1800 + 200
  { name: 'super-wholesale + model price', tier: 'SUPER_WHOLESALE', items: [{ productId: 'prod-model', quantity: 1, selectedModel: 'Max' }], expect: e(1800, 0, 200, 2000) },
  // super-wholesale + model without prices → product super 2400 + 200
  { name: 'super-wholesale + model without price (fallback)', tier: 'SUPER_WHOLESALE', items: [{ productId: 'prod-model', quantity: 1, selectedModel: 'Pro' }], expect: e(2400, 0, 200, 2600) },
  // retail + same model: unchanged model retail price 4000 + 200
  { name: 'retail + model with wholesale prices (unchanged)', items: [{ productId: 'prod-model', quantity: 1, selectedModel: 'Max' }], expect: e(4000, 0, 200, 4200) },
];

describe('Billing scenarios — quote, order API and stored order agree (Local Test DB)', () => {
  let dbHandle: ReturnType<typeof createLocalTestDb>;
  let seq = 0;

  before(() => {
    process.env.SESSION_SECRET = 'test-billing-scenarios-secret-32chars!!';
    dbHandle = createLocalTestDb();
    seedSyntheticMoneyFixtures(dbHandle.db);
    const db = dbHandle.db;
    const insertProd = db.prepare(`
      INSERT INTO products (id, name, slug, sku, category_slug, category, description, brand, price, sale_price, wholesale_price, super_wholesale_price, stock, shop_stock, status, is_active)
      VALUES (?, ?, ?, ?, ?, ?, 'Synthetic', 'Al-Hamd', ?, NULL, ?, ?, ?, ?, 'active', ?)
    `);
    insertProd.run('prod-4999', 'Premium Power Bank', 'premium-power-bank', 'SKU-4999', 'power-banks', 'Power Banks', 4999, 4500, 4300, 20, 5, 1);
    insertProd.run('prod-odd', 'Fast Charger 1999', 'fast-charger-1999', 'SKU-ODD', 'chargers', 'Chargers', 1999, 1800, 1700, 20, 5, 1);
    insertProd.run('prod-cable', 'Type-C Cable', 'type-c-cable', 'SKU-CBL', 'cables', 'Cables', 800, 700, 650, 20, 5, 1);
    insertProd.run('prod-model', 'Smart Watch', 'smart-watch', 'SKU-WATCH', 'smart-watches', 'Smart Watches', 3000, 2500, 2400, 20, 5, 1);
    insertProd.run('prod-hidden', 'Hidden Item', 'hidden-item', 'SKU-HID', 'chargers', 'Chargers', 900, 800, 700, 20, 5, 0);
    db.prepare(
      `INSERT INTO product_models (id, product_id, name, price, stock, sku, is_active) VALUES ('mdl-pro', 'prod-model', 'Pro', 3500, 10, 'SKU-WATCH-PRO', 1)`
    ).run();
    db.prepare(
      `INSERT INTO product_models (id, product_id, name, price, wholesale_price, super_wholesale_price, stock, sku, is_active) VALUES ('mdl-max', 'prod-model', 'Max', 4000, 2000, 1800, 10, 'SKU-WATCH-MAX', 1)`
    ).run();

    const insertPromo = db.prepare(`
      INSERT INTO promotions (
        id, code, description, discount_type, discount_value, maximum_discount, minimum_order_amount,
        start_date, expiry_date, usage_limit, per_customer_limit, is_active, applicable_type, applicable_categories,
        customer_restrictions, pos_allowed, online_allowed, used_count
      ) VALUES (?, ?, ?, ?, ?, ?, 0, NULL, ?, ?, NULL, 1, ?, ?, 'all', 1, 1, 0)
    `);
    insertPromo.run('pr-pct15', 'PCT15', '15% off', 'percentage', 15, null, '2099-12-31', 100, 'all', '[]');
    insertPromo.run('pr-cat20', 'CAT20', '20% off cables', 'percentage', 20, null, '2099-12-31', 100, 'categories', '["cables"]');
    insertPromo.run('pr-today', 'TODAYONLY', 'Rs 100 today', 'fixed', 100, null, getPakistanDateKey(), 100, 'all', '[]');
    insertPromo.run('pr-unlim', 'UNLIM0', '10% unlimited', 'percentage', 10, null, '2099-12-31', 0, 'all', '[]');
  });

  after(async () => {
    await dbHandle.pool.end();
  });

  function req(path: string, body: unknown, tier: Scenario['tier'] = 'RETAIL', extraHeaders: Record<string, string> = {}) {
    seq++;
    const headers: Record<string, string> = {
      'content-type': 'application/json',
      origin: 'http://localhost:3000',
      host: 'localhost:3000',
      'x-forwarded-for': `10.30.${Math.floor(seq / 250)}.${seq % 250}`,
      ...extraHeaders,
    };
    if (tier === 'WHOLESALE') headers.cookie = `alhamd_customer_session=${createSignedCustomerToken({ id: 'cust-ws-1', email: 'ws@test.local', customerType: 'WHOLESALE' })}`;
    if (tier === 'SUPER_WHOLESALE') headers.cookie = `alhamd_customer_session=${createSignedCustomerToken({ id: 'cust-sws-1', email: 'sws@test.local', customerType: 'SUPER_WHOLESALE' })}`;
    return new NextRequest(`http://localhost:3000${path}`, { method: 'POST', headers, body: JSON.stringify(body) });
  }

  const pick = (o: any): Expect => ({ subtotal: o.subtotal, discount: o.discount, shipping: o.shipping, tax: o.tax, total: o.total });

  for (const [idx, sc] of SCENARIOS.entries()) {
    it(`#${idx + 1} ${sc.name}: quote = order = stored order = hand-worked totals`, async () => {
      const phone = `0311${String(4000000 + idx).padStart(7, '0')}`;
      const email = `scenario${idx}@test.local`;
      const body = {
        items: sc.items,
        promoCode: sc.promoCode,
        deliveryMethod: sc.deliveryMethod || 'standard',
        shippingMethod: sc.deliveryMethod || 'standard',
        customer: { firstName: `Scenario ${idx + 1}`, phone, email },
        paymentMethodId: sc.tier && sc.tier !== 'RETAIL' ? 'easypaisa' : 'cod',
        ...(sc.tier && sc.tier !== 'RETAIL' ? { paymentReference: `TID${1000 + idx}` } : {}),
        // Tampered client values — must all be ignored
        subtotal: 1, discount: 99999, shipping: 0, tax: 0, total: 1,
        status: 'Delivered', paymentStatus: 'Paid', amountPaid: 999999,
      };

      const qRes = await postQuote(req('/api/orders/quote', body, sc.tier));
      assert.equal(qRes.status, 200, `quote failed: ${JSON.stringify(await qRes.clone().json())}`);
      const { quote } = await qRes.json();
      assert.equal(quote.promoError, null);
      assert.deepEqual(pick(quote), sc.expect, 'quote totals');

      const oRes = await postOrders(req('/api/orders', body, sc.tier));
      const oData = await oRes.json();
      assert.equal(oRes.status, 201, `order failed: ${JSON.stringify(oData)}`);
      assert.deepEqual(pick(oData.order), sc.expect, 'order API totals');
      assert.equal(oData.order.paymentStatus, sc.tier && sc.tier !== 'RETAIL' ? 'Awaiting Verification' : 'Pending');
      // COD starts in Packing (Confirmed); online payments wait in Payment pending until verified
      assert.equal(oData.order.status, sc.tier && sc.tier !== 'RETAIL' ? 'Pending' : 'Confirmed');
      for (const item of oData.order.items) {
        assert.equal(Number.isInteger(item.price) && Number.isInteger(item.total), true, 'whole rupees per line');
        assert.equal(item.total, item.price * item.quantity);
      }

      const stored = await getOrderByIdFromDb(oData.order.id);
      assert.ok(stored);
      assert.deepEqual(pick(stored), sc.expect, 'stored order totals (success page / admin / invoice read this)');
      assert.equal(stored!.subtotal - stored!.discount + stored!.shipping + stored!.tax, stored!.total);
    });
  }

  it('#25 cancelled order: stock restored exactly once, total unchanged, excluded from sales', async () => {
    const before = Number((dbHandle.db.prepare('SELECT stock FROM products WHERE id = ?').get('prod-normal') as any).stock);
    const res = await postOrders(req('/api/orders', {
      items: [{ productId: 'prod-normal', quantity: 2 }],
      customer: { firstName: 'Cancel', phone: '03119990001' },
      paymentMethodId: 'cod',
    }));
    const { order } = await res.json();
    assert.equal(order.total, 2200); // 2000 + 200
    assert.equal(Number((dbHandle.db.prepare('SELECT stock FROM products WHERE id = ?').get('prod-normal') as any).stock), before - 2);

    const cancelled = await updateOrderStatusInDb(order.id, 'Cancelled', 'owner@test.local');
    assert.equal(cancelled.status, 'Cancelled');
    assert.equal(cancelled.total, 2200);
    assert.equal(Number((dbHandle.db.prepare('SELECT stock FROM products WHERE id = ?').get('prod-normal') as any).stock), before);
    await assert.rejects(() => updateOrderStatusInDb(order.id, 'Delivered', 'owner@test.local'));
    assert.equal(Number((dbHandle.db.prepare('SELECT stock FROM products WHERE id = ?').get('prod-normal') as any).stock), before);
    assert.equal(isRevenueOrderStatus(cancelled.status), false);
  });

  it('#26 zero-stock order: stock stays at 0 and quantity is backordered', async () => {
    const row = dbHandle.db.prepare('SELECT stock FROM products WHERE id = ?').get('prod-oos') as any;
    assert.equal(Number(row.stock), 0);
    const item = dbHandle.db.prepare("SELECT fulfilled_quantity, backordered_quantity FROM order_items WHERE product_id = 'prod-oos' ORDER BY rowid DESC LIMIT 1").get() as any;
    assert.equal(Number(item.fulfilled_quantity), 0);
    assert.equal(Number(item.backordered_quantity), 3);
  });

  it('#27 POS with 10% discount: receipt totals = saved totals, change = paid − total', async () => {
    // 2 × 1000 + 1 × 800 = 2800; 10% = 280; total 2520; paid 3000 → change 480
    const r = await createPosSaleInDb({
      items: [{ productId: 'prod-normal', quantity: 2 }, { productId: 'prod-cable', quantity: 1 }],
      discountType: 'percentage', discountValue: 10, paymentMethod: 'Cash', amountPaid: 3000,
      cashierName: 'Cashier', cashierEmail: 'cashier@test.local',
    } as any);
    assert.equal(r.success, true, (r as any).error);
    const saved = await getOrderByIdFromDb(r.order!.id);
    assert.deepEqual(pick(saved), e(2800, 280, 0, 2520));
    assert.equal(saved!.amountPaid, 3000);
    assert.equal(saved!.changeGiven, 480);
    assert.deepEqual(pick(r.order), pick(saved));
  });

  it('#28 POS percentage discount rounds to whole rupees', async () => {
    // 1999 × 7% = 139.93 → 140; 1999 − 140 = 1859
    const r = await createPosSaleInDb({
      items: [{ productId: 'prod-odd', quantity: 1 }],
      discountType: 'percentage', discountValue: 7, paymentMethod: 'Cash', amountPaid: 2000,
      cashierName: 'Cashier', cashierEmail: 'cashier@test.local',
    } as any);
    assert.equal(r.success, true, (r as any).error);
    assert.deepEqual(pick(r.order), e(1999, 140, 0, 1859));
    assert.equal(r.order!.changeGiven, 141);
  });

  it('#29 zero-price and hidden products can never be ordered or quoted', async () => {
    for (const productId of ['prod-zero', 'prod-hidden', 'prod-archived']) {
      const body = { items: [{ productId, quantity: 1 }], customer: { firstName: 'X', phone: '03119990002' }, paymentMethodId: 'cod' };
      assert.equal((await postOrders(req('/api/orders', body))).status, 400, productId);
      assert.equal((await postQuote(req('/api/orders/quote', body))).status, 400, productId);
    }
  });

  it('#30 expired promo is rejected by the order API and reported (not applied) by the quote', async () => {
    const body = { items: [{ productId: 'prod-normal', quantity: 1 }], promoCode: 'EXPIRED10', customer: { firstName: 'X', phone: '03119990003' }, paymentMethodId: 'cod' };
    assert.equal((await postOrders(req('/api/orders', body))).status, 400);
    const q = await (await postQuote(req('/api/orders/quote', body))).json();
    assert.equal(q.quote.discount, 0);
    assert.equal(q.quote.total, 1200);
    assert.ok(q.quote.promoError);
  });

  it('#31 double submit: same idempotency key (even concurrent) and identical retry create ONE order', async () => {
    const body = {
      items: [{ productId: 'prod-normal', quantity: 1 }],
      customer: { firstName: 'Double', phone: '03119990004' },
      paymentMethodId: 'cod',
      idempotencyKey: 'test-key-double-submit-0001',
    };
    const [a, b] = await Promise.all([postOrders(req('/api/orders', body)), postOrders(req('/api/orders', body))]);
    const [da, db] = [await a.json(), await b.json()];
    assert.equal(da.order.id, db.order.id);

    // Network retry without the key a few seconds later → the duplicate guard returns the same order
    const { idempotencyKey: _ignored, ...noKey } = body;
    const c = await postOrders(req('/api/orders', noKey));
    const dc = await c.json();
    assert.equal(c.status, 200);
    assert.equal(dc.duplicate, true);
    assert.equal(dc.order.id, da.order.id);

    const count = dbHandle.db.prepare("SELECT COUNT(*) AS n FROM orders WHERE customer_phone = '03119990004'").get() as any;
    assert.equal(Number(count.n), 1);
  });

  it('#32 order numbers are unique and increasing; client cannot set them', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) {
      const res = await postOrders(req('/api/orders', {
        id: 'ORD-2026-000001', invoiceNumber: 'INV-2026-000001',
        items: [{ productId: 'prod-normal', quantity: 1 }],
        customer: { firstName: 'Seq', phone: `0311999010${i}` },
        paymentMethodId: 'cod',
      }));
      assert.equal(res.status, 201);
      ids.push((await res.json()).order.id);
    }
    assert.equal(new Set(ids).size, 3);
    assert.ok(!ids.includes('ORD-2026-000001'));
    const nums = ids.map((id) => Number(id.split('-')[2]));
    assert.ok(nums[0] < nums[1] && nums[1] < nums[2]);
  });

  // Owner decision #15 — refunds put stock back exactly once (same rules as cancel/void)
  const stockOf = (id: string, col: 'stock' | 'shop_stock' = 'stock') =>
    Number((dbHandle.db.prepare(`SELECT ${col} AS v FROM products WHERE id = ?`).get(id) as any).v);

  it('#33 refund of a delivered online order restocks warehouse once; total unchanged; excluded from sales', async () => {
    const before = stockOf('prod-normal');
    const shopBefore = stockOf('prod-normal', 'shop_stock');
    const res = await postOrders(req('/api/orders', {
      items: [{ productId: 'prod-normal', quantity: 2 }],
      customer: { firstName: 'Refund', phone: '03119990201' },
      paymentMethodId: 'cod',
    }));
    const { order } = await res.json();
    assert.equal(stockOf('prod-normal'), before - 2);
    for (const s of ['Packed', 'Shipped', 'Delivered'] as const) await updateOrderStatusInDb(order.id, s, 'owner@test.local');

    const refunded = await updateOrderStatusInDb(order.id, 'Refunded', 'owner@test.local');
    assert.equal(refunded.status, 'Refunded');
    assert.equal(refunded.paymentStatus, 'Refunded');
    assert.equal(refunded.total, order.total, 'order total not changed');
    assert.equal(stockOf('prod-normal'), before, 'warehouse stock back');
    assert.equal(stockOf('prod-normal', 'shop_stock'), shopBefore, 'shop stock untouched');
    assert.equal(isRevenueOrderStatus(refunded.status), false);
    const log = dbHandle.db.prepare("SELECT type, change_amount FROM inventory_logs WHERE reason LIKE ? ").get(`Refund Online Order #${order.id}%`) as any;
    assert.equal(log?.type, 'REFUND_RESTOCK');
    assert.equal(Number(log?.change_amount), 2);

    // Refunding twice is refused and never restocks again; nor can it be cancelled afterwards
    await assert.rejects(() => updateOrderStatusInDb(order.id, 'Refunded', 'owner@test.local'), /already been refunded/);
    await assert.rejects(() => updateOrderStatusInDb(order.id, 'Cancelled', 'owner@test.local'));
    assert.equal(stockOf('prod-normal'), before, 'still restocked only once');
  });

  it('#34 refund of an online backorder only returns the fulfilled quantity', async () => {
    const before = stockOf('prod-oos');
    const res = await postOrders(req('/api/orders', {
      items: [{ productId: 'prod-oos', quantity: 2 }],
      customer: { firstName: 'Backorder', phone: '03119990202' },
      paymentMethodId: 'cod',
    }));
    const { order } = await res.json();
    for (const s of ['Packed', 'Shipped', 'Delivered', 'Refunded'] as const) await updateOrderStatusInDb(order.id, s, 'owner@test.local');
    assert.equal(stockOf('prod-oos'), before, 'nothing was taken from stock, nothing comes back');
  });

  it('#35 refund of a POS sale restocks shop stock (not warehouse), once', async () => {
    const shopBefore = stockOf('prod-cable', 'shop_stock');
    const whBefore = stockOf('prod-cable');
    const r = await createPosSaleInDb({
      items: [{ productId: 'prod-cable', quantity: 1 }],
      paymentMethod: 'Cash', amountPaid: 800,
      cashierName: 'Cashier', cashierEmail: 'cashier@test.local',
    } as any);
    assert.equal(r.success, true, (r as any).error);
    assert.equal(stockOf('prod-cable', 'shop_stock'), shopBefore - 1);
    const refunded = await updateOrderStatusInDb(r.order!.id, 'Refunded', 'owner@test.local');
    assert.equal(refunded.status, 'Refunded');
    assert.equal(stockOf('prod-cable', 'shop_stock'), shopBefore);
    assert.equal(stockOf('prod-cable'), whBefore, 'warehouse untouched');
    await assert.rejects(() => updateOrderStatusInDb(r.order!.id, 'Refunded', 'owner@test.local'));
    assert.equal(stockOf('prod-cable', 'shop_stock'), shopBefore);
  });

  it('#36 a cancelled order cannot be refunded (no second restock)', async () => {
    const before = stockOf('prod-normal');
    const res = await postOrders(req('/api/orders', {
      items: [{ productId: 'prod-normal', quantity: 1 }],
      customer: { firstName: 'CancelRefund', phone: '03119990203' },
      paymentMethodId: 'cod',
    }));
    const { order } = await res.json();
    await updateOrderStatusInDb(order.id, 'Cancelled', 'owner@test.local');
    assert.equal(stockOf('prod-normal'), before);
    await assert.rejects(() => updateOrderStatusInDb(order.id, 'Refunded', 'owner@test.local'));
    assert.equal(stockOf('prod-normal'), before);
  });
});
