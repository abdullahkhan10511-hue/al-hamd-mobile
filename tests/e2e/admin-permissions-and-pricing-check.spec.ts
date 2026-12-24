import { test, expect, Page } from '@playwright/test';

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3000';
const HAS_LOCAL_DB = process.env.E2E_LOCAL_DB === '1';

function attachErrorCollectors(page: Page) {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const text = msg.text();
      if (text.includes('Failed to load resource: the server responded with a status of 401')) return;
      if (text.includes('Failed to load resource: the server responded with a status of 403')) return;
      consoleErrors.push(text);
    }
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));
  return { consoleErrors, pageErrors };
}

test.describe('Admin Permissions & Pricing Check (E2E)', () => {
  test.skip(!HAS_LOCAL_DB, 'Requires local seeded test DB (E2E_LOCAL_DB=1)');

  test('Owner sees Pricing Check; limited Super Admin cannot see or open turned-off features, and checkbox updates apply without logout', async ({
    browser,
  }, testInfo) => {
    const isMobile = testInfo.project.name === 'mobile-375';
    const ownerCtx = await browser.newContext({
      viewport: isMobile ? { width: 375, height: 812 } : { width: 1440, height: 900 },
    });
    const ownerPage = await ownerCtx.newPage();
    const { consoleErrors: ownerConsole, pageErrors: ownerPageErrors } = attachErrorCollectors(ownerPage);

    // 1. Owner logs in (credentials from scripts/seed-local-test-db.ts)
    const ownerLogin = await ownerPage.request.post(`${BASE_URL}/api/admin/login`, {
      headers: { origin: BASE_URL, 'content-type': 'application/json' },
      data: { email: 'owner@alhamd.test', password: 'TestAdmin123!' },
    });
    expect(ownerLogin.status()).toBe(200);

    // Owner sees Pricing Check dashboard card and can open /admin/pricing-check
    await ownerPage.goto(`${BASE_URL}/admin`, { waitUntil: 'domcontentloaded' });
    await expect(ownerPage.getByTestId('dashboard-card-pricing-check')).toBeVisible({ timeout: 15_000 });

    await ownerPage.goto(`${BASE_URL}/admin/pricing-check`, { waitUntil: 'domcontentloaded' });
    await expect(ownerPage.getByTestId('pricing-check-page')).toBeVisible({ timeout: 15_000 });
    await expect(ownerPage.getByTestId('pricing-card-total-active')).toBeVisible();
    await expect(ownerPage.getByTestId('pricing-card-missing-retail')).toBeVisible();
    await expect(ownerPage.getByTestId('pricing-card-wholesale')).toBeVisible();
    await expect(ownerPage.getByTestId('pricing-card-super-wholesale')).toBeVisible();
    await expect(ownerPage.getByTestId('pricing-card-missing-both')).toBeVisible();
    await expect(ownerPage.getByTestId('pricing-filter-missing_retail')).toBeVisible();

    // Switch to All Active filter and confirm rows + Edit button render
    await ownerPage.getByTestId('pricing-filter-all').click();
    await expect(ownerPage.locator('a[href^="/admin/products/"]').first()).toBeVisible({ timeout: 10_000 });

    // 2. Owner creates a limited Super Admin (dashboard.view + orders.view only; pricing.check & settings OFF)
    const uniqueEmail = `limited-super-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@alhamd.test`;
    const createRes = await ownerPage.request.post(`${BASE_URL}/api/admin/staff`, {
      headers: { origin: BASE_URL, 'content-type': 'application/json' },
      data: {
        name: 'Limited Client Super',
        email: uniqueEmail,
        password: 'K9#mV4!xQ2@zL8',
        role: 'SUPER_ADMIN',
        avatar: '/placeholders/general.svg',
        permissions: ['dashboard.view', 'orders.view'],
      },
    });
    expect(createRes.status()).toBe(201);
    const createdJson = await createRes.json();
    const limitedId = createdJson.staff.id as string;

    // 3. Log in as the limited Super Admin in a separate browser context
    const clientCtx = await browser.newContext({
      viewport: isMobile ? { width: 375, height: 812 } : { width: 1440, height: 900 },
    });
    const clientPage = await clientCtx.newPage();
    const { consoleErrors: clientConsole, pageErrors: clientPageErrors } = attachErrorCollectors(clientPage);

    const clientLogin = await clientPage.request.post(`${BASE_URL}/api/admin/login`, {
      headers: { origin: BASE_URL, 'content-type': 'application/json' },
      data: { email: uniqueEmail, password: 'K9#mV4!xQ2@zL8' },
    });
    expect(clientLogin.status()).toBe(200);

    // Dashboard loads, Pricing Check card is hidden, sidebar hides Pricing Check & Store Settings
    await clientPage.goto(`${BASE_URL}/admin`, { waitUntil: 'domcontentloaded' });
    await expect(clientPage.locator('h1').first()).toBeVisible({ timeout: 15_000 });
    await expect(clientPage.getByTestId('dashboard-card-pricing-check')).toHaveCount(0);
    if (!isMobile) {
      await expect(clientPage.locator('aside a[href="/admin/pricing-check"]')).toHaveCount(0);
      await expect(clientPage.locator('aside a[href="/admin/settings"]')).toHaveCount(0);
    }

    // Server APIs return 403 for turned-off features
    const pcApiOff = await clientPage.request.get(`${BASE_URL}/api/admin/pricing-check`);
    expect(pcApiOff.status()).toBe(403);
    const settApiOff = await clientPage.request.get(`${BASE_URL}/api/admin/settings`);
    expect(settApiOff.status()).toBe(403);

    // Direct navigation to /admin/pricing-check redirects to /admin with "No access"
    await clientPage.goto(`${BASE_URL}/admin/pricing-check`, { waitUntil: 'domcontentloaded' });
    await expect(clientPage).toHaveURL(/\/admin(?:\?.*)?$/, { timeout: 15_000 });
    await expect(clientPage.getByRole('alert').filter({ hasText: 'No access' })).toBeVisible({ timeout: 10_000 });

    // 4. Owner enables pricing.check for the limited Super Admin
    const enableRes = await ownerPage.request.patch(`${BASE_URL}/api/admin/staff`, {
      headers: { origin: BASE_URL, 'content-type': 'application/json' },
      data: {
        id: limitedId,
        permissions: ['dashboard.view', 'orders.view', 'pricing.check'],
      },
    });
    expect(enableRes.status()).toBe(200);

    // 5. On the limited Super Admin's next page load (NO logout!), Pricing Check works!
    const pcApiOn = await clientPage.request.get(`${BASE_URL}/api/admin/pricing-check`);
    expect(pcApiOn.status()).toBe(200);
    await clientPage.goto(`${BASE_URL}/admin/pricing-check`, { waitUntil: 'domcontentloaded' });
    await expect(clientPage.getByTestId('pricing-check-page')).toBeVisible({ timeout: 15_000 });

    // Clean up temporary test staff account
    await ownerPage.request.delete(`${BASE_URL}/api/admin/staff?id=${encodeURIComponent(limitedId)}`, {
      headers: { origin: BASE_URL },
    });

    expect(ownerConsole, `Owner console errors: ${ownerConsole.join(' | ')}`).toEqual([]);
    expect(ownerPageErrors, `Owner page errors: ${ownerPageErrors.join(' | ')}`).toEqual([]);
    expect(clientConsole, `Client console errors: ${clientConsole.join(' | ')}`).toEqual([]);
    expect(clientPageErrors, `Client page errors: ${clientPageErrors.join(' | ')}`).toEqual([]);

    await clientCtx.close();
    await ownerCtx.close();
  });
});
