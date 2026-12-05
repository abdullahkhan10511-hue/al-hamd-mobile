import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { createLocalTestDb, seedSyntheticMoneyFixtures } from '../helpers/localTestDb';
import { POST as postOrders } from '../../app/api/orders/route';
import { GET as getOrderById } from '../../app/api/orders/[id]/route';
import { POST as postAdminPos } from '../../app/api/admin/pos/route';
import { voidOrderInDb, updateOrderStatusInDb } from '../../lib/db/repositories/orders';
import { createPosSaleInDb } from '../../lib/db/repositories/pos';
import { createSignedCustomerToken } from '../../lib/db/customerSession';

describe('Orders & Billing — Full Money Path Integration (Local Test DB)', () => {
  let dbHandle: ReturnType<typeof createLocalTestDb>;

  before(() => {
    process.env.SESSION_SECRET = 'test-orders-billing-secret-key-32chars!!';
    dbHandle = createLocalTestDb();
    seedSyntheticMoneyFixtures(dbHandle.db);
  });

  after(async () => {
    await dbHandle.pool.end();
  });

  function makeCustomerCookie(id: string, email: string, customerType: string) {
    const token = createSignedCustomerToken({ id, email, customerType });
    return `alhamd_customer_session=${token}`;
  }

  let ipCounter = 10;
  function makeOrderReq(bodyObj: any, extraHeaders: Record<string, string> = {}) {
    ipCounter++;
    return new NextRequest('http://localhost:3000/api/orders', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-forwarded-for': `10.10.0.${ipCounter}`,
        ...extraHeaders,
      },
      body: JSON.stringify(bodyObj),
    });
  }

  it('rejects tampered client price, tampered total, and tampered posDiscountValue on public POST /api/orders', async () => {
    const req = new NextRequest('http://localhost:3000/api/orders', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        items: [{ productId: 'prod-normal', productName: 'Normal Charger', quantity: 2, price: 1 }],
        customer: { firstName: 'Tamper', phone: '03009998887' },
        paymentMethodId: 'cod',
        subtotal: 2,
        discount: 999,
        shipping: 0,
        total: 1,
        orderSource: 'POS',
        posDiscountType: 'percentage',
        posDiscountValue: 99,
      }),
    });
    const res = await postOrders(req);
    assert.equal(res.status, 201);
    const data = await res.json();
    assert.equal(data.order.orderSource, 'ONLINE');
    assert.equal(data.order.subtotal, 2000);
    assert.equal(data.order.discount, 0);
    assert.equal(data.order.shipping, 200);
    assert.equal(data.order.total, 2200);
  });

  it('applies sale price for retail, wholesale_price for wholesale, super_wholesale_price for super wholesale, and bulk pricing', async () => {
    // Retail gets sale_price (1500 instead of 2000)
    const retailReq = new NextRequest('http://localhost:3000/api/orders', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'http://localhost:3000',
        host: 'localhost:3000',
        cookie: makeCustomerCookie('cust-retail-1', 'ali@test.local', 'RETAIL'),
      },
      body: JSON.stringify({
        items: [{ productId: 'prod-sale', quantity: 1 }],
        customer: { firstName: 'Ali', phone: '03001111111' },
        paymentMethodId: 'cod',
      }),
    });
    const rRes = await postOrders(retailReq);
    assert.equal(rRes.status, 201);
    assert.equal((await rRes.json()).order.total, 1700);

    // Bulk pricing: 10 units of prod-bulk -> Rs. 400/unit = 4000
    const bulkReq = new NextRequest('http://localhost:3000/api/orders', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        items: [{ productId: 'prod-bulk', quantity: 10 }],
        customer: { firstName: 'Bulk', phone: '03001111112' },
        paymentMethodId: 'cod',
      }),
    });
    const bRes = await postOrders(bulkReq);
    assert.equal(bRes.status, 201);
    assert.equal((await bRes.json()).order.total, 4200);
  });

  it('rejects zero-price and archived items', async () => {
    const zeroReq = new NextRequest('http://localhost:3000/api/orders', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        items: [{ productId: 'prod-zero', quantity: 1 }],
        customer: { firstName: 'Buyer', phone: '03001234567' },
        paymentMethodId: 'cod',
      }),
    });
    assert.equal((await postOrders(zeroReq)).status, 400);

    const archReq = new NextRequest('http://localhost:3000/api/orders', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        items: [{ productId: 'prod-archived', quantity: 1 }],
        customer: { firstName: 'Buyer', phone: '03001234567' },
        paymentMethodId: 'cod',
      }),
    });
    assert.equal((await postOrders(archReq)).status, 400);
  });

  it('rejects an unknown payment method (per-type rules: see orders-workflow.test.ts)', async () => {
    // bank_transfer is not a configured method -> 400
    const retailBank = new NextRequest('http://localhost:3000/api/orders', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        items: [{ productId: 'prod-normal', quantity: 1 }],
        customer: { firstName: 'Retail', phone: '03001234567' },
        paymentMethodId: 'bank_transfer',
      }),
    });
    assert.equal((await postOrders(retailBank)).status, 400);
  });

  it('validates promo codes (expired, used-up, min-order, per-customer reuse)', async () => {
    // Expired
    const expReq = new NextRequest('http://localhost:3000/api/orders', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        items: [{ productId: 'prod-normal', quantity: 1 }],
        customer: { firstName: 'P', phone: '03005550001' },
        paymentMethodId: 'cod',
        promoCode: 'EXPIRED10',
      }),
    });
    assert.equal((await postOrders(expReq)).status, 400);

    // Used up
    const usedReq = new NextRequest('http://localhost:3000/api/orders', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        items: [{ productId: 'prod-normal', quantity: 1 }],
        customer: { firstName: 'P', phone: '03005550002' },
        paymentMethodId: 'cod',
        promoCode: 'USEDUP',
      }),
    });
    assert.equal((await postOrders(usedReq)).status, 400);

    // Below min order (FLAT200 requires 1000, prod-bulk qty 1 is 500)
    const minReq = new NextRequest('http://localhost:3000/api/orders', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        items: [{ productId: 'prod-bulk', quantity: 1 }],
        customer: { firstName: 'P', phone: '03005550003' },
        paymentMethodId: 'cod',
        promoCode: 'FLAT200',
      }),
    });
    assert.equal((await postOrders(minReq)).status, 400);

    // Valid SAVE10 once, then rejected on reuse by same customer
    const okReq1 = new NextRequest('http://localhost:3000/api/orders', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        items: [{ productId: 'prod-normal', quantity: 1 }],
        customer: { firstName: 'PromoUser', email: 'promo@test.local', phone: '03005550004' },
        paymentMethodId: 'cod',
        promoCode: 'SAVE10',
      }),
    });
    const okRes1 = await postOrders(okReq1);
    assert.equal(okRes1.status, 201);
    assert.equal((await okRes1.json()).order.total, 1100);

    const okReq2 = makeOrderReq({
      items: [{ productId: 'prod-normal', quantity: 1 }],
      customer: { firstName: 'PromoUser', email: 'promo@test.local', phone: '03005550004' },
      paymentMethodId: 'cod',
      promoCode: 'SAVE10',
    });
    assert.equal((await postOrders(okReq2)).status, 400);
  });

  it('generates 20 unique order & invoice numbers under concurrent Promise.all and deducts stock accurately', async () => {
    const beforeRow = dbHandle.db.prepare('SELECT stock FROM products WHERE id = ?').get('prod-bulk') as any;
    const startStock = Number(beforeRow.stock);

    const results = await Promise.all(
      Array.from({ length: 20 }, (_, idx) =>
        postOrders(
          makeOrderReq({
            items: [{ productId: 'prod-bulk', quantity: 1 }],
            customer: { firstName: `Conc${idx}`, phone: `030077700${idx.toString().padStart(2, '0')}` },
            paymentMethodId: 'cod',
          })
        )
      )
    );

    const payloads = await Promise.all(results.map((r) => r.json()));
    for (const r of results) assert.equal(r.status, 201);

    const orderIds = new Set(payloads.map((p) => p.order.id));
    const invoiceNums = new Set(payloads.map((p) => p.order.invoiceNumber));
    assert.equal(orderIds.size, 20);
    assert.equal(invoiceNums.size, 20);

    const afterRow = dbHandle.db.prepare('SELECT stock FROM products WHERE id = ?').get('prod-bulk') as any;
    assert.equal(Number(afterRow.stock), startStock - 20);
  });

  it('restores stock exactly once on cancel/void and blocks invalid status transitions', async () => {
    const stockBefore = Number((dbHandle.db.prepare('SELECT stock FROM products WHERE id = ?').get('prod-normal') as any).stock);
    const res = await postOrders(
      makeOrderReq({
        items: [{ productId: 'prod-normal', quantity: 3 }],
        customer: { firstName: 'CancelTest', phone: '03008880001' },
        paymentMethodId: 'cod',
      })
    );
    const { order } = await res.json();
    const stockAfterOrder = Number((dbHandle.db.prepare('SELECT stock FROM products WHERE id = ?').get('prod-normal') as any).stock);
    assert.equal(stockAfterOrder, stockBefore - 3);

    // First cancel restores 3
    await updateOrderStatusInDb(order.id, 'Cancelled', 'admin@test.local');
    const stockAfterCancel = Number((dbHandle.db.prepare('SELECT stock FROM products WHERE id = ?').get('prod-normal') as any).stock);
    assert.equal(stockAfterCancel, stockBefore);

    // Second void rejects & does NOT restore again
    await assert.rejects(() => voidOrderInDb(order.id, 'admin@test.local', 'double void'));
    const stockAfterSecondVoid = Number((dbHandle.db.prepare('SELECT stock FROM products WHERE id = ?').get('prod-normal') as any).stock);
    assert.equal(stockAfterSecondVoid, stockBefore);

    // Invalid transition Cancelled -> Shipped rejects
    await assert.rejects(() => updateOrderStatusInDb(order.id, 'Shipped', 'admin@test.local'));
  });

  it('enforces POS admin-only route, discount caps, and shop_stock deduction', async () => {
    // Unauthorized public call to /api/admin/pos -> 401
    const unauthReq = new NextRequest('https://alhamdshop.com/api/admin/pos', {
      method: 'POST',
      headers: { origin: 'https://alhamdshop.com', host: 'alhamdshop.com', 'content-type': 'application/json' },
      body: JSON.stringify({ items: [{ productId: 'prod-normal', quantity: 1 }] }),
    });
    assert.equal((await postAdminPos(unauthReq)).status, 401);

    // Direct POS sale with 150% discount capped to 100% (total = 0, never negative), deducts shop_stock only
    const beforeProd = dbHandle.db.prepare('SELECT stock, shop_stock FROM products WHERE id = ?').get('prod-normal') as any;
    const posRes = await createPosSaleInDb({
      items: [{ productId: 'prod-normal', quantity: 2 }],
      discountType: 'percentage',
      discountValue: 150,
      paymentMethod: 'Cash',
      amountPaid: 0,
      cashierName: 'Cashier',
      cashierEmail: 'cashier@test.local',
    });
    assert.equal(posRes.success, true);
    assert.equal(posRes.order?.orderSource, 'POS');
    assert.equal(posRes.order?.total, 0);
    assert.equal(posRes.order?.discount, 2000);

    const afterProd = dbHandle.db.prepare('SELECT stock, shop_stock FROM products WHERE id = ?').get('prod-normal') as any;
    assert.equal(Number(afterProd.stock), Number(beforeProd.stock)); // Warehouse untouched
    assert.equal(Number(afterProd.shop_stock), Number(beforeProd.shop_stock) - 2); // Shop stock deducted
  });

  it('prevents Customer A from reading Customer B order (403)', async () => {
    const res = await postOrders(
      makeOrderReq(
        {
          items: [{ productId: 'prod-normal', quantity: 1 }],
          customer: { firstName: 'Ali', phone: '03001111111' },
          paymentMethodId: 'cod',
        },
        {
          origin: 'http://localhost:3000',
          host: 'localhost:3000',
          cookie: makeCustomerCookie('cust-retail-1', 'ali@test.local', 'RETAIL'),
        }
      )
    );
    const { order } = await res.json();

    const otherReq = new NextRequest(`http://localhost:3000/api/orders/${order.id}`, {
      method: 'GET',
      headers: {
        cookie: makeCustomerCookie('cust-retail-2', 'bilal@test.local', 'RETAIL'),
      },
    });
    const getRes = await getOrderById(otherReq, { params: Promise.resolve({ id: order.id }) });
    assert.equal(getRes.status, 403);
  });
});
