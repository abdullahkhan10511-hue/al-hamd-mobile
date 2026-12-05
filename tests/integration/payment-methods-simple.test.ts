import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import { NextRequest } from 'next/server';
import { createLocalTestDb, seedSyntheticMoneyFixtures } from '../helpers/localTestDb';

/**
 * Simple payment methods: save + load of the simple fields (show, name, who, details),
 * every other saved value preserved, Details built once from older fields, plain text max 2,000,
 * checkout shows the selected method's Details. DATA_DIR is a temp folder (never data/).
 */
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'alhamd-pm-simple-'));
process.env.DATA_DIR = path.join(TMP, 'data');
process.env.SESSION_SECRET = 'test-payment-methods-simple-secret-32!!';

const OLD_CONFIG = {
  methods: [
    {
      id: 'easypaisa', name: 'Easypaisa', type: 'wallet', enabled: true, displayOrder: 2, requiresReference: true,
      description: 'Mobile wallet', instructions: 'Send the full amount.', merchantName: 'Test Shop', merchantIdentifier: '0300-1234567',
      accountNameLabel: 'Account Title', accountNumberLabel: 'Easypaisa Number', badgeText: 'FAST', minReferenceLength: 8,
      warningMessage: 'Never share your PIN', allowedCustomerTypes: ['RETAIL', 'WHOLESALE'], createdAt: '2026-01-01', updatedAt: '2026-01-01',
    },
    {
      id: 'cod', name: 'Cash on Delivery', type: 'cod', enabled: true, displayOrder: 1, requiresReference: false,
      description: 'Pay on delivery', instructions: 'Pay the rider in cash.', allowedCustomerTypes: ['RETAIL'], createdAt: '2026-01-01', updatedAt: '2026-01-01',
    },
  ],
  security: { securityNotice: 'Official numbers only', processingMessage: '', manualVerificationEnabled: true, sectionHeading: 'Payment' },
};

describe('Simple payment methods (admin + checkout)', () => {
  let dbHandle: ReturnType<typeof createLocalTestDb>;
  let ownerCookie = '';

  before(async () => {
    fs.mkdirSync(process.env.DATA_DIR!, { recursive: true });
    fs.writeFileSync(path.join(process.env.DATA_DIR!, 'payment-methods.json'), JSON.stringify(OLD_CONFIG));
    dbHandle = createLocalTestDb();
    seedSyntheticMoneyFixtures(dbHandle.db);
    dbHandle.db.exec(`
      INSERT OR REPLACE INTO staff_users (id, name, email, password_hash, salt, role, permissions, status, is_owner)
      VALUES ('staff-owner-pm', 'Owner', 'owner@pm.test', 'h', 's', 'SUPER_ADMIN', '["*"]', 'active', 1);
    `);
    const { createSignedSessionToken, COOKIE_NAME } = await import('../../lib/db/sessionToken');
    ownerCookie = `${COOKIE_NAME}=${createSignedSessionToken({ id: 'staff-owner-pm', email: 'owner@pm.test', role: 'SUPER_ADMIN', isOwner: true, sessionVersion: 1 } as any)}`;
  });

  after(async () => {
    await dbHandle.pool.end();
    fs.rmSync(TMP, { recursive: true, force: true });
  });

  const save = async (methods: unknown[]) => {
    const { POST } = await import('../../app/api/admin/payment-methods/route');
    return POST(
      new NextRequest('http://localhost:3000/api/admin/payment-methods', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000', host: 'localhost:3000', cookie: ownerCookie },
        body: JSON.stringify({ methods }),
      })
    );
  };

  it('details are built once from the older fields when missing', async () => {
    const { readPersistentPaymentConfig } = await import('../../lib/db/paymentMethodsStorage');
    const ep = readPersistentPaymentConfig().methods.find((m) => m.id === 'easypaisa')!;
    assert.equal(ep.details, 'Send the full amount.\n\nAccount Title: Test Shop\nEasypaisa Number: 0300-1234567');
    const cod = readPersistentPaymentConfig().methods.find((m) => m.id === 'cod')!;
    assert.equal(cod.details, 'Pay the rider in cash.');
  });

  it('saving only the simple fields keeps every other saved value and the internal id', async () => {
    const res = await save([
      { id: 'easypaisa', name: 'Easypaisa (mobile)', enabled: false, allowedCustomerTypes: ['RETAIL'], details: 'Line 1\r\nLine 2\u0007\n  Line 3' },
    ]);
    assert.equal(res.status, 200, JSON.stringify(await res.clone().json()));
    const { readPersistentPaymentConfig } = await import('../../lib/db/paymentMethodsStorage');
    const cfg = readPersistentPaymentConfig();
    const ep = cfg.methods.find((m) => m.id === 'easypaisa')!;
    assert.equal(ep.name, 'Easypaisa (mobile)');
    assert.equal(ep.enabled, false);
    assert.deepEqual(ep.allowedCustomerTypes, ['RETAIL']);
    assert.equal(ep.details, 'Line 1\nLine 2\n  Line 3', 'line breaks kept, control chars removed');
    // Advanced values untouched
    assert.equal(ep.type, 'wallet');
    assert.equal(ep.badgeText, 'FAST');
    assert.equal(ep.minReferenceLength, 8);
    assert.equal(ep.merchantIdentifier, '0300-1234567');
    assert.equal(ep.warningMessage, 'Never share your PIN');
    assert.equal(ep.instructions, 'Send the full amount.');
    // Methods not sent and global notices are kept
    assert.ok(cfg.methods.find((m) => m.id === 'cod'));
    assert.equal(cfg.security.securityNotice, 'Official numbers only');
    assert.equal(cfg.security.sectionHeading, 'Payment');
  });

  it('validation: at least one customer type, a name, details max 2,000 characters', async () => {
    assert.equal((await save([{ id: 'cod', allowedCustomerTypes: [] }])).status, 400);
    assert.equal((await save([{ id: 'cod', name: '   ' }])).status, 400);
    assert.equal((await save([{ id: 'cod', details: 'x'.repeat(2001) }])).status, 400);
    assert.equal((await save([{ id: 'cod', details: 'x'.repeat(2000) }])).status, 200);
    assert.equal((await save([{ id: 'cod', details: 'Pay the rider in cash.' }])).status, 200);
  });

  it('checkout API returns each enabled method with its Details', async () => {
    await save([{ id: 'easypaisa', enabled: true }]);
    const { GET } = await import('../../app/api/payment-methods/route');
    const data = await (await GET(new NextRequest('http://localhost:3000/api/payment-methods'))).json();
    const ep = data.methods.find((m: any) => m.id === 'easypaisa');
    assert.equal(ep.details, 'Line 1\nLine 2\n  Line 3');
    assert.equal(data.methods.find((m: any) => m.id === 'cod').details, 'Pay the rider in cash.');
  });

  it('checkout shows the selected method details as plain text (HTML escaped, line breaks kept)', () => {
    const out = path.join(TMP, 'details.json');
    const r = spawnSync(`npx tsx tests/helpers/renderPaymentDetails.tsx "${out}"`, { cwd: process.cwd(), shell: true, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr || r.stdout);
    const html = JSON.parse(fs.readFileSync(out, 'utf8'));
    assert.match(html.easypaisa, /data-method-id="easypaisa"/);
    assert.match(html.easypaisa, /whitespace-pre-line/);
    assert.match(html.easypaisa, /Account name: Test Shop\nNumber: 0300-0000000/);
    assert.doesNotMatch(html.easypaisa, /<script>/);
    assert.match(html.easypaisa, /&lt;script&gt;/);
    // Older method without Details: built from instructions + account
    assert.match(html.jazzcash, /Send money to the number below\n\nAccount name: Test Shop\nAccount number: 0301-1111111/);
    assert.match(html.cod, /Pay the rider in cash\./);
    assert.equal(html.card, '', 'empty details render nothing');
  });
});
