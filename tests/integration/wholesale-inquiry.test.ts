import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { NextRequest } from 'next/server';
import { createLocalTestDb, seedSyntheticMoneyFixtures } from '../helpers/localTestDb';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'alhamd-wholesale-inq-'));
process.env.DATA_DIR = TMP;
process.env.SESSION_SECRET = 'test-wholesale-inquiry-secret-32ch!';

describe('Wholesale inquiry API and Admin Inquiries filter (Local Test DB)', () => {
  let dbHandle: ReturnType<typeof createLocalTestDb>;
  let ownerCookie = '';

  before(async () => {
    dbHandle = createLocalTestDb();
    seedSyntheticMoneyFixtures(dbHandle.db);
    dbHandle.db.exec(`
      CREATE TABLE IF NOT EXISTS customer_inquiries (
        id TEXT PRIMARY KEY,
        reference_no TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        email TEXT,
        phone TEXT NOT NULL,
        inquiry_type TEXT NOT NULL,
        order_number TEXT,
        subject TEXT NOT NULL,
        message TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'NEW',
        priority TEXT NOT NULL DEFAULT 'NORMAL',
        admin_notes TEXT,
        resolved_at TEXT,
        resolved_by TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      INSERT OR REPLACE INTO staff_users (id, name, email, password_hash, salt, role, permissions, status, is_owner)
      VALUES ('staff-owner-wh', 'Owner', 'owner@wh.test', 'h', 's', 'SUPER_ADMIN', '["*"]', 'active', 1);
    `);
    const { createSignedSessionToken, COOKIE_NAME } = await import('../../lib/db/sessionToken');
    ownerCookie = `${COOKIE_NAME}=${createSignedSessionToken({
      id: 'staff-owner-wh',
      email: 'owner@wh.test',
      role: 'SUPER_ADMIN',
      isOwner: true,
      sessionVersion: 1,
    } as any)}`;
  });

  after(async () => {
    await dbHandle.pool.end();
    fs.rmSync(TMP, { recursive: true, force: true });
  });

  it('saves valid wholesale inquiry with type="wholesale" and returns it under admin wholesale filter', async () => {
    const { POST: submitWholesale } = await import('../../app/api/wholesale-inquiry/route');
    const { GET: adminList } = await import('../../app/api/admin/inquiries/route');

    // Insert a non-wholesale inquiry to verify filtering
    dbHandle.db.exec(`
      INSERT INTO customer_inquiries (id, reference_no, name, phone, inquiry_type, subject, message, status, priority)
      VALUES ('inq-general-1', 'INQ-2026-000001', 'Retail User', '+923001111111', 'General Question', 'Test', 'General question body', 'NEW', 'NORMAL');
    `);

    const res = await submitWholesale(
      new NextRequest('http://localhost:3000/api/wholesale-inquiry', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-forwarded-for': '203.0.113.10',
        },
        body: JSON.stringify({
          name: 'Bilal Ahmed',
          shopName: 'Bilal Telecom',
          city: 'Mandi Bahauddin',
          whatsapp: '0300-5551234',
        }),
      })
    );
    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.ok(body.referenceNumber);

    // Filter by type=wholesale in Admin Inquiries API
    const listRes = await adminList(
      new NextRequest('http://localhost:3000/api/admin/inquiries?type=wholesale', {
        headers: { cookie: ownerCookie },
      })
    );
    assert.equal(listRes.status, 200);
    const listBody = await listRes.json();
    assert.equal(listBody.success, true);
    assert.equal(listBody.inquiries.length, 1);
    assert.equal(listBody.inquiries[0].inquiryType, 'wholesale');
    assert.equal(listBody.inquiries[0].name, 'Bilal Ahmed');
    assert.ok(listBody.inquiries[0].subject.includes('Bilal Telecom'));
  });

  it('rejects invalid Pakistani WhatsApp number with 400', async () => {
    const { POST: submitWholesale } = await import('../../app/api/wholesale-inquiry/route');

    const res = await submitWholesale(
      new NextRequest('http://localhost:3000/api/wholesale-inquiry', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-forwarded-for': '203.0.113.11',
        },
        body: JSON.stringify({
          name: 'Test User',
          shopName: 'Test Shop',
          city: 'Lahore',
          whatsapp: '12345',
        }),
      })
    );
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.success, false);
  });

  it('silently ignores honeypot submissions without saving to DB', async () => {
    const { POST: submitWholesale } = await import('../../app/api/wholesale-inquiry/route');

    const countBefore = (dbHandle.db.prepare('SELECT COUNT(*) as c FROM customer_inquiries').get() as any).c;

    const res = await submitWholesale(
      new NextRequest('http://localhost:3000/api/wholesale-inquiry', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-forwarded-for': '203.0.113.12',
        },
        body: JSON.stringify({
          name: 'Bot Name',
          shopName: 'Bot Shop',
          city: 'Bot City',
          whatsapp: '03009999999',
          website: 'https://spam.example.com',
        }),
      })
    );
    assert.equal(res.status, 200);
    const countAfter = (dbHandle.db.prepare('SELECT COUNT(*) as c FROM customer_inquiries').get() as any).c;
    assert.equal(countAfter, countBefore);
  });
});

