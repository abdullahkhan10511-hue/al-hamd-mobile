/* eslint-disable @typescript-eslint/no-explicit-any */
import { test, expect } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3000';
const SCREENSHOT_DIR = path.join(process.cwd(), 'test-results', 'step31-screenshots');

function ensureScreenshotDir() {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
}

test.describe('Step 31: Listing Stability & Light Page Headers', () => {
  test('Listing pages do not flicker or refetch /api/products repeatedly over 10s', async ({ page }) => {
    test.setTimeout(120_000);

    const routes = ['/best-sellers', '/new-arrivals', '/shop', '/search'];

    // Discover one active category and one active brand if available
    try {
      const catRes = await page.request.get(`${BASE_URL}/api/categories`);
      if (catRes.ok()) {
        const catData = await catRes.json();
        const firstCat = Array.isArray(catData?.categories) ? catData.categories[0] : null;
        if (firstCat?.slug) routes.push(`/category/${firstCat.slug}`);
      }
      const brandRes = await page.request.get(`${BASE_URL}/api/brands`);
      if (brandRes.ok()) {
        const brandData = await brandRes.json();
        const firstBrand = Array.isArray(brandData?.brands) ? brandData.brands[0] : null;
        if (firstBrand?.slug) routes.push(`/brand/${firstBrand.slug}`);
      }
    } catch {
      // Proceed with static routes
    }

    for (const route of routes) {
      let productsApiCalls = 0;
      const onRequest = (req: any) => {
        if (req.url().includes('/api/products')) {
          productsApiCalls += 1;
        }
      };

      page.on('request', onRequest);
      await page.goto(`${BASE_URL}${route}`, { waitUntil: 'domcontentloaded' });

      const productLinks = page.locator('a[href^="/product/"]');
      let sawProducts = false;

      // Poll every 500ms for 10 seconds to ensure product count never drops to 0 after appearing
      const start = Date.now();
      while (Date.now() - start < 10_000) {
        const count = await productLinks.count();
        if (count > 0) {
          sawProducts = true;
        } else if (sawProducts) {
          throw new Error(`Product card count dropped to 0 after appearing on ${route}`);
        }
        await page.waitForTimeout(500);
      }

      page.off('request', onRequest);

      expect(
        productsApiCalls,
        `Expected /api/products to be called at most 2 times on ${route} without user action, got ${productsApiCalls}`
      ).toBeLessThanOrEqual(2);
    }
  });

  test('First 300px below site header has a light background on all storefront pages', async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    ensureScreenshotDir();

    const routes = [
      '/best-sellers',
      '/categories',
      '/new-arrivals',
      '/brands',
      '/deals',
      '/search',
      '/wishlist',
      '/cart',
      '/checkout',
      '/contact',
      '/about',
      '/non-existent-page-404-check',
    ];

    try {
      const catRes = await page.request.get(`${BASE_URL}/api/categories`);
      if (catRes.ok()) {
        const catData = await catRes.json();
        const firstCat = Array.isArray(catData?.categories) ? catData.categories[0] : null;
        if (firstCat?.slug) routes.push(`/category/${firstCat.slug}`);
      }
      const brandRes = await page.request.get(`${BASE_URL}/api/brands`);
      if (brandRes.ok()) {
        const brandData = await brandRes.json();
        const firstBrand = Array.isArray(brandData?.brands) ? brandData.brands[0] : null;
        if (firstBrand?.slug) routes.push(`/brand/${firstBrand.slug}`);
      }
    } catch {
      // Proceed with static routes
    }

    for (const route of routes) {
      await page.goto(`${BASE_URL}${route}`, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(500);

      const bgSamples = await page.evaluate(() => {
        const header = document.querySelector('header');
        const headerBottom = header ? header.getBoundingClientRect().bottom : 0;
        const viewportW = window.innerWidth;
        const samplePoints = [
          { x: Math.floor(viewportW * 0.5), y: Math.floor(headerBottom + 30) },
          { x: Math.floor(viewportW * 0.5), y: Math.floor(headerBottom + 120) },
          { x: Math.floor(viewportW * 0.25), y: Math.floor(headerBottom + 180) },
        ];

        const getEffectiveBg = (el: Element | null): [number, number, number] => {
          let curr: Element | null = el;
          while (curr) {
            const style = window.getComputedStyle(curr);
            const bg = style.backgroundColor;
            if (bg && bg !== 'transparent' && bg !== 'rgba(0, 0, 0, 0)') {
              const match = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/i);
              if (match) {
                return [Number(match[1]), Number(match[2]), Number(match[3])];
              }
            }
            curr = curr.parentElement;
          }
          return [255, 255, 255];
        };

        return samplePoints.map((pt) => {
          const el = document.elementFromPoint(pt.x, Math.min(pt.y, window.innerHeight - 10));
          const [r, g, b] = getEffectiveBg(el);
          return { x: pt.x, y: pt.y, r, g, b };
        });
      });

      for (const sample of bgSamples) {
        const isLight = sample.r >= 180 && sample.g >= 180 && sample.b >= 180;
        expect(
          isLight,
          `Expected light background in first 300px below header on ${route} at (${sample.x}, ${sample.y}), got rgb(${sample.r}, ${sample.g}, ${sample.b})`
        ).toBe(true);
      }

      if (testInfo.project.name === 'desktop-1440') {
        const safeName = route.replace(/[^a-z0-9]+/gi, '_').replace(/^_+|_+$/g, '') || 'home';
        await page.screenshot({
          path: path.join(SCREENSHOT_DIR, `${safeName}.png`),
          fullPage: false,
        });
      }
    }
  });

  test('New info pages, manifest.json, and non-duplicated page titles work cleanly', async ({ page, request }) => {
    const manifestRes = await request.get(`${BASE_URL}/manifest.json`);
    expect(manifestRes.status()).toBe(200);
    const manifestJson = await manifestRes.json();
    expect(manifestJson.name).toBeTruthy();

    await page.goto(`${BASE_URL}/return-policy`, { waitUntil: 'domcontentloaded' });
    expect(page.url()).toContain('/shipping-returns');

    for (const route of ['/faq', '/track-order', '/about', '/contact', '/search?q=charger']) {
      await page.goto(`${BASE_URL}${route}`, { waitUntil: 'domcontentloaded' });
      const title = await page.title();
      const occurrences = title.split('AL-HAMD SHOP').length - 1;
      expect(occurrences, `Duplicate site name in title "${title}" on ${route}`).toBeLessThanOrEqual(1);
    }
  });
});

