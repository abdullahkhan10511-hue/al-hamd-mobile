import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { createLocalTestDb, seedSyntheticMoneyFixtures } from '../helpers/localTestDb';
import { createSignedSessionToken, COOKIE_NAME } from '../../lib/db/sessionToken';
import { GET as getSession } from '../../app/api/admin/session/route';
import { GET as getStaff, POST as postStaff, PATCH as patchStaff, DELETE as deleteStaff } from '../../app/api/admin/staff/route';
import { GET as getProducts, POST as postProducts } from '../../app/api/admin/products/route';
import { GET as getProductById, DELETE as deleteProductById } from '../../app/api/admin/products/[id]/route';
import { GET as getSettings, POST as postSettings } from '../../app/api/admin/settings/route';
import { POST as postSettingsUpload } from '../../app/api/admin/settings/upload/route';
import { GET as getUiSettings, POST as postUiSettings } from '../../app/api/admin/ui-settings/route';
import { GET as getWholesale, POST as postWholesale } from '../../app/api/admin/wholesale/route';
import { GET as getSuperWholesale } from '../../app/api/admin/super-wholesale/route';
import { PUT as putPageById, DELETE as deletePageById } from '../../app/api/admin/pages/[id]/route';
import { GET as getLoginMedia, POST as postLoginMedia } from '../../app/api/admin/login-page/media/route';
import { GET as getLoginSettings } from '../../app/api/admin/login-page/settings/route';
import { POST as postLoginUpload } from '../../app/api/admin/login-page/upload/route';
import { GET as getPasswordResets } from '../../app/api/admin/password-resets/route';
import { POST as revokePasswordReset } from '../../app/api/admin/password-resets/[id]/revoke/route';
import { GET as getDiagnosticsIp } from '../../app/api/admin/diagnostics/ip/route';
import { GET as getDashboard } from '../../app/api/admin/dashboard/route';
import { POST as postActivity } from '../../app/api/admin/activity/route';

describe('Admin Permission Enforcement & Original Owner Protection (Local Test DB)', () => {
  let dbHandle: ReturnType<typeof createLocalTestDb>;
  let ownerCookie: string;
  let clientSuperCookie: string;
  let zeroSuperCookie: string;
  let limitedMgrCookie: string;
  let superWithStaffManageCookie: string;

  before(() => {
    process.env.SESSION_SECRET = 'test-admin-perms-secret-key-32-chars!!';
    dbHandle = createLocalTestDb();
    seedSyntheticMoneyFixtures(dbHandle.db);

    dbHandle.db.exec(`
      DELETE FROM staff_users;
      INSERT INTO staff_users (id, name, email, password_hash, salt, role, permissions, status, is_owner, created_at)
      VALUES
        ('staff-owner-oldest', 'Original Owner', 'owner@alhamd.test', 'h', 's', 'SUPER_ADMIN', '["*"]', 'active', 1, '2026-01-01 00:00:00'),
        ('staff-client-super', 'Client Super Admin', 'client-super@alhamd.test', 'h', 's', 'SUPER_ADMIN', '["dashboard.view","orders.view"]', 'active', 0, '2026-06-01 00:00:00'),
        ('staff-zero-super', 'Zero Perm Super', 'zero-super@alhamd.test', 'h', 's', 'SUPER_ADMIN', '[]', 'active', 0, '2026-07-01 00:00:00'),
        ('staff-limited-mgr', 'Limited Staff Manager', 'limited-mgr@alhamd.test', 'h', 's', 'Manager', '["staff.view","staff.add","staff.edit","orders.view"]', 'active', 0, '2026-08-01 00:00:00'),
        ('staff-super-hr', 'Super With Staff Manage', 'super-hr@alhamd.test', 'h', 's', 'SUPER_ADMIN', '["staff.manage","staff.delete","staff.edit","staff.view"]', 'active', 0, '2026-09-01 00:00:00');
    `);

    ownerCookie = `${COOKIE_NAME}=${createSignedSessionToken({
      id: 'staff-owner-oldest',
      email: 'owner@alhamd.test',
      role: 'SUPER_ADMIN',
      isOwner: true,
      sessionVersion: 1,
    })}`;

    clientSuperCookie = `${COOKIE_NAME}=${createSignedSessionToken({
      id: 'staff-client-super',
      email: 'client-super@alhamd.test',
      role: 'SUPER_ADMIN',
      permissions: ['dashboard.view', 'orders.view'],
      isOwner: false,
      sessionVersion: 1,
    })}`;

    zeroSuperCookie = `${COOKIE_NAME}=${createSignedSessionToken({
      id: 'staff-zero-super',
      email: 'zero-super@alhamd.test',
      role: 'SUPER_ADMIN',
      permissions: [],
      isOwner: false,
      sessionVersion: 1,
    })}`;

    limitedMgrCookie = `${COOKIE_NAME}=${createSignedSessionToken({
      id: 'staff-limited-mgr',
      email: 'limited-mgr@alhamd.test',
      role: 'Manager',
      permissions: ['staff.view', 'staff.add', 'staff.edit', 'orders.view'],
      isOwner: false,
      sessionVersion: 1,
    })}`;

    superWithStaffManageCookie = `${COOKIE_NAME}=${createSignedSessionToken({
      id: 'staff-super-hr',
      email: 'super-hr@alhamd.test',
      role: 'SUPER_ADMIN',
      permissions: ['staff.manage', 'staff.delete', 'staff.edit', 'staff.view'],
      isOwner: false,
      sessionVersion: 1,
    })}`;
  });

  after(async () => {
    await dbHandle.pool.end();
  });

  function req(url: string, method = 'GET', cookie?: string, bodyObj?: unknown) {
    const headers: Record<string, string> = {
      origin: 'http://localhost:3000',
    };
    if (cookie) headers.cookie = cookie;
    let body: string | undefined;
    if (bodyObj !== undefined) {
      headers['content-type'] = 'application/json';
      body = typeof bodyObj === 'string' ? bodyObj : JSON.stringify(bodyObj);
    }
    return new NextRequest(`http://localhost:3000${url}`, {
      method,
      headers,
      body,
    });
  }

  it('non-owner SUPER_ADMIN gets 403 on every /api/admin route whose feature is turned off', async () => {
    const blockedCalls: Array<{ name: string; fn: () => Promise<Response> }> = [
      { name: 'GET /api/admin/products', fn: () => getProducts(req('/api/admin/products', 'GET', clientSuperCookie)) },
      { name: 'POST /api/admin/products', fn: () => postProducts(req('/api/admin/products', 'POST', clientSuperCookie, { name: 'X' })) },
      { name: 'GET /api/admin/products/[id]', fn: () => getProductById(req('/api/admin/products/prod-1', 'GET', clientSuperCookie), { params: Promise.resolve({ id: 'prod-1' }) }) },
      { name: 'DELETE /api/admin/products/[id]', fn: () => deleteProductById(req('/api/admin/products/prod-1', 'DELETE', clientSuperCookie), { params: Promise.resolve({ id: 'prod-1' }) }) },
      { name: 'GET /api/admin/settings', fn: () => getSettings(req('/api/admin/settings', 'GET', clientSuperCookie)) },
      { name: 'POST /api/admin/settings', fn: () => postSettings(req('/api/admin/settings', 'POST', clientSuperCookie, {})) },
      { name: 'POST /api/admin/settings/upload', fn: () => postSettingsUpload(req('/api/admin/settings/upload', 'POST', clientSuperCookie)) },
      { name: 'GET /api/admin/ui-settings', fn: () => getUiSettings(req('/api/admin/ui-settings', 'GET', clientSuperCookie)) },
      { name: 'POST /api/admin/ui-settings', fn: () => postUiSettings(req('/api/admin/ui-settings', 'POST', clientSuperCookie, { type: 'whatsapp', data: {} })) },
      { name: 'GET /api/admin/staff', fn: () => getStaff(req('/api/admin/staff', 'GET', clientSuperCookie)) },
      { name: 'POST /api/admin/staff', fn: () => postStaff(req('/api/admin/staff', 'POST', clientSuperCookie, { name: 'X' })) },
      { name: 'PATCH /api/admin/staff', fn: () => patchStaff(req('/api/admin/staff', 'PATCH', clientSuperCookie, { id: 'staff-limited-mgr', name: 'X' })) },
      { name: 'DELETE /api/admin/staff', fn: () => deleteStaff(req('/api/admin/staff?id=staff-limited-mgr', 'DELETE', clientSuperCookie)) },
      { name: 'GET /api/admin/wholesale', fn: () => getWholesale(req('/api/admin/wholesale', 'GET', clientSuperCookie)) },
      { name: 'POST /api/admin/wholesale', fn: () => postWholesale(req('/api/admin/wholesale', 'POST', clientSuperCookie, {})) },
      { name: 'GET /api/admin/super-wholesale', fn: () => getSuperWholesale(req('/api/admin/super-wholesale', 'GET', clientSuperCookie)) },
      { name: 'PUT /api/admin/pages/[id]', fn: () => putPageById(req('/api/admin/pages/p1', 'PUT', clientSuperCookie, {}), { params: Promise.resolve({ id: 'p1' }) }) },
      { name: 'DELETE /api/admin/pages/[id]', fn: () => deletePageById(req('/api/admin/pages/p1', 'DELETE', clientSuperCookie), { params: Promise.resolve({ id: 'p1' }) }) },
      { name: 'GET /api/admin/login-page/media', fn: () => getLoginMedia(req('/api/admin/login-page/media', 'GET', clientSuperCookie)) },
      { name: 'POST /api/admin/login-page/media', fn: () => postLoginMedia(req('/api/admin/login-page/media', 'POST', clientSuperCookie, {})) },
      { name: 'GET /api/admin/login-page/settings', fn: () => getLoginSettings(req('/api/admin/login-page/settings', 'GET', clientSuperCookie)) },
      { name: 'POST /api/admin/login-page/upload', fn: () => postLoginUpload(req('/api/admin/login-page/upload', 'POST', clientSuperCookie)) },
      { name: 'GET /api/admin/password-resets', fn: () => getPasswordResets(req('/api/admin/password-resets', 'GET', clientSuperCookie)) },
      { name: 'POST /api/admin/password-resets/[id]/revoke', fn: () => revokePasswordReset(req('/api/admin/password-resets/tok-1/revoke', 'POST', clientSuperCookie), { params: Promise.resolve({ id: 'tok-1' }) }) },
      { name: 'GET /api/admin/diagnostics/ip', fn: () => getDiagnosticsIp(req('/api/admin/diagnostics/ip', 'GET', clientSuperCookie)) },
    ];

    for (const item of blockedCalls) {
      const res = await item.fn();
      assert.equal(res.status, 403, `${item.name} must return 403 for limited SUPER_ADMIN, got ${res.status}`);
    }

    // Meanwhile, dashboard.view IS enabled for clientSuper
    const dashRes = await getDashboard(req('/api/admin/dashboard', 'GET', clientSuperCookie));
    assert.equal(dashRes.status, 200);
  });

  it('non-owner SUPER_ADMIN with empty permissions [] gets 403 even on dashboard and activity POST', async () => {
    const dashRes = await getDashboard(req('/api/admin/dashboard', 'GET', zeroSuperCookie));
    assert.equal(dashRes.status, 403);
    const actRes = await postActivity(req('/api/admin/activity', 'POST', zeroSuperCookie, { action: 'test' }));
    assert.equal(actRes.status, 403);
  });

  it('original owner keeps full access and cannot be limited, demoted, deactivated, or deleted', async () => {
    const diagRes = await getDiagnosticsIp(req('/api/admin/diagnostics/ip', 'GET', ownerCookie));
    assert.equal(diagRes.status, 200);

    // Another SUPER_ADMIN with staff.manage + staff.delete tries to limit, demote, deactivate, or delete original owner
    const limitRes = await patchStaff(
      req('/api/admin/staff', 'PATCH', superWithStaffManageCookie, {
        id: 'staff-owner-oldest',
        permissions: ['dashboard.view'],
      })
    );
    assert.equal(limitRes.status, 403);

    const demoteRes = await patchStaff(
      req('/api/admin/staff', 'PATCH', superWithStaffManageCookie, {
        id: 'staff-owner-oldest',
        role: 'Manager',
      })
    );
    assert.equal(demoteRes.status, 403);

    const deactivateRes = await patchStaff(
      req('/api/admin/staff', 'PATCH', superWithStaffManageCookie, {
        id: 'staff-owner-oldest',
        status: 'inactive',
      })
    );
    assert.equal(deactivateRes.status, 403);

    const deleteRes = await deleteStaff(
      req('/api/admin/staff?id=staff-owner-oldest', 'DELETE', superWithStaffManageCookie)
    );
    assert.equal(deleteRes.status, 403);
  });

  it('permission changes apply on the user next page load / request without logout', async () => {
    // Initially clientSuper cannot access products
    const beforeRes = await getProducts(req('/api/admin/products', 'GET', clientSuperCookie));
    assert.equal(beforeRes.status, 403);

    // Original owner grants products.view to clientSuper
    const patchRes = await patchStaff(
      req('/api/admin/staff', 'PATCH', ownerCookie, {
        id: 'staff-client-super',
        permissions: ['dashboard.view', 'orders.view', 'products.view'],
      })
    );
    assert.equal(patchRes.status, 200);

    // Using the EXACT SAME cookie (no logout / no re-login):
    const sessRes = await getSession(req('/api/admin/session', 'GET', clientSuperCookie));
    assert.equal(sessRes.status, 200);
    const sessJson = await sessRes.json();
    assert.equal(sessJson.authenticated, true);
    assert.ok(sessJson.user.permissions.includes('products.view'));

    const afterRes = await getProducts(req('/api/admin/products', 'GET', clientSuperCookie));
    assert.equal(afterRes.status, 200);

    // Owner revokes products.view -> takes effect immediately without logout
    const revokeRes = await patchStaff(
      req('/api/admin/staff', 'PATCH', ownerCookie, {
        id: 'staff-client-super',
        permissions: ['dashboard.view', 'orders.view'],
      })
    );
    assert.equal(revokeRes.status, 200);

    const afterRevokeRes = await getProducts(req('/api/admin/products', 'GET', clientSuperCookie));
    assert.equal(afterRevokeRes.status, 403);
  });

  it('nobody can grant more permissions than they have themselves', async () => {
    // limitedMgr has staff.view, staff.add, staff.edit, orders.view — NOT settings.edit
    const escalateCreate = await postStaff(
      req('/api/admin/staff', 'POST', limitedMgrCookie, {
        name: 'Escalated User',
        email: 'escalated@alhamd.test',
        password: 'K9#mV4!xQ2@zL8',
        role: 'Manager',
        permissions: ['orders.view', 'settings.edit'],
      })
    );
    assert.equal(escalateCreate.status, 403);

    // Trying to create a SUPER_ADMIN without explicit permissions (defaults exceed caller's perms) -> 403
    const escalateRoleDefault = await postStaff(
      req('/api/admin/staff', 'POST', limitedMgrCookie, {
        name: 'Default Super',
        email: 'default-super@alhamd.test',
        password: 'K9#mV4!xQ2@zL8',
        role: 'SUPER_ADMIN',
      })
    );
    assert.equal(escalateRoleDefault.status, 403);

    // Trying to PATCH another account to add settings.edit -> 403
    const escalatePatch = await patchStaff(
      req('/api/admin/staff', 'PATCH', limitedMgrCookie, {
        id: 'staff-zero-super',
        permissions: ['settings.edit'],
      })
    );
    assert.equal(escalatePatch.status, 403);

    // Granting a subset of own permissions succeeds -> 201
    const validCreate = await postStaff(
      req('/api/admin/staff', 'POST', limitedMgrCookie, {
        name: 'Subset Staff',
        email: 'subset@alhamd.test',
        password: 'K9#mV4!xQ2@zL8',
        role: 'Order Manager',
        permissions: ['orders.view'],
      })
    );
    assert.equal(validCreate.status, 201);
  });
});

