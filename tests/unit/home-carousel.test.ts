import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Product } from '@/types';
import {
  aggregateOrderLinesForCarousel,
  selectAutoCarouselProducts,
  selectManualCarouselProducts,
  getCarouselSalesWindows,
  wrapMarqueeOffset,
} from '../../lib/homeCarouselLogic';
import {
  HomeCarouselSettingsSchema,
  DEFAULT_HOME_CAROUSEL_HEADING,
} from '../../lib/db/siteUiSettings';

function makeProduct(id: string, createdAt: string, extra: Record<string, unknown> = {}): Product {
  return {
    id,
    slug: id,
    name: `Product ${id}`,
    brand: 'TestBrand',
    category: 'Chargers',
    price: 1500,
    images: ['/placeholders/general.svg'],
    stock: 10,
    description: '',
    status: 'active',
    isActive: true,
    createdAt,
    ...extra,
  } as unknown as Product;
}

describe('Home Carousel auto-pick logic (Pakistan time, 7d -> 30d -> newest)', () => {
  // Reference instant: 2026-12-18 12:00:00 UTC = 2026-12-18 17:00:00 PKT
  // 7-day start (00:00 PKT 6 days ago): 2026-12-12 00:00:00 PKT = 2026-12-11 19:00:00 UTC
  // 30-day start (00:00 PKT 29 days ago): 2026-11-19 00:00:00 PKT = 2026-11-18 19:00:00 UTC
  const now = new Date('2026-12-18T12:00:00Z');

  it('computes 7-day and 30-day Pakistan-time boundaries accurately', () => {
    const { sevenDaysStart, thirtyDaysStart } = getCarouselSalesWindows(now);
    assert.equal(sevenDaysStart.toISOString(), '2026-12-11T19:00:00.000Z');
    assert.equal(thirtyDaysStart.toISOString(), '2026-11-18T19:00:00.000Z');
  });

  it('counts only real sales in 7-day window, excludes cancelled/refunded/void, skips inactive, falls back to 30d then newest', () => {
    const products: Product[] = [
      makeProduct('p-7d-top', '2026-01-01T00:00:00Z'),
      makeProduct('p-7d-second', '2026-01-02T00:00:00Z'),
      makeProduct('p-cancelled-only', '2026-01-03T00:00:00Z'),
      makeProduct('p-refunded-only', '2026-01-04T00:00:00Z'),
      makeProduct('p-inactive-top', '2026-12-17T00:00:00Z', { status: 'inactive', isActive: false }),
      makeProduct('p-30d-top', '2026-01-05T00:00:00Z'),
      makeProduct('p-30d-second', '2026-01-06T00:00:00Z'),
      makeProduct('p-newest-1', '2026-12-18T05:00:00Z'),
      makeProduct('p-newest-2', '2026-12-17T05:00:00Z'),
      makeProduct('p-old-unsold', '2025-05-01T00:00:00Z'),
    ];

    const { sales7d, sales30d } = aggregateOrderLinesForCarousel(
      [
        // 7-day real sales
        { productId: 'p-7d-top', quantity: 5, orderStatus: 'Delivered', createdAt: '2026-12-15 10:00:00' },
        { productId: 'p-7d-second', quantity: 3, orderStatus: 'Confirmed', createdAt: '2026-12-11 19:00:00' }, // exact PKT 7-day boundary
        // Excluded statuses (must not count)
        { productId: 'p-cancelled-only', quantity: 50, orderStatus: 'Cancelled', createdAt: '2026-12-17 10:00:00' },
        { productId: 'p-refunded-only', quantity: 40, orderStatus: 'Refunded', createdAt: '2026-12-17 10:00:00' },
        { productId: 'p-7d-second', quantity: 20, orderStatus: 'voided', createdAt: '2026-12-17 10:00:00' },
        // Inactive product with huge sales (must be skipped)
        { productId: 'p-inactive-top', quantity: 99, orderStatus: 'Delivered', createdAt: '2026-12-17 10:00:00' },
        // Deleted product (not in products list, must be skipped)
        { productId: 'p-deleted', quantity: 80, orderStatus: 'Delivered', createdAt: '2026-12-17 10:00:00' },
        // 30-day sales (outside 7-day window)
        { productId: 'p-30d-top', quantity: 12, orderStatus: 'Shipped', createdAt: '2026-12-01 10:00:00' },
        { productId: 'p-30d-second', quantity: 4, orderStatus: 'Pending', createdAt: '2026-11-25 10:00:00' },
        // Older than 30 days (must not count as 30d sales)
        { productId: 'p-old-unsold', quantity: 100, orderStatus: 'Delivered', createdAt: '2026-10-01 10:00:00' },
      ],
      now
    );

    const selected = selectAutoCarouselProducts({
      sales7d,
      sales30d,
      products,
      count: 6,
    });

    assert.deepEqual(
      selected.map((p) => p.id),
      ['p-7d-top', 'p-7d-second', 'p-30d-top', 'p-30d-second', 'p-newest-1', 'p-newest-2']
    );
  });
});

describe('Home Carousel manual order & settings schema', () => {
  it('preserves exact manual order, skips inactive/deleted products, and caps at count', () => {
    const products: Product[] = [
      makeProduct('p-1', '2026-01-01T00:00:00Z'),
      makeProduct('p-2', '2026-01-02T00:00:00Z', { status: 'inactive' }),
      makeProduct('p-3', '2026-01-03T00:00:00Z'),
      makeProduct('p-4', '2026-01-04T00:00:00Z'),
      makeProduct('p-5', '2026-01-05T00:00:00Z'),
    ];

    const selected = selectManualCarouselProducts({
      productIds: ['p-4', 'p-deleted', 'p-2', 'p-1', 'p-5', 'p-3'],
      products,
      count: 3,
    });

    assert.deepEqual(
      selected.map((p) => p.id),
      ['p-4', 'p-1', 'p-5']
    );
  });

  it('validates count 6-12, default heading, and deduplicates productIds', () => {
    const defaults = HomeCarouselSettingsSchema.parse({});
    assert.equal(defaults.mode, 'automatic');
    assert.equal(defaults.count, 8);
    assert.equal(defaults.heading, DEFAULT_HOME_CAROUSEL_HEADING);

    const valid = HomeCarouselSettingsSchema.parse({
      mode: 'manual',
      count: 10,
      heading: '  Top Picks  ',
      productIds: ['a', 'b', 'a', 'c'],
    });
    assert.equal(valid.heading, 'Top Picks');
    assert.deepEqual(valid.productIds, ['a', 'b', 'c']);

    assert.equal(HomeCarouselSettingsSchema.safeParse({ count: 5 }).success, false);
    assert.equal(HomeCarouselSettingsSchema.safeParse({ count: 13 }).success, false);
  });

  it('wraps marquee offsets seamlessly into (-trackWidth, 0]', () => {
    assert.equal(wrapMarqueeOffset(0, 1000), 0);
    assert.equal(wrapMarqueeOffset(-250, 1000), -250);
    assert.equal(wrapMarqueeOffset(-1000, 1000), 0);
    assert.equal(wrapMarqueeOffset(-1250, 1000), -250);
    assert.equal(wrapMarqueeOffset(150, 1000), -850);
  });
});

