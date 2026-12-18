import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { NextRequest } from 'next/server';
import { createLocalTestDb, seedSyntheticMoneyFixtures } from '../helpers/localTestDb';

/**
 * Admin hides About / Contact / Deals → saved → storefront menu data no longer contains them
 * (server layout data, public /api/navigation as used by the Header, desktop + mobile).
 * DATA_DIR is a throw-away temp folder (never data/).
 */
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'alhamd-nav-'));
process.env.DATA_DIR = TMP;
process.env.SESSION_SECRET = 'test-navigation-visibility-secret-32ch!';

describe('Navigation visibility after admin save (Local Test DB)', () => {
  let dbHandle: ReturnType<typeof createLocalTestDb>;
  let ownerCookie = '';

  const pages = [
    { id: 'about', slug: 'about', title: 'About Us', status: 'Published', order: 1, showInHeader: true, showInMobile: true },
    { id: 'contact', slug: 'contact', title: 'Contact', status: 'Published', order: 2, showInHeader: true, showInMobile: true },
    { id: 'faq', slug: 'faq', title: 'FAQ', status: 'Published', order: 3, showInHeader: false, showInMobile: true },
  ] as any[];

  before(async () => {
    dbHandle = createLocalTestDb();
    seedSyntheticMoneyFixtures(dbHandle.db);
    dbHandle.db.exec(`
      INSERT OR REPLACE INTO staff_users (id, name, email, password_hash, salt, role, permissions, status, is_owner)
      VALUES ('staff-owner-nav', 'Owner', 'owner@nav.test', 'h', 's', 'SUPER_ADMIN', '["*"]', 'active', 1);
    `);
    const { createSignedSessionToken, COOKIE_NAME } = await import('../../lib/db/sessionToken');
    ownerCookie = `${COOKIE_NAME}=${createSignedSessionToken({ id: 'staff-owner-nav', email: 'owner@nav.test', role: 'SUPER_ADMIN', isOwner: true, sessionVersion: 1 } as any)}`;
  });

  after(async () => {
    await dbHandle.pool.end();
    fs.rmSync(TMP, { recursive: true, force: true });
  });

  it('excludes removed nav entries and hides toggled nav items across layout and Header', async () => {
    const { readPersistentNavigation } = await import('../../lib/db/navigationStorage');
    const { buildHeaderNavigation } = await import('../../lib/navigation/headerNav');
    const { POST: adminSave } = await import('../../app/api/admin/navigation/route');
    const { GET: publicNav } = await import('../../app/api/navigation/route');

    const start = readPersistentNavigation();
    const before = buildHeaderNavigation(start, pages).navItems.map((n) => n.href);
    for (const removed of ['/about', '/contact', '/deals', '/faq', '/track-order']) {
      assert.ok(!before.includes(removed), `${removed} must not appear in navigation`);
    }

    const HIDE = ['/new-arrivals', '/best-sellers', '/categories'];
    for (const href of HIDE) assert.ok(before.includes(href), `${href} visible at start`);

    const updated = start.map((n) => (HIDE.includes(n.href) ? { ...n, visible: false } : n));
    const res = await adminSave(
      new NextRequest('http://localhost:3000/api/admin/navigation', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000', host: 'localhost:3000', cookie: ownerCookie },
        body: JSON.stringify({ items: updated }),
      })
    );
    assert.equal(res.status, 200);

    // Persisted (DATA_DIR navigation.json) with the flags
    const saved = readPersistentNavigation();
    for (const href of HIDE) assert.equal(saved.find((n) => n.href === href)?.visible, false, `${href} saved hidden`);

    // Root layout data (desktop menu) and mobile drawer
    const layout = buildHeaderNavigation(saved, pages);
    for (const href of HIDE) assert.ok(!layout.navItems.some((n) => n.href === href), `${href} not in header menu`);
    assert.ok(!layout.mobilePages.some((p) => p.slug === 'about' || p.slug === 'contact' || p.slug === 'faq'), 'removed pages not in mobile drawer');
    assert.ok(layout.navItems.length > 0);

    // Public API the Header re-checks: all items with flags, never cached for long
    const apiRes = await publicNav(new NextRequest('http://localhost:3000/api/navigation'));
    const api = await apiRes.json();
    for (const href of HIDE) assert.equal(api.items.find((n: any) => n.href === href)?.visible, false);
    assert.match(apiRes.headers.get('cache-control') || '', /s-maxage=5\b/);
    const header = buildHeaderNavigation(api.items, pages).navItems.map((n) => n.href);
    for (const href of HIDE) assert.ok(!header.includes(href), `${href} not in browser Header menu`);

    // Turning them back on shows them again
    await adminSave(
      new NextRequest('http://localhost:3000/api/admin/navigation', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000', host: 'localhost:3000', cookie: ownerCookie },
        body: JSON.stringify({ items: start }),
      })
    );
    const again = buildHeaderNavigation(readPersistentNavigation(), pages).navItems.map((n) => n.href);
    for (const href of HIDE) assert.ok(again.includes(href), `${href} visible again`);
  });

  it('unpublished page is not added to the menu', async () => {
    const { buildHeaderNavigation } = await import('../../lib/navigation/headerNav');
    const nav = buildHeaderNavigation(
      [{ id: 'n1', label: 'Shop', href: '/shop', displayOrder: 1, visible: true }],
      [{ id: 'p', slug: 'promo', title: 'Promo', status: 'Draft', order: 1, showInHeader: true, showInMobile: true }] as any
    );
    assert.deepEqual(nav.navItems.map((n) => n.href), ['/shop']);
    assert.equal(nav.mobilePages.length, 0);
  });
});
