// @ts-nocheck — @playwright/test is an external test-runner dependency invoked via `npx playwright test`
import { test, expect } from '@playwright/test';

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:3000';

const LISTING_PAGES = [
  { path: '/shop', heading: /All Items|Catalog/i },
  { path: '/new-arrivals', heading: /New Arrivals/i },
  { path: '/best-sellers', heading: /Best Sellers/i },
  { path: '/categories', heading: /All Categories/i },
  { path: '/brands', heading: /Brands/i },
  { path: '/deals', heading: /Deals/i },
];

test.describe('Storefront Read-Only Smoke Tests', () => {
  test('homepage renders without console errors or broken hero', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    const res = await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
    expect(res?.status()).toBeLessThan(400);
    await expect(page.locator('header')).toBeVisible();
    await expect(page.locator('footer')).toBeVisible();
    expect(errors).toEqual([]);
  });

  for (const item of LISTING_PAGES) {
    test(`${item.path} uses light PageHeader and has no dark hero banner`, async ({ page }) => {
      const res = await page.goto(`${BASE_URL}${item.path}`, { waitUntil: 'domcontentloaded' });
      expect(res?.status()).toBeLessThan(400);

      const h1 = page.locator('h1').first();
      await expect(h1).toBeVisible();
      await expect(h1).toHaveText(item.heading);

      // Ensure no dark dotted hero banner
      const dottedBannerCount = await page.locator('[class*="radial-gradient(#ffffff"]').count();
      expect(dottedBannerCount).toBe(0);
    });
  }

  test('search, cart, wishlist, and 404 pages render cleanly', async ({ page }) => {
    for (const p of ['/search', '/cart', '/wishlist']) {
      const res = await page.goto(`${BASE_URL}${p}`, { waitUntil: 'domcontentloaded' });
      expect(res?.status()).toBeLessThan(400);
      await expect(page.locator('h1').first()).toBeVisible();
    }

    const notFoundRes = await page.goto(`${BASE_URL}/definitely-missing-page-404`, { waitUntil: 'domcontentloaded' });
    expect(notFoundRes?.status()).toBe(404);
  });

  test('mobile 375px and desktop 1440px have no horizontal overflow on /shop', async ({ page }) => {
    for (const viewport of [
      { width: 375, height: 812 },
      { width: 1440, height: 900 },
    ]) {
      await page.setViewportSize(viewport);
      await page.goto(`${BASE_URL}/shop`, { waitUntil: 'domcontentloaded' });
      const overflow = await page.evaluate(() => {
        return document.documentElement.scrollWidth > document.documentElement.clientWidth + 2;
      });
      expect(overflow).toBe(false);
    }
  });
});
