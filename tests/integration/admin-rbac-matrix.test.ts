import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { createLocalTestDb, seedSyntheticMoneyFixtures } from '../helpers/localTestDb';
import { createSignedSessionToken, COOKIE_NAME } from '../../lib/db/sessionToken';
import { GET as getDashboard } from '../../app/api/admin/dashboard/route';
import { GET as getProducts, POST as postProducts } from '../../app/api/admin/products/route';
import { POST as postBulkProducts } from '../../app/api/admin/products/bulk/route';
import { GET as getCustomers } from '../../app/api/admin/customers/route';
import { GET as getInquiries } from '../../app/api/admin/inquiries/route';
import { GET as getBillSettings, PUT as putBillSettings } from '../../app/api/admin/bill-settings/route';
import { GET as getSettings, POST as postSettings } from '../../app/api/admin/settings/route';
import { GET as getPaymentMethods, POST as postPaymentMethods } from '../../app/api/admin/payment-methods/route';
import { GET as getPromotions, POST as postPromotions } from '../../app/api/admin/promotions/route';
import { GET as getDeals, POST as postDeals } from '../../app/api/admin/deals/route';
import { GET as getShopBills, POST as postShopBills } from '../../app/api/admin/shop-bills/route';
import { POST as postPosVoid } from '../../app/api/admin/pos/void/route';
import { GET as getWholesale, POST as postWholesale } from '../../app/api/admin/wholesale/route';
import { POST as postLocations } from '../../app/api/admin/locations/route';
import { GET as getPublicProducts } from '../../app/api/products/route';

describe('Admin API RBAC Matrix & E2E Flows (Local Test DB)', () => {
  let dbHandle: ReturnType<typeof createLocalTestDb>;
  let ownerCookie: string;
  let cashierCookie: string;

  before(() => {
    process.env.SESSION_SECRET = 'test-rbac-matrix-secret-key-32-chars!';
    dbHandle = createLocalTestDb();
    seedSyntheticMoneyFixtures(dbHandle.db);

    dbHandle.db.exec(`
      INSERT OR REPLACE INTO staff_users (id, name, email, password_hash, salt, role, permissions, status, is_owner)
      VALUES
        ('staff-owner-1', 'Owner', 'owner@alhamd.test', 'h', 's', 'SUPER_ADMIN', '["*"]', 'active', 1),
        ('staff-cashier-1', 'Cashier', 'cashier@alhamd.test', 'h', 's', 'CASHIER', '["pos.view","pos.create_sale","orders.view"]', 'active', 0);
    `);

    ownerCookie = `${COOKIE_NAME}=${createSignedSessionToken({
      id: 'staff-owner-1',
      email: 'owner@alhamd.test',
      role: 'SUPER_ADMIN',
      isOwner: true,
      sessionVersion: 1,
    })}`;
    cashierCookie = `${COOKIE_NAME}=${createSignedSessionToken({
      id: 'staff-cashier-1',
      email: 'cashier@alhamd.test',
      role: 'CASHIER',
      permissions: ['pos.view', 'pos.create_sale', 'orders.view'],
      isOwner: false,
      sessionVersion: 1,
    })}`;
  });

  after(async () => {
    await dbHandle.pool.end();
  });

  function req(url: string, method = 'GET', cookie?: string, rawBody?: string) {
    const headers: Record<string, string> = {
      origin: 'http://localhost:3000',
    };
    if (cookie) headers.cookie = cookie;
    if (rawBody !== undefined) headers['content-type'] = 'application/json';
    return new NextRequest(`http://localhost:3000${url}`, {
      method,
      headers,
      body: rawBody,
    });
  }

  it('rejects unauthenticated requests with 401 across admin routes', async () => {
    const routes = [
      () => getDashboard(req('/api/admin/dashboard')),
      () => getProducts(req('/api/admin/products')),
      () => getCustomers(req('/api/admin/customers')),
      () => getInquiries(req('/api/admin/inquiries')),
      () => getBillSettings(req('/api/admin/bill-settings')),
      () => getSettings(req('/api/admin/settings')),
      () => getPaymentMethods(req('/api/admin/payment-methods')),
      () => getPromotions(req('/api/admin/promotions')),
      () => getDeals(req('/api/admin/deals')),
      () => getShopBills(req('/api/admin/shop-bills')),
      () => getWholesale(req('/api/admin/wholesale')),
      () => postPosVoid(req('/api/admin/pos/void', 'POST', undefined, '{}')),
    ];
    for (const call of routes) {
      const res = await call();
      assert.equal(res.status, 401);
    }
  });

  it('rejects CASHIER role with 403 on restricted admin endpoints', async () => {
    const restricted = [
      { name: 'POST /api/admin/products', fn: () => postProducts(req('/api/admin/products', 'POST', cashierCookie, '{"name":"X"}')) },
      { name: 'POST /api/admin/products/bulk', fn: () => postBulkProducts(req('/api/admin/products/bulk', 'POST', cashierCookie, '{}')) },
      { name: 'POST /api/admin/settings', fn: () => postSettings(req('/api/admin/settings', 'POST', cashierCookie, '{}')) },
      { name: 'POST /api/admin/locations', fn: () => postLocations(req('/api/admin/locations', 'POST', cashierCookie, '{}')) },
      { name: 'POST /api/admin/payment-methods', fn: () => postPaymentMethods(req('/api/admin/payment-methods', 'POST', cashierCookie, '{}')) },
      { name: 'POST /api/admin/pos/void', fn: () => postPosVoid(req('/api/admin/pos/void', 'POST', cashierCookie, '{}')) },
    ];
    for (const item of restricted) {
      const res = await item.fn();
      assert.equal(res.status, 403, `${item.name} should return 403 for CASHIER, got ${res.status}`);
    }
  });

  it('returns 400 (never 500) on malformed JSON on mutating admin routes', async () => {
    const malformed = [
      { name: 'POST /api/admin/products', fn: () => postProducts(req('/api/admin/products', 'POST', ownerCookie, '{bad-json')) },
      { name: 'POST /api/admin/products/bulk', fn: () => postBulkProducts(req('/api/admin/products/bulk', 'POST', ownerCookie, '{bad-json')) },
      { name: 'PUT /api/admin/bill-settings', fn: () => putBillSettings(req('/api/admin/bill-settings', 'PUT', ownerCookie, '{bad-json')) },
      { name: 'POST /api/admin/settings', fn: () => postSettings(req('/api/admin/settings', 'POST', ownerCookie, '{bad-json')) },
      { name: 'POST /api/admin/promotions', fn: () => postPromotions(req('/api/admin/promotions', 'POST', ownerCookie, '{bad-json')) },
      { name: 'POST /api/admin/deals', fn: () => postDeals(req('/api/admin/deals', 'POST', ownerCookie, '{bad-json')) },
      { name: 'POST /api/admin/shop-bills', fn: () => postShopBills(req('/api/admin/shop-bills', 'POST', ownerCookie, '{bad-json')) },
      { name: 'POST /api/admin/wholesale', fn: () => postWholesale(req('/api/admin/wholesale', 'POST', ownerCookie, '{bad-json')) },
    ];
    for (const item of malformed) {
      const res = await item.fn();
      assert.ok(res.status >= 400 && res.status < 500, `${item.name} returned ${res.status} on malformed JSON`);
    }
  });

  it('never leaks wholesalePrice or superWholesalePrice on public /api/products', async () => {
    const res = await getPublicProducts(req('/api/products'));
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.ok(Array.isArray(json.products) && json.products.length > 0);
    for (const p of json.products) {
      assert.equal(p.wholesalePrice, undefined);
      assert.equal(p.superWholesalePrice, undefined);
    }
  });
});

