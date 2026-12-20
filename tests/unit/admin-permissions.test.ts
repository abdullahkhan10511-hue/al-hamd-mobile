import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveOriginalOwnerId,
  hasStaffPermission,
  hasAnyStaffPermission,
  canAccessAdminRoute,
  ALL_PERMISSIONS,
  ALL_PERMISSION_KEYS,
  PERMISSION_MODULES,
  ADMIN_ROUTE_PERMISSIONS,
  getRequiredPermissionsForAdminRoute,
} from '../../lib/permissions';
import { hasAdminPermission } from '../../lib/db/sessionToken';
import type { StaffUser } from '../../types/admin';

function makeStaff(overrides: Partial<StaffUser>): StaffUser {
  return {
    id: 'staff-1',
    name: 'Test Staff',
    email: 'staff@alhamd.test',
    role: 'SUPER_ADMIN',
    permissions: [],
    status: 'active',
    isOwner: false,
    createdAt: '2026-06-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('Admin permission system (unit)', () => {
  it('resolveOriginalOwnerId picks only the oldest Super Admin / Owner', () => {
    const ownerId = resolveOriginalOwnerId([
      { id: 'staff-newer', role: 'SUPER_ADMIN', isOwner: false, createdAt: '2026-06-01T00:00:00.000Z' },
      { id: 'staff-oldest', role: 'SUPER_ADMIN', isOwner: true, createdAt: '2026-01-01T00:00:00.000Z' },
      { id: 'staff-mgr', role: 'Manager', isOwner: false, createdAt: '2025-01-01T00:00:00.000Z' },
    ]);
    assert.equal(ownerId, 'staff-oldest');
  });

  it('non-owner SUPER_ADMIN strictly respects turned-off feature checkboxes', () => {
    const clientSuper = makeStaff({
      role: 'SUPER_ADMIN',
      isOwner: false,
      permissions: ['dashboard.view', 'orders.view'],
    });

    assert.equal(hasStaffPermission(clientSuper, 'dashboard.view'), true);
    assert.equal(hasStaffPermission(clientSuper, 'orders.view'), true);
    assert.equal(hasStaffPermission(clientSuper, 'products.view'), false);
    assert.equal(hasStaffPermission(clientSuper, 'settings.edit'), false);
    assert.equal(hasStaffPermission(clientSuper, 'staff.view'), false);
    assert.equal(hasStaffPermission(clientSuper, 'pricing.cost.view'), false);

    // Server-side hasAdminPermission must match
    assert.equal(hasAdminPermission(clientSuper, 'orders.view'), true);
    assert.equal(hasAdminPermission(clientSuper, 'products.view'), false);
    assert.equal(hasAdminPermission(clientSuper, 'settings.edit'), false);
  });

  it('non-owner SUPER_ADMIN with empty permissions [] has zero access (never falls back to full)', () => {
    const emptySuper = makeStaff({
      role: 'SUPER_ADMIN',
      isOwner: false,
      permissions: [],
    });

    assert.equal(hasStaffPermission(emptySuper, 'dashboard.view'), false);
    assert.equal(hasStaffPermission(emptySuper, 'orders.view'), false);
    assert.equal(hasAnyStaffPermission(emptySuper, ['products.view', 'settings.view']), false);
    assert.equal(hasAdminPermission(emptySuper, 'dashboard.view'), false);
    assert.equal(canAccessAdminRoute(emptySuper, '/admin'), false);
    assert.equal(canAccessAdminRoute(emptySuper, '/admin/orders'), false);
  });

  it('original owner (isOwner: true) always keeps full access to every permission and route', () => {
    const originalOwner = makeStaff({
      id: 'staff-owner-1',
      role: 'SUPER_ADMIN',
      isOwner: true,
      permissions: [],
    });

    assert.equal(hasStaffPermission(originalOwner, 'settings.edit'), true);
    assert.equal(hasStaffPermission(originalOwner, 'brand_new_future_feature.manage'), true);
    assert.equal(hasAdminPermission(originalOwner, 'brand_new_future_feature.manage'), true);
    assert.equal(canAccessAdminRoute(originalOwner, '/admin/staff'), true);
    assert.equal(canAccessAdminRoute(originalOwner, '/admin/settings'), true);
  });

  it('canAccessAdminRoute blocks turned-off pages for non-owner SUPER_ADMIN and fails closed on unknown routes', () => {
    const clientSuper = makeStaff({
      role: 'SUPER_ADMIN',
      isOwner: false,
      permissions: ['dashboard.view', 'orders.view'],
    });

    assert.equal(canAccessAdminRoute(clientSuper, '/admin'), true);
    assert.equal(canAccessAdminRoute(clientSuper, '/admin/orders'), true);
    assert.equal(canAccessAdminRoute(clientSuper, '/admin/products'), false);
    assert.equal(canAccessAdminRoute(clientSuper, '/admin/settings'), false);
    assert.equal(canAccessAdminRoute(clientSuper, '/admin/staff'), false);
    assert.equal(canAccessAdminRoute(clientSuper, '/admin/wholesale'), false);
    assert.equal(canAccessAdminRoute(clientSuper, '/admin/pages'), false);
    assert.equal(canAccessAdminRoute(clientSuper, '/admin/nonexistent-future-page'), false);
  });

  it('single central permission list: new features are off by default for limited accounts', () => {
    assert.equal(ALL_PERMISSION_KEYS.length, ALL_PERMISSIONS.length);
    for (const perm of ALL_PERMISSIONS) {
      assert.ok(PERMISSION_MODULES.includes(perm.module), `Module ${perm.module} must be in PERMISSION_MODULES`);
    }
    for (const rule of ADMIN_ROUTE_PERMISSIONS) {
      const resolved = getRequiredPermissionsForAdminRoute(rule.prefix);
      assert.deepEqual(resolved, rule.permissions);
    }

    const limitedSuper = makeStaff({
      role: 'SUPER_ADMIN',
      isOwner: false,
      permissions: [...ALL_PERMISSION_KEYS],
    });
    // Any newly added permission key not yet checked for this limited account is OFF by default
    assert.equal(hasStaffPermission(limitedSuper, 'analytics_v2.view'), false);
    assert.equal(hasAdminPermission(limitedSuper, 'analytics_v2.view'), false);
  });
});

