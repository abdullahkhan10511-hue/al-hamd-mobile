import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateProductPricing,
  evaluatePricingCheck,
  PricingCheckProductInput,
} from '../../lib/billing/pricingCheck';
import {
  ALL_PERMISSIONS,
  ROLE_DEFAULT_PERMISSIONS,
  getRequiredPermissionsForAdminRoute,
} from '../../lib/constants/permissions';
import { canAccessAdminRoute, hasStaffPermission } from '../../lib/permissions';

describe('Pricing Check logic (unit)', () => {
  it('resolves product vs model prices using tierPrice.ts rules (model takes precedence, <=0 counts as unset)', () => {
    const prodOnly = evaluateProductPricing({
      id: 'p1',
      name: 'Cable 1m',
      category: 'Data Cables',
      price: 500,
      wholesalePrice: 350,
      superWholesalePrice: 300,
      status: 'active',
    });
    assert.equal(prodOnly.retailPrice, 500);
    assert.equal(prodOnly.retailSource, 'product');
    assert.equal(prodOnly.wholesalePrice, 350);
    assert.equal(prodOnly.wholesaleSource, 'product');
    assert.equal(prodOnly.superWholesalePrice, 300);
    assert.equal(prodOnly.superWholesaleSource, 'product');
    assert.equal(prodOnly.hasWholesale, true);
    assert.equal(prodOnly.hasSuperWholesale, true);
    assert.equal(prodOnly.warnings.length, 0);

    // Model-level prices override product-level and count the product as priced even when product fields are null/0
    const modelPriced = evaluateProductPricing({
      id: 'p2',
      name: 'Fast Charger',
      category: 'Adapters',
      price: 1000,
      wholesalePrice: 0,
      superWholesalePrice: null,
      status: 'active',
      models: [
        { name: '20W', price: 1200, wholesalePrice: 800, superWholesalePrice: 700, isActive: true },
        { name: '30W', price: 1500, wholesalePrice: 1000, superWholesalePrice: 900, isActive: true },
        { name: 'Inactive', price: 50, wholesalePrice: 10, superWholesalePrice: 5, isActive: false },
      ],
    });
    assert.equal(modelPriced.retailPrice, 1200);
    assert.equal(modelPriced.retailSource, 'model');
    assert.equal(modelPriced.wholesalePrice, 800);
    assert.equal(modelPriced.wholesaleSource, 'model');
    assert.equal(modelPriced.superWholesalePrice, 700);
    assert.equal(modelPriced.superWholesaleSource, 'model');
    assert.equal(modelPriced.hasWholesale, true);
    assert.equal(modelPriced.hasSuperWholesale, true);
    assert.equal(modelPriced.warnings.length, 0);
  });

  it('flags all 3 warnings: price_zero, wholesale_gte_retail, super_gte_wholesale (product & model)', () => {
    const zeroPrice = evaluateProductPricing({
      id: 'p-zero',
      name: 'Zero Price Item',
      price: 0,
      status: 'active',
    });
    assert.ok(zeroPrice.warnings.some((w) => w.code === 'price_zero'));

    const badTiers = evaluateProductPricing({
      id: 'p-bad',
      name: 'Inverted Tiers',
      price: 500,
      wholesalePrice: 500,
      superWholesalePrice: 550,
      status: 'active',
    });
    assert.ok(badTiers.warnings.some((w) => w.code === 'wholesale_gte_retail'));
    assert.ok(badTiers.warnings.some((w) => w.code === 'super_gte_wholesale'));

    const badModel = evaluateProductPricing({
      id: 'p-bad-model',
      name: 'Bad Model Tier',
      price: 1000,
      status: 'active',
      models: [
        { name: 'Good', price: 1000, wholesalePrice: 700, superWholesalePrice: 600, isActive: true },
        { name: 'Bad', price: 1000, wholesalePrice: 1100, superWholesalePrice: 1100, isActive: true },
      ],
    });
    assert.ok(badModel.warnings.some((w) => w.code === 'wholesale_gte_retail'));
    assert.ok(badModel.warnings.some((w) => w.code === 'super_gte_wholesale'));
  });

  it('computes accurate summary counts, ignores inactive products, filters, searches, and paginates 600 products fast', () => {
    const sample: PricingCheckProductInput[] = [
      { id: '1', name: 'Both Set', category: 'Adapters', price: 1000, wholesalePrice: 700, superWholesalePrice: 600, status: 'active' },
      { id: '2', name: 'Wholesale Only', category: 'Adapters', price: 1000, wholesalePrice: 700, superWholesalePrice: null, status: 'active' },
      { id: '3', name: 'Super Only', category: 'Cables', price: 1000, wholesalePrice: null, superWholesalePrice: 600, status: 'active' },
      { id: '4', name: 'Neither Set', category: 'Cables', price: 1000, wholesalePrice: null, superWholesalePrice: null, status: 'active' },
      { id: '5', name: 'Inactive Excluded', category: 'Cables', price: 1000, wholesalePrice: null, superWholesalePrice: null, status: 'inactive' },
    ];

    const all = evaluatePricingCheck(sample, { filter: 'all' });
    assert.equal(all.summary.totalActive, 4);
    assert.equal(all.summary.withWholesale, 2);
    assert.equal(all.summary.withSuperWholesale, 2);
    assert.equal(all.summary.withNeither, 1);

    assert.equal(evaluatePricingCheck(sample, { filter: 'missing_wholesale' }).items.length, 2);
    assert.equal(evaluatePricingCheck(sample, { filter: 'missing_super_wholesale' }).items.length, 2);
    assert.equal(evaluatePricingCheck(sample, { filter: 'missing_both' }).items.length, 1);
    assert.equal(evaluatePricingCheck(sample, { filter: 'all', category: 'Cables' }).items.length, 2);
    assert.equal(evaluatePricingCheck(sample, { filter: 'all', search: 'neither' }).items.length, 1);

    // Performance & 50/page pagination with 600 products
    const big: PricingCheckProductInput[] = Array.from({ length: 600 }, (_, i) => ({
      id: `p-${i}`,
      name: `Product ${i}`,
      category: i % 2 === 0 ? 'Adapters' : 'Cables',
      price: 500 + i,
      wholesalePrice: i % 3 === 0 ? 400 + i : null,
      superWholesalePrice: i % 5 === 0 ? 350 + i : null,
      status: 'active',
    }));
    const t0 = Date.now();
    const page2 = evaluatePricingCheck(big, { filter: 'all', page: 2, pageSize: 50 });
    const elapsed = Date.now() - t0;
    assert.equal(page2.items.length, 50);
    assert.equal(page2.pagination.totalItems, 600);
    assert.equal(page2.pagination.totalPages, 12);
    assert.ok(elapsed < 500, `Expected fast evaluation for 600 products, took ${elapsed}ms`);
  });

  it('pricing.check permission is in central list, off by default for limited roles, and guards /admin/pricing-check', () => {
    assert.ok(ALL_PERMISSIONS.some((p) => p.key === 'pricing.check'));
    assert.equal(ROLE_DEFAULT_PERMISSIONS['Manager'].includes('pricing.check'), false);
    assert.deepEqual(getRequiredPermissionsForAdminRoute('/admin/pricing-check'), ['pricing.check']);

    const limitedSuper = {
      id: 's1',
      name: 'Client Super',
      email: 'c@test.com',
      role: 'SUPER_ADMIN',
      isOwner: false,
      status: 'active' as const,
      permissions: ['dashboard.view', 'products.view'],
      createdAt: '2026-06-01T00:00:00.000Z',
    };
    assert.equal(hasStaffPermission(limitedSuper, 'pricing.check'), false);
    assert.equal(canAccessAdminRoute(limitedSuper, '/admin/pricing-check'), false);

    const owner = { ...limitedSuper, isOwner: true, permissions: [] };
    assert.equal(hasStaffPermission(owner, 'pricing.check'), true);
    assert.equal(canAccessAdminRoute(owner, '/admin/pricing-check'), true);
  });
});

