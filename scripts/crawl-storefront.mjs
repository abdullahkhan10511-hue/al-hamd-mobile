import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3098';
const REPORT_FILE = path.resolve(process.cwd(), '.tmp/storefront-crawl-report.json');

const STATIC_ROUTES = [
  '/',
  '/shop',
  '/best-sellers',
  '/new-arrivals',
  '/categories',
  '/brands',
  '/contact',
  '/track-order',
  '/cart',
  '/checkout',
  '/about',
  '/faq',
  '/privacy-policy',
  '/terms',
  '/shipping-policy',
  '/refund-policy',
  '/return-policy',
  '/search?q=charger',
  '/category/chargers',
  '/brand/al-hamd',
];

async function main() {
  fs.mkdirSync(path.dirname(REPORT_FILE), { recursive: true });
  const res = await fetch(`${BASE_URL}/api/products?limit=35`);
  const data = await res.json();
  const productSlugs = Array.isArray(data?.products)
    ? data.products.map((p) => `/product/${p.slug}`).slice(0, 30)
    : [];

  const routes = [...STATIC_ROUTES, ...productSlugs].slice(0, 50);
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();

  const startedAt = Date.now();
  let count429 = 0;
  let count500 = 0;
  const results = [];

  for (const route of routes) {
    const failed = [];
    const onResponse = (r) => {
      if (r.status() === 429) count429++;
      if (r.status() >= 500) count500++;
      if (r.status() >= 400 && !r.url().includes('favicon') && !r.url().includes('/api/auth/customer/me')) {
        failed.push(`${r.status()} ${new URL(r.url()).pathname}`);
      }
    };
    page.on('response', onResponse);
    try {
      const navRes = await page.goto(`${BASE_URL}${route}`, { waitUntil: 'domcontentloaded', timeout: 15000 });
      await page.waitForTimeout(150);
      results.push({ route, status: navRes?.status() ?? 0, failed });
    } catch (err) {
      results.push({ route, status: 0, error: err.message, failed });
    } finally {
      page.off('response', onResponse);
    }
  }

  const elapsedMs = Date.now() - startedAt;
  await browser.close();

  const summary = {
    totalPages: routes.length,
    elapsedMs,
    count429,
    count500,
    results,
  };
  fs.writeFileSync(REPORT_FILE, JSON.stringify(summary, null, 2));
  console.log(`Storefront crawl finished: ${routes.length} pages in ${elapsedMs}ms | 429s=${count429} | 500s=${count500}`);
  if (count429 > 0 || count500 > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

