/* eslint-disable @typescript-eslint/no-explicit-any */
import { test, expect } from '@playwright/test';

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3000';

test.describe('Al-Hamd Storefront & Admin Smoke E2E', () => {
  test('Homepage loads cleanly without console errors or horizontal overflow', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.goto(`${BASE_URL}/`, { waitUntil: 'domcontentloaded' });
    await expect(page).toHaveTitle(/AL-HAMD|Al-Hamd/i);

    const hasOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 2
    );
    expect(hasOverflow).toBe(false);
    expect(errors).toEqual([]);
  });

  test('Shop and collection pages render PageHeader without black hero banner', async ({ page }) => {
    for (const route of ['/shop', '/new-arrivals', '/best-sellers']) {
      await page.goto(`${BASE_URL}${route}`, { waitUntil: 'domcontentloaded' });
      const h1 = page.locator('h1').first();
      await expect(h1).toBeVisible();
    }
  });

  test('Admin login page renders login form without white screen or redirect loop', async ({ page }) => {
    await page.goto(`${BASE_URL}/admin/login`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('input[type="email"], input[name="email"]').first()).toBeVisible();
    await expect(page.locator('input[type="password"]').first()).toBeVisible();
  });

  test('AI/SEO endpoints (/llms.txt, /robots.txt) return 200', async ({ request }) => {
    const llms = await request.get(`${BASE_URL}/llms.txt`);
    expect(llms.status()).toBe(200);
    const robots = await request.get(`${BASE_URL}/robots.txt`);
    expect(robots.status()).toBe(200);
  });

  test('Checkout & Admin POS security boundaries render/enforce cleanly', async ({ page, request }) => {
    await page.goto(`${BASE_URL}/checkout`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('h1, h2').first()).toBeVisible();

    const posRes = await request.post(`${BASE_URL}/api/admin/pos`, {
      data: { items: [{ productId: 'p1', quantity: 1 }] },
    });
    expect([401, 403]).toContain(posRes.status());
  });
});
