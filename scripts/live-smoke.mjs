/**
 * Read-only GET-only Live Smoke Check for https://alhamdshop.com
 *
 * SAFETY:
 * - Strictly sends GET requests only.
 * - Never POSTs, never logs in, never modifies state, never creates orders.
 *
 * Usage:
 *   node scripts/live-smoke.mjs
 *   LIVE_BASE_URL=http://localhost:3000 node scripts/live-smoke.mjs
 */

const BASE_URL = (process.env.LIVE_BASE_URL || 'https://alhamdshop.com').replace(/\/$/, '');

const failures = [];
const warnings = [];

async function fetchGet(url, label) {
  const start = Date.now();
  const res = await fetch(url, {
    method: 'GET',
    headers: { 'User-Agent': 'AlHamd-LiveSmoke/1.0 (GET-only)' },
    redirect: 'follow',
  });
  const ms = Date.now() - start;
  if (ms > 3000) {
    warnings.push(`[SLOW ${ms}ms] ${label} (${url})`);
  }
  if (res.status >= 400) {
    failures.push(`[HTTP ${res.status}] ${label} (${url})`);
  }
  res._elapsedMs = ms;
  return res;
}

function extractImageSrcs(html) {
  const srcs = new Set();
  const imgRegex = /<img[^>]+src=["']([^"']+)["']/gi;
  let match;
  while ((match = imgRegex.exec(html)) !== null) {
    const raw = match[1];
    if (!raw || raw.startsWith('data:') || raw.startsWith('/_next/image')) continue;
    srcs.add(raw);
  }
  return Array.from(srcs);
}

async function checkImagesOnPage(html, pageLabel, checkedImages) {
  const srcs = extractImageSrcs(html).slice(0, 15);
  for (const src of srcs) {
    const absUrl = src.startsWith('http') ? src : `${BASE_URL}${src.startsWith('/') ? '' : '/'}${src}`;
    if (checkedImages.has(absUrl)) continue;
    checkedImages.add(absUrl);
    try {
      const res = await fetch(absUrl, { method: 'GET', redirect: 'follow' });
      if (res.status === 404 || res.status >= 400) {
        failures.push(`[IMAGE ${res.status}] ${absUrl} referenced on ${pageLabel}`);
      }
    } catch (err) {
      warnings.push(`[IMAGE ERR] ${absUrl} on ${pageLabel}: ${err.message}`);
    }
  }
}

async function main() {
  console.log(`=== AL-HAMD LIVE SMOKE (GET-ONLY) -> ${BASE_URL} ===`);
  const checkedImages = new Set();

  // 1. Core endpoints
  for (const path of ['/', '/shop', '/new-arrivals', '/best-sellers', '/categories', '/brands', '/sitemap.xml', '/robots.txt', '/llms.txt']) {
    const url = `${BASE_URL}${path}`;
    const res = await fetchGet(url, path);
    const body = await res.text();
    if (path !== '/sitemap.xml' && path !== '/robots.txt' && path !== '/llms.txt') {
      if (body.includes('Application error: a client-side exception') || body.includes('__next_error__')) {
        failures.push(`[RUNTIME ERROR] Error boundary detected on ${path}`);
      }
      await checkImagesOnPage(body, path, checkedImages);
    }
    console.log(`GET ${path} -> ${res.status} (${res._elapsedMs}ms)`);
  }

  // 2. Fetch ALL categories & check every category page
  const catRes = await fetchGet(`${BASE_URL}/api/categories`, '/api/categories');
  if (catRes.ok) {
    const catJson = await catRes.json().catch(() => ({}));
    const cats = Array.isArray(catJson.categories) ? catJson.categories : [];
    console.log(`Checking ALL ${cats.length} category pages...`);
    for (const c of cats) {
      const slug = encodeURIComponent(c.slug || c.name);
      const pageUrl = `${BASE_URL}/category/${slug}`;
      const res = await fetchGet(pageUrl, `Category:${c.name}`);
      const html = await res.text();
      if ((c.productCount || 0) > 0 && /No products/i.test(html)) {
        failures.push(`[COUNT MISMATCH] Category "${c.name}" has count=${c.productCount} but page shows "No products"`);
      }
      await checkImagesOnPage(html, `/category/${slug}`, checkedImages);
      console.log(`GET /category/${slug} (count=${c.productCount ?? '?'}) -> ${res.status} (${res._elapsedMs}ms)`);
    }
  }

  // 3. Fetch ALL brands from /api/brands & check every brand page
  const brandRes = await fetchGet(`${BASE_URL}/api/brands`, '/api/brands');
  if (brandRes.ok) {
    const brandJson = await brandRes.json().catch(() => ({}));
    const brands = Array.isArray(brandJson.brands) ? brandJson.brands : [];
    console.log(`Checking ALL ${brands.length} brand pages...`);
    for (const b of brands) {
      const slug = encodeURIComponent(b.slug || b.name);
      const pageUrl = `${BASE_URL}/brand/${slug}`;
      const res = await fetchGet(pageUrl, `Brand:${b.name}`);
      const html = await res.text();
      if ((b.productCount || 0) > 0 && /No products/i.test(html)) {
        failures.push(`[COUNT MISMATCH] Brand "${b.name}" has count=${b.productCount} but page shows "No products"`);
      }
      console.log(`GET /brand/${slug} (count=${b.productCount ?? '?'}) -> ${res.status}`);
    }
  }

  // 4. Fetch 20 products from /api/products & check product pages
  const prodRes = await fetchGet(`${BASE_URL}/api/products?limit=20&page=1`, '/api/products');
  if (prodRes.ok) {
    const prodJson = await prodRes.json().catch(() => ({}));
    const prods = Array.isArray(prodJson.products) ? prodJson.products.slice(0, 20) : [];
    console.log(`Checking ${prods.length} product pages...`);
    for (const p of prods) {
      const slug = encodeURIComponent(p.slug || p.id);
      const pageUrl = `${BASE_URL}/product/${slug}`;
      const res = await fetchGet(pageUrl, `Product:${p.name}`);
      const html = await res.text();
      await checkImagesOnPage(html, `/product/${slug}`, checkedImages);
      console.log(`GET /product/${slug} -> ${res.status} (${res._elapsedMs}ms)`);
    }
  }

  console.log('\n=== SUMMARY ===');
  console.log(`Checked unique images: ${checkedImages.size}`);
  console.log(`Warnings: ${warnings.length}`);
  for (const w of warnings) console.warn('  WARN:', w);
  console.log(`Failures: ${failures.length}`);
  for (const f of failures) console.error('  FAIL:', f);

  if (failures.length > 0) {
    process.exitCode = 1;
  } else {
    console.log('LIVE SMOKE PASSED WITH 0 FAILURES.');
  }
}

main().catch((err) => {
  console.error('Fatal error in live-smoke:', err);
  process.exit(1);
});

