import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { createLocalTestDb, seedSyntheticMoneyFixtures } from '../helpers/localTestDb';
import { GET as getDashboard } from '../../app/api/admin/dashboard/route';
import { GET as getAdminProducts } from '../../app/api/admin/products/route';
import { GET as getOrders } from '../../app/api/orders/route';
import { GET as getAdminCustomers } from '../../app/api/admin/customers/route';
import { GET as getAdminInquiries } from '../../app/api/admin/inquiries/route';
import { createSignedSessionToken, COOKIE_NAME } from '../../lib/db/sessionToken';

describe('Admin Dashboard Consistency with List Endpoints (Local Test DB)', () => {
  let dbHandle: ReturnType<typeof createLocalTestDb>;
  let adminCookie: string;

  before(() => {
    process.env.SESSION_SECRET = 'test-dashboard-secret-key-32-chars!!';
    dbHandle = createLocalTestDb();
    seedSyntheticMoneyFixtures(dbHandle.db);

    // Ensure staff_users exists and has matching owner row for getAdminSessionAsync
    dbHandle.db.exec(`
      INSERT OR REPLACE INTO staff_users (id, name, email, password_hash, salt, role, permissions, status, is_owner)
      VALUES ('staff-owner-1', 'Owner', 'owner@alhamd.test', 'hash', 'salt', 'SUPER_ADMIN', '[]', 'active', 1);
    `);

    // Add an inactive out-of-stock product, an active low-stock product, and an active out-of-stock product
    dbHandle.db.exec(`
      INSERT INTO products (id, slug, name, description, price, category, category_slug, brand, sku, stock, low_stock_threshold, status, is_active)
      VALUES
        ('prod-low-1', 'low-stock-cable', 'Low Stock Cable', 'desc', 500, 'Cables', 'cables', 'Al-Hamd', 'SKU-LOW-1', 3, 5, 'active', 1),
        ('prod-out-1', 'out-stock-cable', 'Out Stock Cable', 'desc', 500, 'Cables', 'cables', 'Al-Hamd', 'SKU-OUT-1', 0, 5, 'active', 1),
        ('prod-inact-1', 'inactive-item', 'Inactive Item', 'desc', 500, 'Cables', 'cables', 'Al-Hamd', 'SKU-INACT-1', 0, 5, 'inactive', 0);
    `);

    // Add 1 Pending order, 1 Delivered order, 1 Cancelled order (including guest phone)
    dbHandle.db.exec(`
      INSERT INTO orders (id, invoice_number, order_type, customer_type, customer_id, customer_first_name, customer_email, customer_phone, total, status, payment_status, order_source, created_at)
      VALUES
        ('ORD-2026-000010', 'INV-2026-000010', 'online', 'RETAIL', NULL, 'Guest', 'guest1@example.com', '03001112233', 1500, 'Pending', 'Pending', 'ONLINE', datetime('now')),
        ('ORD-2026-000011', 'INV-2026-000011', 'walk_in', 'RETAIL', NULL, 'WalkIn', NULL, '03009998877', 2500, 'Delivered', 'Paid', 'POS', datetime('now')),
        ('ORD-2026-000012', 'INV-2026-000012', 'online', 'RETAIL', NULL, 'Cancelled', NULL, '03001112233', 9999, 'Cancelled', 'Pending', 'ONLINE', datetime('now'));

      INSERT INTO order_items (order_id, product_id, product_name, sku, price, quantity, total)
      VALUES
        ('ORD-2026-000010', 'prod-low-1', 'Low Stock Cable', 'SKU-LOW-1', 500, 3, 1500),
        ('ORD-2026-000011', 'prod-low-1', 'Low Stock Cable', 'SKU-LOW-1', 500, 5, 2500),
        ('ORD-2026-000012', 'prod-out-1', 'Out Stock Cable', 'SKU-OUT-1', 9999, 1, 9999);
    `);

    const token = createSignedSessionToken({
      id: 'staff-owner-1',
      email: 'owner@alhamd.test',
      role: 'SUPER_ADMIN',
      isOwner: true,
      sessionVersion: 1,
    });
    adminCookie = `${COOKIE_NAME}=${token}`;
  });

  after(async () => {
    await dbHandle.pool.end();
  });

  function makeAdminGet(path: string) {
    return new NextRequest(`http://localhost:3000${path}`, {
      method: 'GET',
      headers: { cookie: adminCookie },
    });
  }

  it('rejects unauthenticated GET /api/admin/dashboard with 401', async () => {
    const res = await getDashboard(new NextRequest('http://localhost:3000/api/admin/dashboard'));
    assert.equal(res.status, 401);
  });

  it('matches products, orders, inventory, customers, and inquiries list endpoints', async () => {
    const dashRes = await getDashboard(makeAdminGet('/api/admin/dashboard?refresh=1'));
    assert.equal(dashRes.status, 200);
    assert.equal(dashRes.headers.get('cache-control'), 'no-store');
    const dashJson = await dashRes.json();
    assert.equal(dashJson.success, true);
    const s = dashJson.summary;

    // 1. Products match /api/admin/products
    const prodRes = await getAdminProducts(makeAdminGet('/api/admin/products?paginated=true&export=true'));
    const prodJson = await prodRes.json();
    assert.equal(prodRes.status, 200);
    const allProds = prodJson.products as any[];
    const activeProds = allProds.filter((p) => p.status === 'active' && p.isActive !== false);
    assert.equal(s.products.data.totalCount, allProds.length);
    assert.equal(s.products.data.activeCount, activeProds.length);

    // 2. Inventory low/out of stock match active products from /api/admin/products
    const expectedLow = activeProds.filter((p) => p.stock > 0 && p.stock <= (p.lowStockThreshold ?? 5)).length;
    const expectedOut = activeProds.filter((p) => p.stock <= 0).length;
    assert.equal(s.inventory.data.warehouseLowStock, expectedLow);
    assert.equal(s.inventory.data.warehouseOutOfStock, expectedOut);

    // 3. Orders match /api/orders and sales exclude Cancelled (9999)
    const ordRes = await getOrders(makeAdminGet('/api/orders'));
    const ordJson = await ordRes.json();
    assert.equal(ordRes.status, 200);
    assert.equal(s.orders.data.total, ordJson.count);

    const pendRes = await getOrders(makeAdminGet('/api/orders?status=Pending'));
    const pendJson = await pendRes.json();
    assert.equal(s.orders.data.pending, pendJson.count);
    assert.equal(s.orders.data.cancelled, 1);
    assert.equal(s.sales.data.lifetimeTotal, 4000); // 1500 + 2500, excludes 9999 Cancelled
    assert.equal(s.sales.data.onlineTotal, 1500);
    assert.equal(s.sales.data.posTotal, 2500);
    assert.equal(s.topSelling.data.items[0].productId, 'prod-low-1');
    assert.equal(s.topSelling.data.items[0].units, 8);

    // 4. Customers match /api/admin/customers
    const custRes = await getAdminCustomers(makeAdminGet('/api/admin/customers'));
    const custJson = await custRes.json();
    assert.equal(custRes.status, 200);
    assert.equal(s.customers.data.registeredCount, custJson.total);
    assert.equal(s.customers.data.guestPhoneCount, custJson.guestPhoneCount);
    assert.equal(s.customers.data.guestPhoneCount, 2); // 03001112233 and 03009998877

    // 5. Inquiries match /api/admin/inquiries
    const inqRes = await getAdminInquiries(makeAdminGet('/api/admin/inquiries'));
    const inqJson = await inqRes.json();
    assert.equal(inqRes.status, 200);
    assert.equal(s.inquiries.ok, true);
    assert.equal(s.inquiries.data.total, inqJson.total);
  });
});

