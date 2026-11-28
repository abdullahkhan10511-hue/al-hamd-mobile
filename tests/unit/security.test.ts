import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { sanitizeCustomer } from '../../lib/customerSanitizer';
import { assertSameOrigin } from '../../lib/security/csrf';
import { createSignedSessionToken, verifySignedSessionToken } from '../../lib/db/sessionToken';

describe('Security Primitives', () => {
  it('sanitizeCustomer strips passwordHash and passwordSalt', () => {
    const raw: any = {
      id: 'c1',
      email: 'buyer@example.com',
      fullName: 'Buyer',
      passwordHash: 'secret-hash',
      passwordSalt: 'secret-salt',
      customerType: 'RETAIL',
    };
    const safe = sanitizeCustomer(raw);
    assert.equal('passwordHash' in safe, false);
    assert.equal('passwordSalt' in safe, false);
    assert.equal(safe.email, 'buyer@example.com');
  });

  it('createSignedSessionToken and verifySignedSessionToken round-trip cleanly', () => {
    process.env.SESSION_SECRET = 'test-unit-secret-key-minimum-32-chars!!';
    const token = createSignedSessionToken({
      id: 'staff-1',
      email: 'admin@example.com',
      role: 'SUPER_ADMIN',
      permissions: ['products.view'],
      sessionVersion: 1,
    });
    const verified = verifySignedSessionToken(token);
    assert.ok(verified);
    assert.equal(verified?.email, 'admin@example.com');
    assert.equal(verified?.role, 'SUPER_ADMIN');
    assert.equal(verifySignedSessionToken(token + 'tamper'), null);
  });

  it('assertSameOrigin allows matching origin and rejects cross-origin', () => {
    const sameReq = new NextRequest('https://alhamdshop.com/api/admin/products', {
      method: 'POST',
      headers: {
        origin: 'https://alhamdshop.com',
        host: 'alhamdshop.com',
      },
    });
    assert.equal(assertSameOrigin(sameReq).ok, true);

    const evilReq = new NextRequest('https://alhamdshop.com/api/admin/products', {
      method: 'POST',
      headers: {
        origin: 'https://evil.example',
        host: 'alhamdshop.com',
      },
    });
    assert.equal(assertSameOrigin(evilReq).ok, false);
  });
});
