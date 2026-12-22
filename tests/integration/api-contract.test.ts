import '../helpers/localTestDb';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { GET as getLlmsTxt } from '../../app/llms.txt/route';
import { GET as getRobotsTxt } from '../../app/robots.txt/route';
import { POST as postOrders } from '../../app/api/orders/route';
import { GET as getAdminProducts } from '../../app/api/admin/products/route';
import { POST as postAdminPromotions } from '../../app/api/admin/promotions/route';

describe('API Contracts & Migration Schema Integration', () => {
  it('schema.sql and additive migrations exist and contain valid SQL DDL', () => {
    const schemaPath = path.resolve(process.cwd(), 'scripts/migrations/schema.sql');
    assert.equal(fs.existsSync(schemaPath), true);
    const sql = fs.readFileSync(schemaPath, 'utf8');
    assert.match(sql, /CREATE TABLE IF NOT EXISTS\s+`?products`?/i);
    assert.match(sql, /CREATE TABLE IF NOT EXISTS\s+`?orders`?/i);
    assert.match(sql, /CREATE TABLE IF NOT EXISTS\s+`?categories`?/i);
    assert.match(sql, /CREATE TABLE IF NOT EXISTS\s+`?brands`?/i);
  });

  it('/llms.txt returns text/plain store summary without wholesale prices', async () => {
    const res = await getLlmsTxt();
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') || '', /text\/plain/i);
    const text = await res.text();
    assert.match(text, /AL-HAMD/i);
    assert.equal(/super_wholesale_price/i.test(text), false);
  });

  it('/robots.txt returns valid robots directives with Sitemap', async () => {
    const res = await getRobotsTxt();
    assert.equal(res.status, 200);
    const text = await res.text();
    assert.match(text, /User-agent:/i);
    assert.match(text, /Sitemap:/i);
  });

  it('GET /api/admin/products rejects unauthenticated requests with 401', async () => {
    const req = new NextRequest('http://localhost:3000/api/admin/products', { method: 'GET' });
    const res = await getAdminProducts(req);
    assert.equal(res.status, 401);
  });

  it('POST /api/admin/promotions rejects cross-origin CSRF requests with 403', async () => {
    const req = new NextRequest('https://alhamdshop.com/api/admin/promotions', {
      method: 'POST',
      headers: {
        origin: 'https://evil.example',
        host: 'alhamdshop.com',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ code: 'HACK' }),
    });
    const res = await postAdminPromotions(req);
    assert.equal(res.status, 403);
  });

  it('POST /api/orders rejects unconfigured DB / invalid payload cleanly', async () => {
    const req = new NextRequest('http://localhost:3000/api/orders', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        items: [{ productId: 'p1', quantity: 1, price: 1 }],
        customer: { firstName: 'Test', phone: '03001234567' },
        paymentMethodId: 'cod',
      }),
    });
    const res = await postOrders(req);
    assert.ok([400, 503].includes(res.status));
  });

  it('POST /api/orders returns 400 (not 500) on invalid JSON', async () => {
    const req = new NextRequest('http://localhost:3000/api/orders', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
      body: '{invalid-json',
    });
    const res = await postOrders(req);
    assert.equal(res.status, 400);
  });

  it('GET /api/products validates sort whitelist and page >= 1 with 400', async () => {
    const { GET: getProducts } = await import('../../app/api/products/route');
    const badSort = await getProducts(new NextRequest('http://localhost:3000/api/products?sort=drop_table'));
    assert.equal(badSort.status, 400);
    const badPage = await getProducts(new NextRequest('http://localhost:3000/api/products?page=0'));
    assert.equal(badPage.status, 400);
  });
});

