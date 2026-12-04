import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { createLocalTestDb, seedSyntheticMoneyFixtures } from '../helpers/localTestDb';
import { POST as postOrders } from '../../app/api/orders/route';
import { getPakistanYear } from '../../lib/time/pakistanTime';

// Local in-memory SQLite test DB with fake data only.
describe('Order number allocation vs existing orders (Local Test DB)', () => {
  let dbHandle: ReturnType<typeof createLocalTestDb>;
  const year = getPakistanYear();
  let ip = 50;

  before(() => {
    process.env.SESSION_SECRET = 'test-order-sequences-secret-32chars!!';
    dbHandle = createLocalTestDb();
    seedSyntheticMoneyFixtures(dbHandle.db);
  });

  after(async () => {
    await dbHandle.pool.end();
  });

  function placeOrder(extra: Record<string, unknown> = {}) {
    ip++;
    return postOrders(
      new NextRequest('http://localhost:3000/api/orders', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-forwarded-for': `10.20.0.${ip}` },
        body: JSON.stringify({
          items: [{ productId: 'prod-bulk', quantity: 1 }],
          customer: { firstName: 'Seq', phone: `0300555${String(ip).padStart(4, '0')}` },
          paymentMethodId: 'cod',
          ...extra,
        }),
      })
    );
  }

  function insertFakeOrder(n: number) {
    const seq = String(n).padStart(6, '0');
    dbHandle.db
      .prepare(
        `INSERT INTO orders (id, invoice_number, order_type, customer_type, customer_first_name, customer_phone, total, status, payment_status, order_source, created_at)
         VALUES (?, ?, 'online', 'RETAIL', 'Fake', '03000000000', 100, 'Pending', 'Pending', 'ONLINE', datetime('now'))`
      )
      .run(`ORD-${year}-${seq}`, `INV-${year}-${seq}`);
  }

  it('initialises a missing sequence row from the highest existing order number', async () => {
    dbHandle.db.exec(`DELETE FROM order_sequences`); // test DB only
    insertFakeOrder(1);
    insertFakeOrder(2);

    const res = await placeOrder();
    assert.equal(res.status, 201);
    const { order } = await res.json();
    assert.equal(order.id, `ORD-${year}-000003`);
    assert.equal(order.invoiceNumber, `INV-${year}-000003`);

    const row = dbHandle.db.prepare('SELECT last_val FROM order_sequences WHERE seq_key = ?').get(`ORD-${year}`) as any;
    assert.equal(Number(row.last_val), 3);
  });

  it('lifts a sequence row that is behind existing data instead of reusing a number', async () => {
    insertFakeOrder(10);
    dbHandle.db.prepare('UPDATE order_sequences SET last_val = 1 WHERE seq_key IN (?, ?)').run(`ORD-${year}`, `INV-${year}`);

    const res = await placeOrder();
    assert.equal(res.status, 201);
    const { order } = await res.json();
    assert.equal(order.id, `ORD-${year}-000011`);
    assert.equal(order.invoiceNumber, `INV-${year}-000011`);
  });

  it('ignores a client-supplied order id / invoice number', async () => {
    const res = await placeOrder({ id: `ORD-${year}-000001`, invoiceNumber: `INV-${year}-000001` });
    assert.equal(res.status, 201);
    const { order } = await res.json();
    assert.equal(order.id, `ORD-${year}-000012`);
    assert.equal(order.invoiceNumber, `INV-${year}-000012`);
  });
});
