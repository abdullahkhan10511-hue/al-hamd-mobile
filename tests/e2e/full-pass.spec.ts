import { test, expect, Page } from '@playwright/test';

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3000';
const HAS_LOCAL_DB = process.env.E2E_LOCAL_DB === '1';

// Minimal valid 1x1 PNG for payment proof upload test
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
);

function attachErrorCollectors(page: Page) {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const text = msg.text();
      // Ignore expected 400 validation probes and guest 401 session check
      if (text.includes('Failed to load resource: the server responded with a status of 400')) return;
      if (text.includes('Failed to load resource: the server responded with a status of 401')) return;
      consoleErrors.push(text);
    }
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));
  return { consoleErrors, pageErrors };
}

async function assertNoBrokenImages(page: Page, contextLabel: string) {
  const broken = await page.evaluate(async () => {
    const imgs = Array.from(document.querySelectorAll<HTMLImageElement>('img'));
    const bad: string[] = [];
    const seenSrcs = new Set<string>();
    for (const img of imgs) {
      const style = window.getComputedStyle(img);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      const rect = img.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) continue;
      const src = img.currentSrc || img.getAttribute('src') || '';
      if (img.complete) {
        if (img.naturalWidth === 0) bad.push(src || img.alt || 'unknown-img');
      } else if (src && !seenSrcs.has(src)) {
        seenSrcs.add(src);
        try {
          const res = await fetch(src, { method: 'GET' });
          if (!res.ok) bad.push(`${src} (${res.status})`);
        } catch {
          bad.push(`${src} (fetch-error)`);
        }
      }
    }
    return bad;
  });
  expect(broken, `Broken images on ${contextLabel}: ${broken.join(', ')}`).toEqual([]);
}

test.describe('Full Storefront Pass (copy, policies, footer, redirects, shop, search, product, cart, quote, wholesale)', () => {
  test('Copy consistency, footer links, redirects, and no console/hydration errors or broken images', async ({
    page,
    request,
  }, testInfo) => {
    const { consoleErrors, pageErrors } = attachErrorCollectors(page);
    const isMobile = testInfo.project.name === 'mobile-375';

    // 1. Home page: copy consistency + footer + no broken images
    await page.goto(`${BASE_URL}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(500);

    const bodyText = await page.locator('body').innerText();
    expect(bodyText).not.toContain('24/7 Support');
    expect(bodyText).not.toContain('live courier tracking nationwide');
    expect(bodyText).toContain('Dispatched within 24 hours');

    // Footer Customer Care / Information links
    const footer = page.locator('footer').first();
    await footer.scrollIntoViewIfNeeded();
    const footerText = await footer.innerText();
    expect(footerText).toContain('Contact Us');
    expect(footerText).toContain('Shipping & Return Policy');
    expect(footerText).toContain('Privacy Policy');
    expect(footerText).toContain('Terms & Conditions');
    expect(footerText).not.toContain('Track Order');
    expect(footerText).not.toContain('FAQ');

    await assertNoBrokenImages(page, '/');

    // 2. Shipping & Returns policy page: 7-day wording + dynamic admin payment methods (no hard-coded Credit/Debit Card)
    await page.goto(`${BASE_URL}/shipping-returns`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(400);
    const fullPageText = await page.locator('body').innerText();
    expect(fullPageText).not.toContain('24/7 Support');
    if (!isMobile) {
      expect(fullPageText).toContain('Support: Mon–Sat 10am–10pm');
    }
    const policyText = await page.locator('main, body').first().innerText();
    expect(policyText).toContain('7-day return/replacement for damaged, defective or wrong items');
    expect(policyText).toContain('Cash on Delivery');
    expect(policyText).not.toMatch(/Credit\s*\/\s*Debit\s*Card/i);
    await assertNoBrokenImages(page, '/shipping-returns');

    // 3. Permanent redirects
    for (const [from, expectedTo] of [
      ['/track-order', '/contact'],
      ['/faq', '/contact'],
      ['/about', '/contact'],
      ['/shipping-policy', '/shipping-returns'],
      ['/refund-policy', '/shipping-returns'],
      ['/return-policy', '/shipping-returns'],
    ] as const) {
      const res = await request.get(`${BASE_URL}${from}`, { maxRedirects: 0 });
      expect([301, 308]).toContain(res.status());
      expect(res.headers()['location']).toContain(expectedTo);
    }

    // 4. Privacy, Terms, Contact
    for (const route of ['/privacy-policy', '/terms', '/contact']) {
      await page.goto(`${BASE_URL}${route}`, { waitUntil: 'domcontentloaded' });
      await expect(page.locator('h1').first()).toBeVisible();
      await assertNoBrokenImages(page, route);
    }

    expect(pageErrors, `Page errors: ${pageErrors.join(' | ')}`).toEqual([]);
    const hydrationErrors = consoleErrors.filter((e) => /hydration|did not match|Minified React error/i.test(e));
    expect(hydrationErrors, `Hydration errors: ${hydrationErrors.join(' | ')}`).toEqual([]);
    expect(consoleErrors, `Console errors: ${consoleErrors.join(' | ')}`).toEqual([]);
  });

  test('Shop, search, product detail, cart, and checkout quote work cleanly', async ({ page, request }) => {
    const { consoleErrors, pageErrors } = attachErrorCollectors(page);

    // Shop
    await page.goto(`${BASE_URL}/shop`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('h1').first()).toBeVisible();
    await assertNoBrokenImages(page, '/shop');

    // Search
    await page.goto(`${BASE_URL}/search?q=case`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('h1').first()).toBeVisible();

    // Open first product from /shop
    await page.goto(`${BASE_URL}/shop`, { waitUntil: 'domcontentloaded' });
    const firstProductLink = page.locator('a[href^="/product/"], a[href^="/p/"]').first();
    await expect(firstProductLink).toBeVisible({ timeout: 10_000 });
    await firstProductLink.click();
    await expect(page).toHaveURL(/\/(product|p)\//, { timeout: 10_000 });
    await page.waitForLoadState('load');
    await expect(page.locator('h1').first()).toBeVisible();
    await assertNoBrokenImages(page, page.url());

    // Add to cart
    const addToCartBtn = page.getByRole('button', { name: /add to cart/i }).first();
    if (await addToCartBtn.isVisible().catch(() => false)) {
      await addToCartBtn.click();
      await page.waitForTimeout(400);
    }

    // Cart page
    await page.goto(`${BASE_URL}/cart`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('h1, h2').first()).toBeVisible();

    // Checkout page
    await page.goto(`${BASE_URL}/checkout`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('h1, h2').first()).toBeVisible();

    // Quote API check using a real product from /api/products
    const prodRes = await request.get(`${BASE_URL}/api/products?limit=1`);
    expect(prodRes.status()).toBe(200);
    const prodJson = await prodRes.json();
    const firstProd = prodJson?.products?.[0];
    if (firstProd?.id) {
      const quoteRes = await request.post(`${BASE_URL}/api/orders/quote`, {
        data: { items: [{ productId: firstProd.id, quantity: 1 }] },
      });
      expect(quoteRes.status()).toBe(200);
      const quoteJson = await quoteRes.json();
      expect(quoteJson.success).toBe(true);
      expect(typeof quoteJson.quote?.total).toBe('number');
    }

    // Validate server-rendered JSON-LD without JavaScript (raw HTML fetch)
    const extractJsonLd = (html: string): Array<Record<string, unknown>> => {
      const matches = Array.from(html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi));
      const parsed: Array<Record<string, unknown>> = [];
      for (const m of matches) {
        const val = JSON.parse(m[1]);
        if (Array.isArray(val)) parsed.push(...val);
        else parsed.push(val);
      }
      return parsed;
    };

    const homeHtml = await (await request.get(`${BASE_URL}/`)).text();
    const homeSchemas = extractJsonLd(homeHtml);
    expect(homeSchemas.some((s) => s['@type'] === 'ItemList')).toBe(true);

    if (firstProd?.slug) {
      const prodHtml = await (await request.get(`${BASE_URL}/product/${encodeURIComponent(firstProd.slug)}`)).text();
      const prodSchemas = extractJsonLd(prodHtml);
      const prodLd = prodSchemas.find((s) => s['@type'] === 'Product');
      expect(prodLd).toBeTruthy();
      expect(prodLd?.name).toBeTruthy();
      expect(prodLd?.sku).toBeTruthy();
      expect((prodLd?.offers as Record<string, unknown>)?.priceCurrency).toBe('PKR');
      expect((prodLd?.offers as Record<string, unknown>)?.availability).toMatch(/^https:\/\/schema\.org\//);
    }

    const catSlug = firstProd?.categorySlug || 'adapters';
    const catHtml = await (await request.get(`${BASE_URL}/category/${encodeURIComponent(catSlug)}`)).text();
    const catSchemas = extractJsonLd(catHtml);
    expect(catSchemas.some((s) => s['@type'] === 'ItemList')).toBe(true);

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test('Wholesale form validates Pakistani WhatsApp and builds correct wa.me URL', async ({ page }) => {
    const { consoleErrors, pageErrors } = attachErrorCollectors(page);

    await page.goto(`${BASE_URL}/`, { waitUntil: 'domcontentloaded' });
    const section = page.locator('[data-wholesale-section]').first();
    await section.scrollIntoViewIfNeeded();
    await expect(section).toBeVisible();

    // Invalid WhatsApp number -> shows validation error
    await section.locator('input[name="name"]').fill('Ali Khan');
    await section.locator('input[name="shopName"]').fill('Khan Mobile Zone');
    await section.locator('input[name="city"]').fill('Lahore');
    await section.locator('input[name="whatsapp"]').fill('12345');
    await section.getByRole('button', { name: /send on whatsapp/i }).click();
    await expect(section.getByText(/valid Pakistani WhatsApp/i)).toBeVisible({ timeout: 5_000 });

    // Intercept window.open so we capture the exact wa.me URL without opening an external popup
    await page.evaluate(() => {
      (window as unknown as { __openedWaUrl?: string }).__openedWaUrl = '';
      window.open = ((url?: string | URL) => {
        (window as unknown as { __openedWaUrl?: string }).__openedWaUrl = String(url || '');
        return null;
      }) as typeof window.open;
    });

    const uniqueShop = `Test Shop ${Date.now()}`;
    await section.locator('input[name="name"]').fill('Bilal Ahmed');
    await section.locator('input[name="shopName"]').fill(uniqueShop);
    await section.locator('input[name="city"]').fill('Mandi Bahauddin');
    await section.locator('input[name="whatsapp"]').fill('03001234567');
    await section.getByRole('button', { name: /send on whatsapp/i }).click();

    await expect(section.locator('a[href^="https://wa.me/"]')).toBeVisible({ timeout: 10_000 });
    const openedUrl = await page.evaluate(
      () => (window as unknown as { __openedWaUrl?: string }).__openedWaUrl || ''
    );
    expect(openedUrl).toMatch(/^https:\/\/wa\.me\/92\d+\?text=/);
    const decoded = decodeURIComponent(openedUrl);
    expect(decoded).toContain('Bilal Ahmed');
    expect(decoded).toContain(uniqueShop);
    expect(decoded).toContain('Mandi Bahauddin');
    expect(decoded).toContain('03001234567');

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});

test.describe('Local Test DB Full Flows (auth, COD & online orders with screenshot, wholesale inquiry in admin, admin screens)', () => {
  test.skip(!HAS_LOCAL_DB, 'Runs only when E2E_LOCAL_DB=1 (seeded local SQLite test DB)');

  test('Customer register + login, COD order, online order with screenshot, and full Admin pass', async ({
    page,
    request,
  }, testInfo) => {
    const { consoleErrors, pageErrors } = attachErrorCollectors(page);
    const runTag = `${testInfo.project.name}-${Date.now()}`;
    const uniquePhone = `0300${String(Date.now()).slice(-7)}`;

    // 1. Customer register & login
    const custEmail = `e2e-${runTag}@example.com`;
    await page.goto(`${BASE_URL}/account/register`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('form').first()).toBeVisible();
    const regRes = await request.post(`${BASE_URL}/api/auth/customer/register`, {
      data: {
        fullName: 'E2E Buyer',
        email: custEmail,
        phone: uniquePhone,
        password: 'TestUser123!',
      },
    });
    expect(regRes.status()).toBe(201);

    await page.goto(`${BASE_URL}/account/login`, { waitUntil: 'domcontentloaded' });
    const loginForm = page.locator('main form').first();
    await loginForm.locator('input[type="email"], input[name="email"], input[type="text"]').first().fill(custEmail);
    await loginForm.locator('input[type="password"]').first().fill('TestUser123!');
    await loginForm.getByRole('button', { name: /sign in|log in/i }).first().click();
    await page.waitForTimeout(1200);

    // 2. Place local COD order via /api/orders
    const prodRes = await request.get(`${BASE_URL}/api/products?limit=2`);
    const prodJson = await prodRes.json();
    const testProd = prodJson.products[0];
    const testProd2 = prodJson.products[1] || testProd;
    expect(testProd?.id).toBeTruthy();

    const codOrderRes = await request.post(`${BASE_URL}/api/orders`, {
      headers: { origin: BASE_URL },
      data: {
        customer: {
          firstName: 'COD',
          lastName: 'Tester',
          email: custEmail,
          phone: uniquePhone,
        },
        shippingAddress: {
          street: 'Street 1, Mandi Bahauddin',
          city: 'Mandi Bahauddin',
          postalCode: '50400',
          country: 'Pakistan',
        },
        items: [{ productId: testProd.id, quantity: 1 }],
        paymentMethodId: 'cod',
      },
    });
    expect(codOrderRes.status()).toBe(201);
    const codOrder = await codOrderRes.json();
    expect(codOrder.success).toBe(true);
    expect(codOrder.order?.id).toBeTruthy();

    // 3. Submit wholesale inquiry so we verify it in Admin Inquiries
    const whShop = `E2E Wholesale ${runTag}`;
    const whRes = await request.post(`${BASE_URL}/api/wholesale-inquiry`, {
      headers: { origin: BASE_URL },
      data: {
        name: 'Shopkeeper E2E',
        shopName: whShop,
        city: 'Gujrat',
        whatsapp: '03017654321',
        website: '',
      },
    });
    expect(whRes.status()).toBe(201);

    // 4. Admin login via UI (/admin/login)
    await page.goto(`${BASE_URL}/admin/login`, { waitUntil: 'load' });
    await page.waitForTimeout(500);
    await page.locator('input[type="email"], input[name="email"]').first().fill('owner@alhamd.test');
    await page.locator('input[type="password"]').first().fill('TestAdmin123!');
    await page.getByRole('button', { name: /sign in|login/i }).first().click();
    await expect(page).toHaveURL(/\/admin\/dashboard/, { timeout: 20_000 });

    // Grab admin cookies + CSRF token from page context for admin API calls
    const sessionRes = await page.request.get(`${BASE_URL}/api/admin/session`);
    expect(sessionRes.status()).toBe(200);
    const sessionJson = await sessionRes.json();
    const csrfToken = sessionJson.csrfToken || '';

    // 5. Place online order (Easypaisa) with payment proof screenshot upload (as retail or wholesale)
    // First ensure Easypaisa is enabled for RETAIL or create a wholesale customer order via admin/customer
    // Let's upload payment proof screenshot for an existing online order or create a wholesale user + online order
    const proofUploadRes = await page.request.post(`${BASE_URL}/api/orders/payment-proof`, {
      headers: { origin: BASE_URL },
      multipart: {
        file: {
          name: 'proof.png',
          mimeType: 'image/png',
          buffer: TINY_PNG,
        },
      },
    });
    expect([200, 201]).toContain(proofUploadRes.status());
    const proofJson = await proofUploadRes.json();
    expect(proofJson.success).toBe(true);
    const proofId = proofJson.proofId || proofJson.id;
    expect(proofId).toBeTruthy();

    // Ensure Easypaisa allows RETAIL in test DATA_DIR so guest/retail checkout can submit an online order with screenshot
    const pmGetRes = await page.request.get(`${BASE_URL}/api/admin/payment-methods`);
    expect(pmGetRes.status()).toBe(200);
    const pmJson = await pmGetRes.json();
    const updatedMethods = (pmJson.methods || []).map((m: Record<string, unknown>) =>
      m.id === 'easypaisa'
        ? { ...m, enabled: true, allowedCustomerTypes: ['RETAIL', 'WHOLESALE', 'SUPER_WHOLESALE'] }
        : m
    );
    const pmSaveRes = await page.request.post(`${BASE_URL}/api/admin/payment-methods`, {
      headers: { 'x-csrf-token': csrfToken, origin: BASE_URL },
      data: { methods: updatedMethods },
    });
    expect(pmSaveRes.status()).toBe(200);

    const onlinePhone = `0302${String(Date.now()).slice(-7)}`;
    const onlineOrderRes = await request.post(`${BASE_URL}/api/orders`, {
      headers: { origin: BASE_URL },
      data: {
        customer: {
          firstName: 'Online',
          lastName: 'Buyer',
          email: `online-${runTag}@example.com`,
          phone: onlinePhone,
        },
        shippingAddress: {
          street: 'Hall Road, Lahore',
          city: 'Lahore',
          postalCode: '54000',
          country: 'Pakistan',
        },
        items: [{ productId: testProd2.id, quantity: 1 }],
        paymentMethodId: 'easypaisa',
        paymentReference: '10982736451',
        paymentProofId: proofId,
      },
    });
    expect([200, 201]).toContain(onlineOrderRes.status());
    const onlineOrder = await onlineOrderRes.json();
    expect(onlineOrder.success).toBe(true);
    const onlineOrderId = onlineOrder.order.id;

    // 6. Admin: verify payment on the online order
    const verifyPayRes = await page.request.post(`${BASE_URL}/api/admin/orders/${encodeURIComponent(onlineOrderId)}/payment`, {
      headers: { 'x-csrf-token': csrfToken, origin: BASE_URL },
      data: { action: 'verify' },
    });
    expect(verifyPayRes.status()).toBe(200);

    // 7. Admin UI screens: Dashboard, Orders, Home Carousel (auto/manual), Payment Methods, Inquiries (Wholesale filter), Settings (WhatsApp)
    await page.goto(`${BASE_URL}/admin/dashboard`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('h1, h2').first()).toBeVisible();

    await page.goto(`${BASE_URL}/admin/orders`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByText(/Payment pending/i).first()).toBeVisible({ timeout: 15_000 });
    await page.locator('button, [role="tab"]').filter({ hasText: /^Packing/i }).first().click();
    await expect(page.locator('body')).toContainText(onlineOrderId, { timeout: 10_000 });

    // Home Carousel: check auto & manual mode
    await page.goto(`${BASE_URL}/admin/home-carousel`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('h1').filter({ hasText: /Home Carousel/i }).first()).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: /Manual/i }).first().click();
    await page.waitForTimeout(200);
    await page.getByRole('button', { name: /Automatic/i }).first().click();
    await page.waitForTimeout(200);

    // Payment Methods
    await page.goto(`${BASE_URL}/admin/payment-methods`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('body')).toContainText('Cash on Delivery');
    await expect(page.locator('body')).toContainText('Easypaisa');

    // Inquiries: Wholesale filter & label
    await page.goto(`${BASE_URL}/admin/inquiries`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('body')).toContainText(whShop, { timeout: 10_000 });
    await expect(page.locator('body')).toContainText('Wholesale');

    // Settings: WhatsApp number setting
    await page.goto(`${BASE_URL}/admin/settings`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('body')).toContainText(/WhatsApp/i);

    expect(pageErrors, `Page errors: ${pageErrors.join(' | ')}`).toEqual([]);
    const hydrationErrors = consoleErrors.filter((e) => /hydration|did not match|Minified React error/i.test(e));
    expect(hydrationErrors, `Hydration errors: ${hydrationErrors.join(' | ')}`).toEqual([]);
  });
});

