import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { NextRequest } from 'next/server';
import { createLocalTestDb, seedSyntheticMoneyFixtures } from '../helpers/localTestDb';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'alhamd-carousel-'));
process.env.DATA_DIR = TMP;
process.env.SESSION_SECRET = 'test-home-carousel-secret-32chars!';

describe('Home Carousel API, auto-pick DB query, manual order & cache invalidation (Local Test DB)', () => {
  let dbHandle: ReturnType<typeof createLocalTestDb>;
  let ownerCookie = '';

  before(async () => {
    dbHandle = createLocalTestDb();
    seedSyntheticMoneyFixtures(dbHandle.db);

    dbHandle.db.exec(`
      INSERT OR REPLACE INTO staff_users (id, name, email, password_hash, salt, role, permissions, status, is_owner)
      VALUES ('staff-owner-car', 'Owner', 'owner@car.test', 'h', 's', 'SUPER_ADMIN', '["*"]', 'active', 1);

      -- Seed 7 active products + 1 inactive product with controlled created_at
      DELETE FROM order_items;
      DELETE FROM orders;
      DELETE FROM products;

      INSERT INTO products (id, slug, sku, name, description, category_slug, category, brand, price, stock, status, is_active, created_at) VALUES
        ('car-7d-1', 'car-7d-1', 'SKU-C1', '7D Top Charger', 'Test', 'chargers', 'Chargers', 'Anker', 2500, 10, 'active', 1, '2026-01-01 00:00:00'),
        ('car-7d-2', 'car-7d-2', 'SKU-C2', '7D Second Cable', 'Test', 'cables', 'Cables', 'Baseus', 900, 10, 'active', 1, '2026-01-02 00:00:00'),
        ('car-30d-1', 'car-30d-1', 'SKU-C3', '30D Power Bank', 'Test', 'power-banks', 'Power Banks', 'Anker', 4500, 10, 'active', 1, '2026-01-03 00:00:00'),
        ('car-inactive', 'car-inactive', 'SKU-C4', 'Inactive Best Seller', 'Test', 'audio', 'Audio', 'Audionic', 3000, 10, 'inactive', 0, '2026-12-17 00:00:00'),
        ('car-new-1', 'car-new-1', 'SKU-C5', 'Newest Earbuds', 'Test', 'audio', 'Audio', 'Audionic', 3200, 10, 'active', 1, '2026-12-18 01:00:00'),
        ('car-new-2', 'car-new-2', 'SKU-C6', 'Second Newest Case', 'Test', 'cases', 'Cases', 'UGREEN', 1100, 10, 'active', 1, '2026-12-17 01:00:00'),
        ('car-new-3', 'car-new-3', 'SKU-C7', 'Third Newest Glass', 'Test', 'protectors', 'Protectors', 'UGREEN', 500, 10, 'active', 1, '2026-12-16 01:00:00'),
        ('car-old', 'car-old', 'SKU-C8', 'Old Unsold Adapter', 'Test', 'chargers', 'Chargers', 'Anker', 800, 10, 'active', 1, '2025-01-01 00:00:00');
    `);

    const nowMs = Date.now();
    const fmt = (ms: number) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
    const twoDaysAgo = fmt(nowMs - 2 * 86400_000);
    const fifteenDaysAgo = fmt(nowMs - 15 * 86400_000);

    // Real 7-day order
    dbHandle.db.exec(`
      INSERT INTO orders (id, invoice_number, order_type, customer_type, customer_first_name, customer_last_name, customer_phone, subtotal, total, status, payment_status, order_source, created_at)
      VALUES
        ('ORD-CAR-1', 'INV-CAR-1', 'online', 'RETAIL', 'Ali', 'Khan', '03001111111', 5000, 5000, 'Delivered', 'Paid', 'ONLINE', '${twoDaysAgo}'),
        ('ORD-CAR-CANCEL', 'INV-CAR-2', 'online', 'RETAIL', 'Bot', 'User', '03002222222', 9000, 9000, 'Cancelled', 'Pending', 'ONLINE', '${twoDaysAgo}'),
        ('ORD-CAR-30D', 'INV-CAR-3', 'online', 'RETAIL', 'Sara', 'Bibi', '03003333333', 4500, 4500, 'Shipped', 'Paid', 'ONLINE', '${fifteenDaysAgo}');

      INSERT INTO order_items (id, order_id, product_id, product_name, sku, quantity, price, total) VALUES
        ('oi-1', 'ORD-CAR-1', 'car-7d-1', '7D Top Charger', 'SKU-C1', 6, 2500, 15000),
        ('oi-2', 'ORD-CAR-1', 'car-7d-2', '7D Second Cable', 'SKU-C2', 2, 900, 1800),
        ('oi-3', 'ORD-CAR-1', 'car-inactive', 'Inactive Best Seller', 'SKU-C4', 50, 3000, 150000),
        ('oi-4', 'ORD-CAR-CANCEL', 'car-old', 'Old Unsold Adapter', 'SKU-C8', 99, 800, 79200),
        ('oi-5', 'ORD-CAR-30D', 'car-30d-1', '30D Power Bank', 'SKU-C3', 4, 4500, 18000);
    `);

    const { createSignedSessionToken, COOKIE_NAME } = await import('../../lib/db/sessionToken');
    ownerCookie = `${COOKIE_NAME}=${createSignedSessionToken({
      id: 'staff-owner-car',
      email: 'owner@car.test',
      role: 'SUPER_ADMIN',
      isOwner: true,
      sessionVersion: 1,
    } as any)}`;
  });

  after(async () => {
    await dbHandle.pool.end();
    fs.rmSync(TMP, { recursive: true, force: true });
  });

  it('auto-picks 7d real sales -> 30d sales -> newest active, then updates immediately on manual admin save', async () => {
    const { invalidateHomeCarouselCache } = await import('../../lib/db/homeCarousel');
    const { GET: getPublicCarousel } = await import('../../app/api/home-carousel/route');
    const { POST: saveAdminCarousel } = await import('../../app/api/admin/home-carousel/route');

    invalidateHomeCarouselCache();

    // 1. Default Automatic mode (count 8, only 7 active products exist)
    const pubRes1 = await getPublicCarousel(new NextRequest('http://localhost:3000/api/home-carousel'));
    assert.equal(pubRes1.status, 200);
    const pub1 = await pubRes1.json();
    assert.equal(pub1.success, true);
    assert.equal(pub1.heading, 'Weekly Best Sellers');
    assert.equal(pub1.mode, 'automatic');
    assert.deepEqual(
      pub1.products.map((p: any) => p.id),
      ['car-7d-1', 'car-7d-2', 'car-30d-1', 'car-new-1', 'car-new-2', 'car-new-3', 'car-old']
    );
    // Inactive product must never appear
    assert.ok(!pub1.products.some((p: any) => p.id === 'car-inactive'));

    // 2. Admin saves Manual mode with custom order (including an inactive ID that must be skipped)
    const saveRes = await saveAdminCarousel(
      new NextRequest('http://localhost:3000/api/admin/home-carousel', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:3000',
          host: 'localhost:3000',
          cookie: ownerCookie,
        },
        body: JSON.stringify({
          mode: 'manual',
          count: 6,
          heading: 'Featured Picks',
          productIds: ['car-new-3', 'car-inactive', 'car-7d-2', 'car-old', 'car-7d-1', 'car-30d-1', 'car-new-1'],
        }),
      })
    );
    assert.equal(saveRes.status, 200);
    const saveBody = await saveRes.json();
    assert.equal(saveBody.success, true);

    // 3. Public endpoint immediately reflects the new manual order (5-minute cache was cleared on save)
    const pubRes2 = await getPublicCarousel(new NextRequest('http://localhost:3000/api/home-carousel'));
    assert.equal(pubRes2.status, 200);
    const pub2 = await pubRes2.json();
    assert.equal(pub2.mode, 'manual');
    assert.equal(pub2.heading, 'Featured Picks');
    assert.deepEqual(
      pub2.products.map((p: any) => p.id),
      ['car-new-3', 'car-7d-2', 'car-old', 'car-7d-1', 'car-30d-1', 'car-new-1']
    );
  });
});
