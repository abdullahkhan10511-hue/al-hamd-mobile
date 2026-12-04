import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3098';
const SCREENS_DIR = path.resolve(process.cwd(), 'docs/admin-screens');
const REPORT_FILE = path.resolve(process.cwd(), '.tmp/admin-crawl-report.json');

const ADMIN_ROUTES = [
  '/admin',
  '/admin/dashboard',
  '/admin/pos',
  '/admin/orders',
  '/admin/orders/ORD-2026-000001',
  '/admin/invoices',
  '/admin/bill-settings',
  '/admin/payment-methods',
  '/admin/payments',
  '/admin/products',
  '/admin/products/new',
  '/admin/products/prod-0001',
  '/admin/new-arrivals',
  '/admin/best-sellers',
  '/admin/categories',
  '/admin/brands',
  '/admin/inventory',
  '/admin/shop-inventory',
  '/admin/customers',
  '/admin/inquiries',
  '/admin/inquiries/inq-1',
  '/admin/wholesale',
  '/admin/super-wholesale',
  '/admin/sales',
  '/admin/homepage-videos',
  '/admin/homepage-animations',
  '/admin/homepage',
  '/admin/deals',
  '/admin/promo-codes',
  '/admin/navigation',
  '/admin/pages',
  '/admin/shop-location',
  '/admin/whatsapp',
  '/admin/settings',
  '/admin/settings/order-success',
  '/admin/settings/seo',
  '/admin/settings/login-appearance',
  '/admin/staff',
  '/admin/staff/2fa',
  '/admin/activity',
  '/admin/media',
  '/admin/blog',
  '/admin/login',
  '/admin/login-page',
  '/admin/shop-bills',
  '/admin/shop-bills/new',
];

function slugName(route) {
  return route === '/admin' ? 'admin-home' : route.replace(/^\//, '').replace(/[^a-z0-9]+/gi, '-');
}

async function main() {
  fs.mkdirSync(SCREENS_DIR, { recursive: true });
  fs.mkdirSync(path.dirname(REPORT_FILE), { recursive: true });

  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();

  // Login as test admin
  await page.goto(`${BASE_URL}/admin/login`, { waitUntil: 'domcontentloaded', timeout: 20000 });
  await page.waitForSelector('input[type="email"], input[name="email"]', { timeout: 15000 });
  await page.fill('input[type="email"], input[name="email"]', 'owner@alhamd.test');
  await page.fill('input[type="password"], input[name="password"]', 'TestAdmin123!');
  await Promise.all([
    page.waitForURL((u) => !u.pathname.includes('/admin/login'), { timeout: 15000 }).catch(() => null),
    page.click('button[type="submit"]'),
  ]);
  await page.waitForTimeout(1000);

  const results = [];
  for (const route of ADMIN_ROUTES) {
    const consoleErrors = [];
    const pageErrors = [];
    const failedRequests = [];

    const onConsole = (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    };
    const onPageError = (err) => pageErrors.push(String(err));
    const onResponse = (res) => {
      if (res.status() >= 400 && !res.url().includes('favicon')) {
        failedRequests.push(`${res.status()} ${new URL(res.url()).pathname}`);
      }
    };

    page.on('console', onConsole);
    page.on('pageerror', onPageError);
    page.on('response', onResponse);

    let finalUrl = route;
    let bodyLen = 0;
    let stuckLoading = false;
    try {
      await page.goto(`${BASE_URL}${route}`, { waitUntil: 'domcontentloaded', timeout: 15000 });
      await page.waitForTimeout(900);
      finalUrl = new URL(page.url()).pathname;
      const text = await page.evaluate(() => document.body.innerText || '');
      bodyLen = text.trim().length;
      stuckLoading = /^\s*loading\b/i.test(text.trim()) && bodyLen < 60;

      // Non-destructive button/filter checks on key pages
      const searchInput = page.locator('input[placeholder*="Search" i]').first();
      if (await searchInput.count()) {
        await searchInput.fill('Cable').catch(() => { });
        await page.waitForTimeout(250);
        await searchInput.fill('').catch(() => { });
      }

      const screenshotPath = path.join(SCREENS_DIR, `${slugName(route)}.png`);
      await page.screenshot({ path: screenshotPath, fullPage: false });
    } catch (err) {
      pageErrors.push(`Navigation failed: ${err.message}`);
    } finally {
      page.off('console', onConsole);
      page.off('pageerror', onPageError);
      page.off('response', onResponse);
    }

    results.push({
      route,
      finalUrl,
      bodyLen,
      stuckLoading,
      consoleErrors,
      pageErrors,
      failedRequests,
      screenshot: `docs/admin-screens/${slugName(route)}.png`,
    });
  }

  await browser.close();
  fs.writeFileSync(REPORT_FILE, JSON.stringify(results, null, 2), 'utf8');

  const withFailures = results.filter(
    (r) => r.consoleErrors.length > 0 || r.pageErrors.length > 0 || r.failedRequests.length > 0 || r.stuckLoading
  );
  console.log(`Crawled ${results.length} admin routes. Issues on ${withFailures.length} routes.`);
  for (const r of withFailures) {
    console.log(` - ${r.route}: reqs=[${r.failedRequests.join('; ')}] console=[${r.consoleErrors.length}] pageErr=[${r.pageErrors.length}]`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

