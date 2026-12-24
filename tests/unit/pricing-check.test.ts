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
  it('resolves product vs model prices using tierPrice.ts rules (model takes precedence, <=0 counts as missing)', () => {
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
    assert.equal(prodOnly.hasRetail, true);
    assert.equal(prodOnly.hasWholesale, true);
    assert.equal(prodOnly.hasSuperWholesale, true);
    assert.equal(prodOnly.warnings.length, 0);

    // Model-level prices override product-level and count the product as priced even when product fields are null/0
    const modelPriced = evaluateProductPricing({
      id: 'p2',
      name: 'Fast Charger',
      category: 'Adapters',
      price: 0,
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
    assert.equal(modelPriced.hasRetail, true);
    assert.equal(modelPriced.hasWholesale, true);
    assert.equal(modelPriced.hasSuperWholesale, true);
    assert.equal(modelPriced.warnings.length, 0);
  });

  it('reports only missing prices (no comparison warnings when wholesale/super-wholesale are equal or higher)', () => {
    // Equal or higher wholesale/super-wholesale prices are fine -> zero warnings
    const equalOrHigher = evaluateProductPricing({
      id: 'p-equal-higher',
      name: 'Equal or Higher Tiers',
      price: 500,
      wholesalePrice: 500,
      superWholesalePrice: 650,
      status: 'active',
    });
    assert.equal(equalOrHigher.warnings.length, 0);

    const higherModel = evaluateProductPricing({
      id: 'p-higher-model',
      name: 'Higher Model Tier',
      price: 1000,
      status: 'active',
      models: [
        { name: 'A', price: 1000, wholesalePrice: 1100, superWholesalePrice: 1200, isActive: true },
      ],
    });
    assert.equal(higherModel.warnings.length, 0);

    // Missing all three (0 / empty / null)
    const missingAll = evaluateProductPricing({
      id: 'p-zero',
      name: 'Zero Price Item',
      price: 0,
      wholesalePrice: '',
      superWholesalePrice: null,
      status: 'active',
    });
    assert.deepEqual(
      missingAll.warnings.map((w) => ({ code: w.code, label: w.label })),
      [
        { code: 'missing_retail', label: 'Missing: Retail' },
        { code: 'missing_wholesale', label: 'Missing: Wholesale' },
        { code: 'missing_super_wholesale', label: 'Missing: Super-Wholesale' },
      ]
    );

    // Missing only super-wholesale
    const missingSuper = evaluateProductPricing({
      id: 'p-miss-super',
      name: 'Missing Super Only',
      price: 500,
      wholesalePrice: 400,
      superWholesalePrice: 0,
      status: 'active',
    });
    assert.deepEqual(
      missingSuper.warnings.map((w) => ({ code: w.code, label: w.label })),
      [{ code: 'missing_super_wholesale', label: 'Missing: Super-Wholesale' }]
    );
  });

  it('resolves product image URLs (main image, uploads path normalization, model fallback, null when none)', () => {
    const withUpload = evaluateProductPricing({
      id: 'img-1',
      name: 'Upload Image',
      price: 500,
      images: ['uploads/products/cable.webp'],
      status: 'active',
    });
    assert.equal(withUpload.image, '/uploads/products/cable.webp');
    assert.deepEqual(withUpload.images, ['/uploads/products/cable.webp']);

    const withModelImg = evaluateProductPricing({
      id: 'img-2',
      name: 'Model Image',
      price: 500,
      images: [],
      models: [{ name: 'Black', price: 500, images: ['/uploads/products/model-black.png'], isActive: true }],
      status: 'active',
    });
    assert.equal(withModelImg.image, '/uploads/products/model-black.png');

    const withNoImg = evaluateProductPricing({
      id: 'img-3',
      name: 'No Image',
      price: 500,
      status: 'active',
    });
    assert.equal(withNoImg.image, null);
    assert.deepEqual(withNoImg.images, []);
  });

  it('computes accurate summary counts (including missing retail), ignores inactive products, filters, searches, and paginates 600 products fast', () => {
    const sample: PricingCheckProductInput[] = [
      { id: '1', name: 'All Set', category: 'Adapters', price: 1000, wholesalePrice: 700, superWholesalePrice: 600, status: 'active' },
      { id: '2', name: 'Wholesale Only', category: 'Adapters', price: 1000, wholesalePrice: 700, superWholesalePrice: null, status: 'active' },
      { id: '3', name: 'Super Only', category: 'Cables', price: 0, wholesalePrice: null, superWholesalePrice: 600, status: 'active' },
      { id: '4', name: 'Neither Set', category: 'Cables', price: 0, wholesalePrice: null, superWholesalePrice: null, status: 'active' },
      { id: '5', name: 'Inactive Excluded', category: 'Cables', price: 0, wholesalePrice: null, superWholesalePrice: null, status: 'inactive' },
    ];

    const all = evaluatePricingCheck(sample, { filter: 'all' });
    assert.equal(all.summary.totalActive, 4);
    assert.equal(all.summary.withRetail, 2);
    assert.equal(all.summary.missingRetail, 2);
    assert.equal(all.summary.withWholesale, 2);
    assert.equal(all.summary.missingWholesale, 2);
    assert.equal(all.summary.withSuperWholesale, 2);
    assert.equal(all.summary.missingSuperWholesale, 2);
    assert.equal(all.summary.withNeither, 1);
    assert.equal(all.summary.withWarnings, 3);

    assert.equal(evaluatePricingCheck(sample, { filter: 'missing_retail' }).items.length, 2);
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
      price: i % 4 === 0 ? 0 : 500 + i,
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
