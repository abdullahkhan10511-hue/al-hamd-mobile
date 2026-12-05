import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { NextRequest } from 'next/server';
import { createLocalTestDb, seedSyntheticMoneyFixtures } from '../helpers/localTestDb';

/**
 * One orders system on the local SQLite test DB (fake data only):
 * payment lock on the server, verify / reject (+ stock restored once), tab counts,
 * auto-cancel, COD off / retail online payment, at-least-one proof rule, private screenshots.
 * DATA_DIR and PAYMENT_PROOFS_DIR point at throw-away temp folders (never data/ or uploads/).
 */

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'alhamd-orders-wf-'));
process.env.DATA_DIR = path.join(TMP, 'data');
process.env.PAYMENT_PROOFS_DIR = path.join(TMP, 'proofs');
process.env.SESSION_SECRET = 'test-orders-workflow-secret-32chars!!!';

type Method = { id: string; name: string; type: 'cod' | 'wallet' | 'card'; enabled: boolean; allowedCustomerTypes: string[] };

function writePaymentConfig(methods: Method[], security: Record<string, unknown> = {}) {
  fs.mkdirSync(process.env.DATA_DIR!, { recursive: true });
  const full = methods.map((m, i) => ({
    description: m.name, instructions: '', badgeText: '', displayOrder: i + 1, requiresReference: m.type !== 'cod',
    referenceFormat: '', isConfigured: true, ...m,
  }));
  fs.writeFileSync(
    path.join(process.env.DATA_DIR!, 'payment-methods.json'),
    JSON.stringify({ methods: full, security: { securityNotice: '', processingMessage: '', manualVerificationEnabled: true, ...security } })
  );
}

const COD: Method = { id: 'cod', name: 'Cash on Delivery', type: 'cod', enabled: true, allowedCustomerTypes: ['RETAIL'] };
const EASYPAISA: Method = { id: 'easypaisa', name: 'Easypaisa', type: 'wallet', enabled: true, allowedCustomerTypes: ['RETAIL', 'WHOLESALE', 'SUPER_WHOLESALE'] };

describe('One orders system: payment lock, verify/reject, tabs, COD off, payment proof (Local Test DB)', () => {
  let dbHandle: ReturnType<typeof createLocalTestDb>;
  let repo: typeof import('../../lib/db/repositories/orders');
  let postOrders: typeof import('../../app/api/orders/route').POST;
  let postProof: typeof import('../../app/api/orders/payment-proof/route').POST;
  let getMethods: typeof import('../../app/api/payment-methods/route').GET;
  let adminPatch: typeof import('../../app/api/admin/orders/[id]/route').PATCH;
  let adminPayment: typeof import('../../app/api/admin/orders/[id]/payment/route').POST;
  let adminProof: typeof import('../../app/api/admin/orders/[id]/payment-proof/route').GET;
  let ownerCookie = '';
  let viewerCookie = '';
  let seq = 0;

  const stock = (id = 'prod-normal') => Number((dbHandle.db.prepare('SELECT stock FROM products WHERE id = ?').get(id) as any).stock);

  function jsonReq(url: string, body: unknown, method = 'POST', cookie?: string) {
    seq++;
    return new NextRequest(`http://localhost:3000${url}`, {
      method,
      headers: {
        'content-type': 'application/json',
        origin: 'http://localhost:3000',
        host: 'localhost:3000',
        'x-forwarded-for': `10.77.${Math.floor(seq / 250)}.${seq % 250}`,
        ...(cookie ? { cookie } : {}),
      },
      body: JSON.stringify(body),
    });
  }

  async function placeOrder(extra: Record<string, unknown>, qty = 1) {
    seq++;
    const res = await postOrders(
      jsonReq('/api/orders', {
        items: [{ productId: 'prod-normal', quantity: qty }],
        customer: { firstName: 'Test', phone: `0312${String(1000000 + seq).padStart(7, '0')}`, email: `wf${seq}@test.local` },
        shippingAddress: { street: 'Street 1', city: 'Lahore', postalCode: '54000', country: 'Pakistan' },
        ...extra,
      })
    );
    return { status: res.status, data: await res.json() };
  }

  before(async () => {
    writePaymentConfig([COD, EASYPAISA]);
    dbHandle = createLocalTestDb();
    seedSyntheticMoneyFixtures(dbHandle.db);
    dbHandle.db.exec(`
      INSERT OR REPLACE INTO staff_users (id, name, email, password_hash, salt, role, permissions, status, is_owner)
      VALUES
        ('staff-owner-wf', 'Owner', 'owner@wf.test', 'h', 's', 'SUPER_ADMIN', '["*"]', 'active', 1),
        ('staff-viewer-wf', 'Viewer', 'viewer@wf.test', 'h', 's', 'STAFF', '["orders.view"]', 'active', 0);
    `);
    const { createSignedSessionToken, COOKIE_NAME } = await import('../../lib/db/sessionToken');
    ownerCookie = `${COOKIE_NAME}=${createSignedSessionToken({ id: 'staff-owner-wf', email: 'owner@wf.test', role: 'SUPER_ADMIN', isOwner: true, sessionVersion: 1 } as any)}`;
    viewerCookie = `${COOKIE_NAME}=${createSignedSessionToken({ id: 'staff-viewer-wf', email: 'viewer@wf.test', role: 'STAFF', permissions: ['orders.view'], isOwner: false, sessionVersion: 1 } as any)}`;

    repo = await import('../../lib/db/repositories/orders');
    postOrders = (await import('../../app/api/orders/route')).POST;
    postProof = (await import('../../app/api/orders/payment-proof/route')).POST;
    getMethods = (await import('../../app/api/payment-methods/route')).GET;
    adminPatch = (await import('../../app/api/admin/orders/[id]/route')).PATCH;
    adminPayment = (await import('../../app/api/admin/orders/[id]/payment/route')).POST;
    adminProof = (await import('../../app/api/admin/orders/[id]/payment-proof/route')).GET;
  });

  after(async () => {
    await dbHandle.pool.end();
    // Only the temp folder created by this test is removed
    fs.rmSync(TMP, { recursive: true, force: true });
  });

  it('COD order skips verification and starts in Packing', async () => {
    const { status, data } = await placeOrder({ paymentMethodId: 'cod' });
    assert.equal(status, 201, JSON.stringify(data));
    assert.equal(data.order.status, 'Confirmed');
    assert.equal(data.order.paymentStatus, 'Pending');
    const { getOrderTab } = await import('../../lib/orders/workflow');
    assert.equal(getOrderTab(data.order), 'packing');
    const packed = await repo.updateOrderStatusInDb(data.order.id, 'Packed', 'owner@wf.test');
    assert.equal(packed.status, 'Packed');
  });

  it('online payment needs AT LEAST ONE of screenshot or Transaction ID', async () => {
    const none = await placeOrder({ paymentMethodId: 'easypaisa' });
    assert.equal(none.status, 400);
    assert.match(none.data.error, /Upload the payment screenshot or enter the Transaction ID/);

    const fakeProof = await placeOrder({ paymentMethodId: 'easypaisa', paymentProofId: 'a'.repeat(32) + '.webp' });
    assert.equal(fakeProof.status, 400, 'a proof id that was never uploaded is refused');

    const badTid = await placeOrder({ paymentMethodId: 'easypaisa', paymentReference: '<script>' });
    assert.equal(badTid.status, 400);

    const withTid = await placeOrder({ paymentMethodId: 'easypaisa', paymentReference: 'TID 8812345' });
    assert.equal(withTid.status, 201, JSON.stringify(withTid.data));
    assert.equal(withTid.data.order.status, 'Pending');
    assert.equal(withTid.data.order.paymentStatus, 'Awaiting Verification');
    assert.equal(withTid.data.order.paymentReference, 'TID 8812345');
    assert.equal(withTid.data.order.paymentVerification?.status, 'awaiting');
  });

  it('server refuses Packed/Shipped/Delivered until the payment is verified (repo + admin API)', async () => {
    const { data } = await placeOrder({ paymentMethodId: 'easypaisa', paymentReference: 'LOCK123' });
    const id = data.order.id;
    for (const target of ['Packed', 'Shipped', 'Delivered', 'Confirmed'] as const) {
      await assert.rejects(
        () => repo.updateOrderStatusInDb(id, target, 'owner@wf.test'),
        (err: any) => err instanceof repo.OrderWorkflowError && err.status === 409 && /Verify payment first/.test(err.message)
      );
    }
    const res = await adminPatch(jsonReq(`/api/admin/orders/${id}`, { status: 'Shipped' }, 'PATCH', ownerCookie), { params: Promise.resolve({ id }) });
    assert.equal(res.status, 409);
    const body = await res.json();
    assert.equal(body.code, 'PAYMENT_LOCKED');
    assert.equal((await repo.getOrderByIdFromDb(id))!.status, 'Pending', 'status unchanged');
  });

  it('verify → Confirmed (Packing tab) → Mark packed → shipped → delivered', async () => {
    const { data } = await placeOrder({ paymentMethodId: 'easypaisa', paymentReference: 'VERIFY42' });
    const id = data.order.id;

    const forbidden = await adminPayment(jsonReq(`/api/admin/orders/${id}/payment`, { action: 'verify' }, 'POST', viewerCookie), { params: Promise.resolve({ id }) });
    assert.equal(forbidden.status, 403, 'orders.view alone cannot verify');

    const res = await adminPayment(jsonReq(`/api/admin/orders/${id}/payment`, { action: 'verify' }, 'POST', ownerCookie), { params: Promise.resolve({ id }) });
    assert.equal(res.status, 200);
    const verified = (await res.json()).order;
    assert.equal(verified.paymentStatus, 'Paid');
    assert.equal(verified.status, 'Confirmed');
    assert.equal(verified.paymentVerification.status, 'verified');
    const { getOrderTab } = await import('../../lib/orders/workflow');
    assert.equal(getOrderTab(verified), 'packing');

    assert.equal((await repo.updateOrderStatusInDb(id, 'Packed', 'owner@wf.test')).status, 'Packed');
    assert.equal((await repo.updateOrderStatusInDb(id, 'Shipped', 'owner@wf.test')).status, 'Shipped');
    assert.equal((await repo.updateOrderStatusInDb(id, 'Delivered', 'owner@wf.test')).status, 'Delivered');
  });

  it('reject needs a reason → Cancelled, stock restored exactly once', async () => {
    const before = stock();
    const { data } = await placeOrder({ paymentMethodId: 'easypaisa', paymentReference: 'REJECT77' }, 3);
    const id = data.order.id;
    assert.equal(stock(), before - 3);

    const noReason = await adminPayment(jsonReq(`/api/admin/orders/${id}/payment`, { action: 'reject', reason: '  ' }, 'POST', ownerCookie), { params: Promise.resolve({ id }) });
    assert.equal(noReason.status, 400);
    assert.equal(stock(), before - 3, 'nothing changed without a reason');

    const res = await adminPayment(jsonReq(`/api/admin/orders/${id}/payment`, { action: 'reject', reason: 'TID not in statement' }, 'POST', ownerCookie), { params: Promise.resolve({ id }) });
    assert.equal(res.status, 200);
    const rejected = (await res.json()).order;
    assert.equal(rejected.status, 'Cancelled');
    assert.equal(rejected.paymentStatus, 'Failed');
    assert.equal(rejected.paymentVerification.status, 'rejected');
    assert.equal(rejected.paymentVerification.rejectedReason, 'TID not in statement');
    assert.equal(stock(), before, 'stock restored');

    const again = await adminPayment(jsonReq(`/api/admin/orders/${id}/payment`, { action: 'reject', reason: 'again' }, 'POST', ownerCookie), { params: Promise.resolve({ id }) });
    assert.equal(again.status, 409);
    await repo.updateOrderStatusInDb(id, 'Cancelled', 'owner@wf.test'); // no-op on an already cancelled order
    assert.equal(stock(), before, 'stock restored only once');
  });

  it('tab counts match the orders in the DB', async () => {
    const { countOrdersByTab } = await import('../../lib/orders/workflow');
    const all = await repo.getAllOrdersFromDb();
    const counts = await repo.getOrderTabCountsFromDb();
    assert.deepEqual(counts, countOrdersByTab(all));
    assert.equal(counts.all, all.length);
    assert.equal(
      counts['payment-pending'] + counts.packing + counts.shipped + counts.delivered + counts.cancelled,
      counts.all
    );
    assert.ok(counts['payment-pending'] >= 2);
    assert.ok(counts.cancelled >= 1);
    assert.ok(counts.delivered >= 1);
  });

  it('auto-cancel: OFF by default (0), cancels + restocks unverified orders older than X hours', async () => {
    const { data } = await placeOrder({ paymentMethodId: 'easypaisa', paymentReference: 'AUTO999' }, 2);
    const beforeSweep = stock();
    assert.deepEqual(await repo.autoCancelUnverifiedPaymentsInDb(0, new Date(), true), []);
    assert.deepEqual(await repo.autoCancelUnverifiedPaymentsInDb(5, new Date(), true), [], 'not old enough yet');
    const later = new Date(Date.now() + 6 * 3600 * 1000);
    const cancelled = await repo.autoCancelUnverifiedPaymentsInDb(5, later, true);
    assert.ok(cancelled.includes(data.order.id));
    const o = await repo.getOrderByIdFromDb(data.order.id);
    assert.equal(o!.status, 'Cancelled');
    // Every older unverified test order was swept too; each one's stock comes back exactly once
    let restocked = 0;
    for (const cid of cancelled) {
      const c = await repo.getOrderByIdFromDb(cid);
      assert.equal(c!.status, 'Cancelled');
      assert.equal(c!.paymentVerification?.status, 'rejected');
      restocked += c!.items.reduce((sum, i) => sum + i.quantity, 0);
    }
    assert.equal(stock(), beforeSweep + restocked);
    assert.deepEqual(await repo.autoCancelUnverifiedPaymentsInDb(5, later, true), [], 'second sweep finds nothing');
    assert.equal(stock(), beforeSweep + restocked);
  });

  it('COD off: retail can pay online; disabled COD is refused; no methods → empty list', async () => {
    writePaymentConfig([{ ...COD, enabled: false }, EASYPAISA]);
    const codRes = await placeOrder({ paymentMethodId: 'cod' });
    assert.equal(codRes.status, 400);
    const online = await placeOrder({ paymentMethodId: 'easypaisa', paymentReference: 'RETAIL55' });
    assert.equal(online.status, 201, 'retail customer can use an enabled online method');

    const m1 = await (await getMethods(new NextRequest('http://localhost:3000/api/payment-methods'))).json();
    assert.deepEqual(m1.methods.map((m: any) => m.id), ['easypaisa']);

    writePaymentConfig([{ ...COD, enabled: false }, { ...EASYPAISA, enabled: false }]);
    const m2 = await (await getMethods(new NextRequest('http://localhost:3000/api/payment-methods'))).json();
    assert.equal(m2.methods.length, 0);

    // Per-method customer types: wallet only for wholesale → retail refused
    writePaymentConfig([COD, { ...EASYPAISA, allowedCustomerTypes: ['WHOLESALE'] }]);
    const retailWallet = await placeOrder({ paymentMethodId: 'easypaisa', paymentReference: 'RETAIL56' });
    assert.equal(retailWallet.status, 400);
    writePaymentConfig([COD, EASYPAISA]);
  });

  it('screenshot upload: real image only, stored privately, admin-only viewing, order accepted with screenshot alone', async () => {
    const sharp = (await import('sharp')).default;
    const png = await sharp({ create: { width: 40, height: 30, channels: 3, background: '#3366aa' } }).png().toBuffer();

    const upload = (buf: Buffer, name: string, type: string) => {
      const form = new FormData();
      form.append('file', new Blob([new Uint8Array(buf)], { type }), name);
      seq++;
      return postProof(
        new NextRequest('http://localhost:3000/api/orders/payment-proof', {
          method: 'POST',
          headers: { origin: 'http://localhost:3000', host: 'localhost:3000', 'x-forwarded-for': `10.78.0.${seq % 250}` },
          body: form,
        })
      );
    };

    const fake = await upload(Buffer.from('<html>not an image</html>'.padEnd(64, ' ')), 'evil.png', 'image/png');
    assert.equal(fake.status, 415, 'extension/MIME are not trusted; magic bytes are');

    const ok = await upload(png, 'pay.png', 'image/png');
    assert.equal(ok.status, 201);
    const { proofId } = await ok.json();
    assert.match(proofId, /^[a-f0-9]{32}\.webp$/);
    const stored = path.join(process.env.PAYMENT_PROOFS_DIR!, proofId);
    assert.ok(fs.existsSync(stored));
    assert.ok(!stored.includes(`${path.sep}public${path.sep}`));

    const { status, data } = await placeOrder({ paymentMethodId: 'easypaisa', paymentProofId: proofId });
    assert.equal(status, 201, JSON.stringify(data));
    assert.equal(data.order.paymentVerification.proofFile, proofId);
    assert.equal(data.order.paymentReference, undefined);

    const id = data.order.id;
    const anon = await adminProof(new NextRequest(`http://localhost:3000/api/admin/orders/${id}/payment-proof`), { params: Promise.resolve({ id }) });
    assert.equal(anon.status, 401, 'not reachable without an admin session');
    const admin = await adminProof(
      new NextRequest(`http://localhost:3000/api/admin/orders/${id}/payment-proof`, { headers: { cookie: ownerCookie } }),
      { params: Promise.resolve({ id }) }
    );
    assert.equal(admin.status, 200);
    assert.equal(admin.headers.get('content-type'), 'image/webp');
    assert.match(admin.headers.get('cache-control') || '', /no-store/);

    // Verifying keeps the screenshot reference
    const v = await repo.verifyOrderPaymentInDb(id, 'owner@wf.test');
    assert.equal(v.paymentVerification?.proofFile, proofId);
  });

  it('public /uploads route never serves payment-proofs', async () => {
    const { GET } = await import('../../app/uploads/[...path]/route');
    const res = await GET(new NextRequest('http://localhost:3000/uploads/payment-proofs/x.webp'), {
      params: Promise.resolve({ path: ['payment-proofs', 'x.webp'] }),
    });
    assert.equal(res.status, 404);
    const encoded = await GET(new NextRequest('http://localhost:3000/uploads/Payment-Proofs/x.webp'), {
      params: Promise.resolve({ path: ['Payment-Proofs', 'x.webp'] }),
    });
    assert.equal(encoded.status, 404);
  });
});
