import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { createLocalTestDb, seedSyntheticMoneyFixtures } from '../helpers/localTestDb';
import { createSignedSessionToken, COOKIE_NAME } from '../../lib/db/sessionToken';
import { GET as getPricingCheck } from '../../app/api/admin/pricing-check/route';
import { PATCH as patchStaff } from '../../app/api/admin/staff/route';

describe('Pricing Check API & Permission Enforcement (Local Test DB)', () => {
  let dbHandle: ReturnType<typeof createLocalTestDb>;
  let ownerCookie: string;
  let limitedSuperCookie: string;

  before(() => {
    process.env.SESSION_SECRET = 'test-pricing-check-secret-key-32-chars!';
    dbHandle = createLocalTestDb();
    seedSyntheticMoneyFixtures(dbHandle.db);

    dbHandle.db.exec(`
      DELETE FROM staff_users;
      INSERT INTO staff_users (id, name, email, password_hash, salt, role, permissions, status, is_owner, created_at)
      VALUES
        ('staff-owner-1', 'Original Owner', 'owner@alhamd.test', 'h', 's', 'SUPER_ADMIN', '["*"]', 'active', 1, '2026-01-01 00:00:00'),
        ('staff-client-super', 'Client Super', 'client@alhamd.test', 'h', 's', 'SUPER_ADMIN', '["dashboard.view","products.view"]', 'active', 0, '2026-06-01 00:00:00');
    `);

    // Add test products covering:
    // 1. Model-only pricing + model image fallback
    // 2. Equal/higher wholesale & super-wholesale prices + product_media image (should have 0 warnings)
    // 3. Missing retail price (price = 0) + no image (should appear under missing_retail & have image: null)
    dbHandle.db.exec(`
      INSERT INTO products (id, slug, name, description, price, wholesale_price, super_wholesale_price, category, category_slug, brand, stock, status, is_active, enable_model_selection, specifications, features, tags)
      VALUES
        ('prod-model-only', 'model-only-item', 'Model Only Priced', 'Desc', 0, NULL, NULL, 'Adapters', 'adapters', 'Al-Hamd', 10, 'active', 1, 1, '""', '[]', '[]'),
        ('prod-higher-tiers', 'higher-tiers-item', 'Higher Tiers Item', 'Desc', 500, 600, 650, 'Data Cables', 'data-cable', 'Al-Hamd', 10, 'active', 1, 0, '""', '[]', '[]'),
        ('prod-missing-retail', 'missing-retail-item', 'Missing Retail Item', 'Desc', 0, 400, NULL, 'Data Cables', 'data-cable', 'Al-Hamd', 10, 'active', 1, 0, '""', '[]', '[]');
      INSERT INTO product_models (id, product_id, name, price, wholesale_price, super_wholesale_price, stock, is_active, images)
      VALUES
        ('mod-1', 'prod-model-only', '20W', 1500, 1100, 950, 10, 1, '["/uploads/products/model-20w.webp"]');
      INSERT INTO product_media (id, product_id, media_type, url, sort_order)
      VALUES
        ('med-1', 'prod-higher-tiers', 'image', '/uploads/products/cable-main.jpg', 0);
    `);

    ownerCookie = `${COOKIE_NAME}=${createSignedSessionToken({
      id: 'staff-owner-1',
      email: 'owner@alhamd.test',
      role: 'SUPER_ADMIN',
      isOwner: true,
      sessionVersion: 1,
    })}`;
    limitedSuperCookie = `${COOKIE_NAME}=${createSignedSessionToken({
      id: 'staff-client-super',
      email: 'client@alhamd.test',
      role: 'SUPER_ADMIN',
      permissions: ['dashboard.view', 'products.view'],
      isOwner: false,
      sessionVersion: 1,
    })}`;
  });

  after(async () => {
    await dbHandle.pool.end();
  });

  function req(url: string, method = 'GET', cookie?: string, bodyObj?: unknown) {
    const headers: Record<string, string> = { origin: 'http://localhost:3000' };
    if (cookie) headers.cookie = cookie;
    let body: string | undefined;
    if (bodyObj !== undefined) {
      headers['content-type'] = 'application/json';
      body = JSON.stringify(bodyObj);
    }
    return new NextRequest(`http://localhost:3000${url}`, { method, headers, body });
  }

  it('returns 401 when unauthenticated and 403 when pricing.check is off for non-owner SUPER_ADMIN', async () => {
    const unauth = await getPricingCheck(req('/api/admin/pricing-check'));
    assert.equal(unauth.status, 401);

    const forbidden = await getPricingCheck(req('/api/admin/pricing-check', 'GET', limitedSuperCookie));
    assert.equal(forbidden.status, 403);
  });

  it('returns accurate product/model counts, missing-only warnings, images from product_media/models, missing_retail filter, and summaryOnly', async () => {
    const res = await getPricingCheck(req('/api/admin/pricing-check?filter=all', 'GET', ownerCookie));
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.equal(json.success, true);
    assert.ok(json.summary.totalActive >= 3);
    assert.ok(json.summary.missingRetail >= 1);

    // Model-only priced product gets retail/wholesale/super-wholesale + image from model
    const modelRow = json.items.find((i: any) => i.id === 'prod-model-only');
    assert.ok(modelRow);
    assert.equal(modelRow.retailPrice, 1500);
    assert.equal(modelRow.retailSource, 'model');
    assert.equal(modelRow.wholesalePrice, 1100);
    assert.equal(modelRow.wholesaleSource, 'model');
    assert.equal(modelRow.superWholesalePrice, 950);
    assert.equal(modelRow.superWholesaleSource, 'model');
    assert.equal(modelRow.image, '/uploads/products/model-20w.webp');
    assert.equal(modelRow.warnings.length, 0);

    // Higher wholesale/super-wholesale prices are allowed (zero warnings) & product_media image is returned
    const higherRow = json.items.find((i: any) => i.id === 'prod-higher-tiers');
    assert.ok(higherRow);
    assert.equal(higherRow.warnings.length, 0);
    assert.equal(higherRow.image, '/uploads/products/cable-main.jpg');

    // Missing retail product reports only missing tiers & null image when truly absent
    const missingRetailRow = json.items.find((i: any) => i.id === 'prod-missing-retail');
    assert.ok(missingRetailRow);
    assert.equal(missingRetailRow.hasRetail, false);
    assert.equal(missingRetailRow.image, null);
    assert.deepEqual(
      missingRetailRow.warnings.map((w: any) => w.label),
      ['Missing: Retail', 'Missing: Super-Wholesale']
    );

    // missing_retail filter returns missing-retail products
    const missingRetailRes = await getPricingCheck(
      req('/api/admin/pricing-check?filter=missing_retail', 'GET', ownerCookie)
    );
    assert.equal(missingRetailRes.status, 200);
    const missingRetailJson = await missingRetailRes.json();
    assert.ok(missingRetailJson.items.some((i: any) => i.id === 'prod-missing-retail'));
    assert.ok(!missingRetailJson.items.some((i: any) => i.id === 'prod-higher-tiers'));

    const summaryRes = await getPricingCheck(req('/api/admin/pricing-check?summaryOnly=1', 'GET', ownerCookie));
    assert.equal(summaryRes.status, 200);
    const summaryJson = await summaryRes.json();
    assert.equal(summaryJson.items.length, 0);
    assert.equal(summaryJson.summary.totalActive, json.summary.totalActive);
    assert.equal(summaryJson.summary.missingRetail, json.summary.missingRetail);
  });

  it('immediately unlocks /api/admin/pricing-check without logout when owner enables pricing.check checkbox', async () => {
    const patchRes = await patchStaff(
      req('/api/admin/staff', 'PATCH', ownerCookie, {
        id: 'staff-client-super',
        permissions: ['dashboard.view', 'products.view', 'pricing.check'],
      })
    );
    assert.equal(patchRes.status, 200);

    // Same existing cookie now gets 200 without re-login
    const unlockedRes = await getPricingCheck(req('/api/admin/pricing-check', 'GET', limitedSuperCookie));
    assert.equal(unlockedRes.status, 200);
  });
});
