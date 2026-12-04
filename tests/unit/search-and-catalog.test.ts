import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { countActiveProductsForCategory, slugifyStrictAscii, getProductHref } from '../../lib/catalog/matching';
import { checkSlidingWindowLimit } from '../../lib/security/slidingRateLimit';
import { expandSearchTermGroups, matchesSearchGroups } from '../../lib/search/expandQuery';
import { extractAnnouncementPromoCode } from '../../lib/db/announcementsStorage';
import { getAvailabilityDisplay, isProductAvailableForOnlineOrder } from '../../lib/catalog/availability';
import { sanitizeProductForPublic } from '../../lib/productSanitizer';

describe('Category count & matching', () => {
  it('counts only active products matching category name, slug, or id', () => {
    const category = { id: 'cat-adapters', name: 'Adapters', slug: 'adapters' };
    const products = [
      { category: 'Adapters', categorySlug: 'adapters', status: 'active', isActive: true },
      { category: 'Adapters', categorySlug: '', status: 'active' },
      { category: '', categorySlug: 'adapters', status: 'active' },
      { category: 'Adapters', categorySlug: 'adapters', status: 'inactive' },
      { category: 'Adapters', categorySlug: 'adapters', status: 'archived' },
      { category: 'Adapters', categorySlug: 'adapters', isActive: false },
      { category: 'Cables', categorySlug: 'data-cable', status: 'active' },
    ];
    assert.equal(countActiveProductsForCategory(category, products), 3);
  });
});

describe('Search query expansion & matching', () => {
  const sampleProducts = [
    {
      name: 'Anker 30W Nano Wall Plug',
      brand: 'Anker',
      category: 'Chargers',
      categorySlug: 'charger',
      tags: ['fast-charging', 'gan'],
      models: [{ name: 'iPhone 15 Pro Max', sku: 'ANK-30W' }],
    },
    {
      name: 'Galaxy Super Fast 45W',
      brand: 'Samsung',
      category: 'Adapters',
      categorySlug: 'adapters',
      tags: ['usb-c'],
      models: [{ name: 'S24 Ultra', sku: 'SAM-45W' }],
    },
    {
      name: 'Bass Pro Earphones',
      brand: 'Audionic',
      category: 'Handfree',
      categorySlug: 'handfree',
      tags: ['wired', '3.5mm'],
    },
    {
      name: '20000mAh PD Portable Battery',
      brand: 'Baseus',
      category: 'Power Bank',
      categorySlug: 'power-bank',
      tags: ['powerbank'],
    },
  ];

  it('matches common typos like chargr, samsng, handfree, and power bank', () => {
    assert.equal(
      sampleProducts.filter((p) => matchesSearchGroups(p, expandSearchTermGroups('chargr'))).length,
      1
    );
    assert.equal(
      sampleProducts.filter((p) => matchesSearchGroups(p, expandSearchTermGroups('samsng'))).length,
      1
    );
    assert.equal(
      sampleProducts.filter((p) => matchesSearchGroups(p, expandSearchTermGroups('handfree'))).length,
      1
    );
    assert.equal(
      sampleProducts.filter((p) => matchesSearchGroups(p, expandSearchTermGroups('power bank'))).length,
      1
    );
  });

  it('matches model names and tags case-insensitively', () => {
    assert.equal(
      sampleProducts.filter((p) => matchesSearchGroups(p, expandSearchTermGroups('s24 ultra'))).length,
      1
    );
    assert.equal(
      sampleProducts.filter((p) => matchesSearchGroups(p, expandSearchTermGroups('GAN'))).length,
      1
    );
  });
});

describe('Announcement promo code extraction', () => {
  it('extracts promo code from announcement text when present', () => {
    assert.equal(extractAnnouncementPromoCode('Use code SAVE10 for 10% off!'), 'SAVE10');
    assert.equal(extractAnnouncementPromoCode('Promo: EID2026 on all orders'), 'EID2026');
    assert.equal(extractAnnouncementPromoCode('Free Nationwide Delivery on Orders Over Rs. 5,000'), null);
  });
});

describe('Shared stock availability & public sanitizer', () => {
  it('respects allowZeroStock flag for product, JSON-LD, and cart', () => {
    const zeroStockProd = { status: 'active', stock: 0 };
    assert.equal(isProductAvailableForOnlineOrder(zeroStockProd, { allowZeroStock: true }), true);
    assert.equal(
      getAvailabilityDisplay(zeroStockProd, { allowZeroStock: true }).label,
      'In Stock · Ready for Immediate Dispatch'
    );
    assert.equal(
      getAvailabilityDisplay(zeroStockProd, { allowZeroStock: true }).schemaUrl,
      'https://schema.org/InStock'
    );
    assert.equal(isProductAvailableForOnlineOrder(zeroStockProd, { allowZeroStock: false }), false);
    assert.equal(getAvailabilityDisplay(zeroStockProd, { allowZeroStock: false }).label, 'Out of Stock');
    assert.equal(
      getAvailabilityDisplay(zeroStockProd, { allowZeroStock: false }).schemaUrl,
      'https://schema.org/OutOfStock'
    );
  });

  it('strips internal inventory fields and exposes boolean inStock', () => {
    const sanitized = sanitizeProductForPublic({
      id: 'p1',
      name: 'Cable',
      price: 500,
      stock: 12,
      shopStock: 4,
      isShopActive: true,
      shopLowStockThreshold: 2,
      inShopInventory: true,
      inventoryLocation: 'SHOP',
      lowStockThreshold: 5,
    });
    assert.equal(sanitized.inStock, true);
    assert.equal(sanitized.stock, undefined);
    assert.equal(sanitized.shopStock, undefined);
    assert.equal(sanitized.isShopActive, undefined);
    assert.equal(sanitized.shopLowStockThreshold, undefined);
    assert.equal(sanitized.inShopInventory, undefined);
    assert.equal(sanitized.inventoryLocation, undefined);
    assert.equal(sanitized.lowStockThreshold, undefined);
  });
});

describe('Strict ASCII slugify, encoded links & sliding-window limiter', () => {
  it('strips %, spaces, and non-ASCII from slugs and URL-encodes links', () => {
    assert.equal(slugifyStrictAscii('apple-usb-c-to-lightning-cable-99%'), 'apple-usb-c-to-lightning-cable-99');
    assert.equal(slugifyStrictAscii('  OCTO ION!! '), 'octo-ion');
    assert.equal(getProductHref({ id: 'p-1', slug: '' }), '/p/p-1');
    assert.equal(getProductHref({ id: 'p-2', slug: 'cable-99%' }), '/product/cable-99%25');
  });

  it('enforces sliding-window rate limits per key', () => {
    const key = `test-sw-${Date.now()}`;
    assert.equal(checkSlidingWindowLimit(key, 2, 60_000).allowed, true);
    assert.equal(checkSlidingWindowLimit(key, 2, 60_000).allowed, true);
    const third = checkSlidingWindowLimit(key, 2, 60_000);
    assert.equal(third.allowed, false);
    assert.ok(third.retryAfterSeconds >= 1);
  });
});

