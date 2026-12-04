import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { createLocalTestDb, seedSyntheticMoneyFixtures } from '../helpers/localTestDb';
import { getAdminProductsPaginatedFromDb } from '../../lib/db/repositories/products';
import { createOrderInDb } from '../../lib/db/repositories/orders';
import {
  GET as getAdminMedia,
  DELETE as deleteAdminMedia,
  PUT as putAdminMedia,
  PATCH as patchAdminMedia,
} from '../../app/api/admin/media/route';
import { createSignedSessionToken } from '../../lib/db/sessionToken';

describe('Follow-up Items 3, 5, 8 Integration (Local Test DB)', () => {
  let dbHandle: ReturnType<typeof createLocalTestDb>;

  before(() => {
    process.env.SESSION_SECRET = 'test-followup-secret-key-32chars-long!!';
    dbHandle = createLocalTestDb();
    seedSyntheticMoneyFixtures(dbHandle.db);
  });

  after(async () => {
    await dbHandle.pool.end();
  });

  it('Item 3: a product created today can be searched and picked from the database', async () => {
    const todayId = `prod-today-${Date.now()}`;
    const todayName = 'Today Created GaN 100W Adapter';
    dbHandle.db
      .prepare(
        `INSERT INTO products (id, name, slug, sku, description, price, stock, shop_stock, status, category, category_slug, brand, created_at)
         VALUES (?, ?, ?, ?, 'Test description', ?, ?, ?, 'active', 'Chargers', 'chargers', 'Al Hamd', datetime('now'))`
      )
      .run(todayId, todayName, `today-gan-100w-${Date.now()}`, 'SKU-TODAY-100', 4500, 10, 5);

    const res = await getAdminProductsPaginatedFromDb({
      search: 'Today Created GaN 100W',
      page: 1,
      limit: 25,
    });
    assert.ok(res.total >= 1);
    assert.ok(res.products.some((p) => p.id === todayId && p.name === todayName));
  });

  it('Item 5: /api/admin/media blocks traversal and disables DELETE/PUT/PATCH', async () => {
    dbHandle.db
      .prepare(
        `INSERT OR REPLACE INTO staff_users (id, name, email, password_hash, salt, role, permissions, status, is_owner)
         VALUES ('staff-owner-1', 'Test Owner', 'owner@alhamd.test', 'hash', 'salt', 'SUPER_ADMIN', '["*"]', 'active', 1)`
      )
      .run();

    const adminToken = createSignedSessionToken({
      id: 'staff-owner-1',
      email: 'owner@alhamd.test',
      role: 'SUPER_ADMIN',
      permissions: ['*'],
      sessionVersion: 1,
    });

    const travReq = new NextRequest('http://localhost:3000/api/admin/media?folder=../_security_backups', {
      headers: { cookie: `alhamd_admin_session=${adminToken}` },
    });
    const travRes = await getAdminMedia(travReq);
    assert.equal(travRes.status, 400);

    const delRes = await deleteAdminMedia();
    assert.equal(delRes.status, 405);
    const putRes = await putAdminMedia();
    assert.equal(putRes.status, 405);
    const patchRes = await patchAdminMedia();
    assert.equal(patchRes.status, 405);
  });

  it('Item 8: zero-stock active product order succeeds and keeps stock at 0; inactive product is rejected', async () => {
    dbHandle.db
      .prepare(
        `INSERT INTO products (id, name, slug, sku, description, price, stock, shop_stock, status, category, category_slug, brand)
         VALUES ('prod-zero-stock', 'Zero Stock Cable', 'zero-stock-cable', 'SKU-ZERO-1', 'Zero stock test', 800, 0, 0, 'active', 'Cables', 'cables', 'Al Hamd')`
      )
      .run();
    dbHandle.db
      .prepare(
        `INSERT INTO products (id, name, slug, sku, description, price, stock, shop_stock, status, category, category_slug, brand)
         VALUES ('prod-inactive-1', 'Hidden Old Case', 'hidden-old-case', 'SKU-HIDE-1', 'Hidden test', 600, 15, 5, 'inactive', 'Cases', 'cases', 'Al Hamd')`
      )
      .run();

    const orderResult = await createOrderInDb({
      items: [{ productId: 'prod-zero-stock', productName: 'Zero Stock Cable', slug: 'zero-stock-cable', sku: 'SKU-ZERO-1', image: '/placeholder.png', quantity: 2, price: 800, total: 1600 }],
      customer: { firstName: 'Zero', lastName: 'Buyer', phone: '03001112233', email: 'zero@test.local' },
      paymentMethodId: 'cod',
      paymentMethod: 'Cash on Delivery',
      deliveryMethod: 'standard',
      paymentStatus: 'Pending',
      status: 'Pending',
      shippingAddress: { street: 'Test St', city: 'Lahore', postalCode: '54000', country: 'Pakistan' },
      subtotal: 1600,
      discount: 0,
      shipping: 0,
      tax: 0,
      total: 1600,
      currency: 'PKR',
      orderType: 'online',
      orderSource: 'ONLINE',
    });

    assert.ok(orderResult.id);
    const row = dbHandle.db.prepare('SELECT stock FROM products WHERE id = ?').get('prod-zero-stock') as { stock: number };
    assert.equal(row.stock, 0, 'Stock must remain at 0 and not go below 0');

    await assert.rejects(
      () =>
        createOrderInDb({
          items: [{ productId: 'prod-inactive-1', productName: 'Hidden Old Case', slug: 'hidden-old-case', sku: 'SKU-HIDE-1', image: '/placeholder.png', quantity: 1, price: 600, total: 600 }],
          customer: { firstName: 'Hidden', lastName: 'Buyer', phone: '03001112244', email: 'hidden@test.local' },
          paymentMethodId: 'cod',
          paymentMethod: 'Cash on Delivery',
      deliveryMethod: 'standard',
          paymentStatus: 'Pending',
          status: 'Pending',
          shippingAddress: { street: 'Test St', city: 'Lahore', postalCode: '54000', country: 'Pakistan' },
          subtotal: 600,
          discount: 0,
          shipping: 0,
          tax: 0,
          total: 600,
          currency: 'PKR',
          orderType: 'online',
          orderSource: 'ONLINE',
        }),
      /unavailable|inactive|not found/i
    );
  });
});
