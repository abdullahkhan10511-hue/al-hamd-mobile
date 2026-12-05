import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  getOrderTab,
  countOrdersByTab,
  isStatusLockedByPayment,
  getStepStates,
  getNextFulfilmentStep,
  needsPaymentVerification,
  getPaymentSummaryLine,
} from '../../lib/orders/workflow';
import { validatePaymentEvidence, PAYMENT_EVIDENCE_HINT } from '../../lib/orders/paymentEvidence';
import { computeAllowedCustomerTypes } from '../../lib/db/paymentMethodsStorage';
import { resolveSafeUploadsSubpath } from '../../lib/security/mediaSafety';
import type { Order } from '../../types/admin';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'alhamd-proof-unit-'));
after(() => fs.rmSync(TMP, { recursive: true, force: true }));

const o = (p: Partial<Order>): Order =>
  ({ status: 'Pending', paymentStatus: 'Awaiting Verification', paymentMethod: 'Easypaisa', paymentMethodId: 'easypaisa', total: 1000, ...p }) as Order;

describe('Orders workflow rules', () => {
  it('tabs: payment pending / packing / shipped / delivered / cancelled', () => {
    assert.equal(getOrderTab(o({})), 'payment-pending');
    assert.equal(getOrderTab(o({ paymentStatus: 'Paid', status: 'Confirmed' })), 'packing');
    assert.equal(getOrderTab(o({ paymentStatus: 'Paid', status: 'Packed' })), 'packing');
    assert.equal(getOrderTab(o({ paymentStatus: 'Paid', status: 'Shipped' })), 'shipped');
    assert.equal(getOrderTab(o({ paymentStatus: 'Paid', status: 'Out for Delivery' })), 'shipped');
    assert.equal(getOrderTab(o({ paymentStatus: 'Paid', status: 'Delivered' })), 'delivered');
    assert.equal(getOrderTab(o({ status: 'Cancelled', paymentStatus: 'Failed' })), 'cancelled');
    assert.equal(getOrderTab(o({ status: 'Refunded', paymentStatus: 'Refunded' })), 'cancelled');
    // COD skips verification; POS never waits for verification
    assert.equal(getOrderTab(o({ paymentMethodId: 'cod', paymentMethod: 'Cash on Delivery', status: 'Confirmed', paymentStatus: 'Pending' })), 'packing');
    assert.equal(getOrderTab(o({ orderSource: 'POS', paymentMethodId: undefined, paymentMethod: 'Cash', status: 'Confirmed', paymentStatus: 'Pending' })), 'packing');
  });

  it('counts per tab add up to All', () => {
    const list = [
      o({}), o({}),
      o({ paymentStatus: 'Paid', status: 'Confirmed' }),
      o({ paymentMethodId: 'cod', status: 'Confirmed', paymentStatus: 'Pending' }),
      o({ paymentStatus: 'Paid', status: 'Shipped' }),
      o({ paymentStatus: 'Paid', status: 'Delivered' }),
      o({ status: 'Cancelled', paymentStatus: 'Failed' }),
    ];
    assert.deepEqual(countOrdersByTab(list), { 'payment-pending': 2, packing: 2, shipped: 1, delivered: 1, cancelled: 1, all: 7 });
  });

  it('payment lock blocks fulfilment until verified, but not cancelling', () => {
    const waiting = o({});
    for (const s of ['Confirmed', 'Processing', 'Packed', 'Shipped', 'Out for Delivery', 'Delivered'] as const) {
      assert.equal(isStatusLockedByPayment(waiting, s), true, s);
    }
    assert.equal(isStatusLockedByPayment(waiting, 'Cancelled'), false);
    assert.equal(isStatusLockedByPayment(o({ paymentStatus: 'Paid' }), 'Packed'), false);
    assert.equal(isStatusLockedByPayment(o({ paymentMethodId: 'cod', paymentStatus: 'Pending' }), 'Packed'), false);
    assert.equal(needsPaymentVerification(o({ status: 'Cancelled' })), false);
  });

  it('steps unlock one by one', () => {
    assert.deepEqual(getStepStates(o({})).map((s) => s.state), ['locked', 'locked', 'locked']);
    assert.deepEqual(getStepStates(o({ paymentStatus: 'Paid', status: 'Confirmed' })).map((s) => s.state), ['next', 'later', 'later']);
    assert.deepEqual(getStepStates(o({ paymentStatus: 'Paid', status: 'Packed' })).map((s) => s.state), ['done', 'next', 'later']);
    assert.deepEqual(getStepStates(o({ paymentStatus: 'Paid', status: 'Shipped' })).map((s) => s.state), ['done', 'done', 'next']);
    assert.deepEqual(getStepStates(o({ paymentStatus: 'Paid', status: 'Delivered' })).map((s) => s.state), ['done', 'done', 'done']);
    assert.equal(getNextFulfilmentStep(o({ paymentStatus: 'Paid', status: 'Packed' }))?.label, 'Mark shipped');
  });

  it('payment line for invoices', () => {
    const fmt = (n: number) => `Rs. ${n}`;
    assert.equal(getPaymentSummaryLine(o({ paymentStatus: 'Paid', paymentReference: 'T1' }), fmt), 'Paid – verified (Easypaisa, TID T1)');
    assert.equal(getPaymentSummaryLine(o({ paymentMethodId: 'cod', paymentMethod: 'Cash on Delivery', paymentStatus: 'Pending', total: 2500 }), fmt), 'Cash on delivery – collect Rs. 2500');
    assert.equal(getPaymentSummaryLine(o({}), fmt), 'Payment pending (Easypaisa)');
  });
});

describe('At-least-one rule + COD off defaults', () => {
  it('online payment needs a screenshot or a Transaction ID', () => {
    const none = validatePaymentEvidence({ isCod: false });
    assert.equal(none.ok, false);
    assert.equal(!none.ok && none.error, `${PAYMENT_EVIDENCE_HINT}.`);
    assert.equal(validatePaymentEvidence({ isCod: false, paymentReference: '   ' }).ok, false);
    assert.deepEqual(validatePaymentEvidence({ isCod: false, paymentReference: ' TID 123 ' }), { ok: true, paymentReference: 'TID 123' });
    const proof = 'ab'.repeat(16) + '.webp';
    assert.deepEqual(validatePaymentEvidence({ isCod: false, paymentProofId: proof, proofExists: () => true }), { ok: true, proofFile: proof });
    assert.equal(validatePaymentEvidence({ isCod: false, paymentProofId: proof, proofExists: () => false }).ok, false);
    assert.equal(validatePaymentEvidence({ isCod: false, paymentProofId: '../../etc/passwd' }).ok, false);
    assert.equal(validatePaymentEvidence({ isCod: false, paymentReference: '<img src=x>' }).ok, false);
    assert.deepEqual(validatePaymentEvidence({ isCod: true }), { ok: true });
  });

  it('online methods default to every customer type (retail can pay online); admin choice wins', () => {
    assert.deepEqual(computeAllowedCustomerTypes({ type: 'wallet' } as any), ['RETAIL', 'WHOLESALE', 'SUPER_WHOLESALE']);
    assert.deepEqual(computeAllowedCustomerTypes({ type: 'cod' } as any), ['RETAIL']);
    assert.deepEqual(computeAllowedCustomerTypes({ type: 'wallet', allowedCustomerTypes: ['WHOLESALE'] } as any), ['WHOLESALE']);
  });
});

describe('Payment screenshot safety', () => {
  it('real type check, 5 MB limit, EXIF stripped, random name, never overwrites, private folder', async () => {
    process.env.PAYMENT_PROOFS_DIR = path.join(TMP, 'proofs');
    const storage = await import('../../lib/payments/paymentProofStorage');
    const sharp = (await import('sharp')).default;

    // JPEG carrying EXIF (camera + GPS-like metadata)
    const jpeg = await sharp({ create: { width: 64, height: 48, channels: 3, background: '#aa3322' } })
      .jpeg()
      .withMetadata({ exif: { IFD0: { Make: 'SecretPhone', Copyright: 'private-owner' } } })
      .toBuffer();
    assert.ok((await sharp(jpeg).metadata()).exif, 'fixture has EXIF');
    assert.equal(storage.sniffImageType(jpeg), 'jpeg');

    const a = await storage.savePaymentProof(jpeg);
    const b = await storage.savePaymentProof(jpeg);
    assert.match(a.fileName, /^[a-f0-9]{32}\.webp$/);
    assert.notEqual(a.fileName, b.fileName, 'random names, no overwrite of an existing proof');
    const saved = fs.readFileSync(path.join(process.env.PAYMENT_PROOFS_DIR, a.fileName));
    const meta = await sharp(saved).metadata();
    assert.equal(meta.format, 'webp');
    assert.equal(meta.exif, undefined, 'EXIF removed');
    assert.ok(!saved.includes(Buffer.from('SecretPhone')));

    // Wrong real type (GIF / text named .png), empty, too big
    await assert.rejects(() => storage.savePaymentProof(Buffer.from('GIF89a' + 'x'.repeat(40))), (e: any) => e.status === 415);
    await assert.rejects(() => storage.savePaymentProof(Buffer.from('not an image at all, just text')), (e: any) => e.status === 415);
    await assert.rejects(() => storage.savePaymentProof(Buffer.alloc(0)), (e: any) => e.status === 400);
    const big = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(storage.PAYMENT_PROOF_MAX_BYTES)]);
    await assert.rejects(() => storage.savePaymentProof(big), (e: any) => e.status === 413);
    // Corrupt image with a valid header
    await assert.rejects(() => storage.savePaymentProof(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)])), (e: any) => e.status === 415);

    // Reads only valid names (no path traversal)
    assert.equal(await storage.readPaymentProof('../package.json'), null);
    assert.ok(await storage.readPaymentProof(a.fileName));

    // Default location is never inside public/ (Next would serve it)
    delete process.env.PAYMENT_PROOFS_DIR;
    const prevUploads = process.env.PERSISTENT_UPLOADS_DIR;
    delete process.env.PERSISTENT_UPLOADS_DIR;
    const def = storage.getPaymentProofsDir();
    assert.ok(!path.resolve(def).startsWith(path.resolve(process.cwd(), 'public')), def);
    process.env.PERSISTENT_UPLOADS_DIR = path.join(TMP, 'persistent');
    assert.equal(storage.getPaymentProofsDir(), path.join(TMP, 'persistent', 'payment-proofs'));
    if (prevUploads === undefined) delete process.env.PERSISTENT_UPLOADS_DIR;
    else process.env.PERSISTENT_UPLOADS_DIR = prevUploads;
  });

  it('payment-proofs folder is blocked for the public media/uploads helpers', () => {
    const r = resolveSafeUploadsSubpath(TMP, 'payment-proofs/x.webp');
    assert.equal(r.ok, false);
    assert.match((r as any).reason, /forbidden/);
  });
});
