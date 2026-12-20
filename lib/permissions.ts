import { StaffUser, AdminRole } from '@/types/admin';
import {
  ALL_PERMISSION_KEYS,
  ROLE_DEFAULT_PERMISSIONS,
  PREDEFINED_ROLES,
  ALL_PERMISSIONS,
  PERMISSION_MODULES,
  PERMISSION_PRESETS,
  ADMIN_ROUTE_PERMISSIONS,
  getRequiredPermissionsForAdminRoute,
} from '@/lib/constants/permissions';

export {
  ALL_PERMISSION_KEYS,
  ROLE_DEFAULT_PERMISSIONS,
  PREDEFINED_ROLES,
  ALL_PERMISSIONS,
  PERMISSION_MODULES,
  PERMISSION_PRESETS,
  ADMIN_ROUTE_PERMISSIONS,
  getRequiredPermissionsForAdminRoute,
};

/**
 * Deterministically identifies the single original owner account:
 * the oldest Super Admin / Owner (or flagged isOwner) by createdAt ASC,
 * tie-broken by isOwner DESC then id ASC.
 */
export function resolveOriginalOwnerId(
  staffList: Array<{ id: string; role?: string; isOwner?: boolean; createdAt?: string }>
): string | null {
  if (!Array.isArray(staffList) || staffList.length === 0) return null;

  const candidates = staffList.filter((u) => {
    const roleUpper = (u.role || '').trim().toUpperCase();
    return roleUpper === 'SUPER_ADMIN' || roleUpper === 'OWNER' || Boolean(u.isOwner);
  });

  if (candidates.length === 0) return null;

  const sorted = [...candidates].sort((a, b) => {
    const tA = a.createdAt ? Date.parse(a.createdAt) : Number.MAX_SAFE_INTEGER;
    const tB = b.createdAt ? Date.parse(b.createdAt) : Number.MAX_SAFE_INTEGER;
    const safeA = Number.isNaN(tA) ? Number.MAX_SAFE_INTEGER : tA;
    const safeB = Number.isNaN(tB) ? Number.MAX_SAFE_INTEGER : tB;
    if (safeA !== safeB) return safeA - safeB;

    const oA = a.isOwner ? 1 : 0;
    const oB = b.isOwner ? 1 : 0;
    if (oA !== oB) return oB - oA;

    return String(a.id || '').localeCompare(String(b.id || ''));
  });

  return sorted[0]?.id || null;
}

export function getAdminAuthHeaders(operatorEmail?: string): HeadersInit {
  return {
    'Content-Type': 'application/json',
  };
}

export function hasStaffPermission(
  staff?: Pick<StaffUser, 'status' | 'isOwner' | 'role' | 'permissions'> | null,
  permissionKey?: string
): boolean {
  if (!staff || staff.status === 'inactive') return false;
  if (!permissionKey) return true;

  // ONLY the verified original owner bypasses feature checkboxes.
  // Every other account (including Super Admin) strictly respects its saved permissions.
  if (Boolean(staff.isOwner)) return true;

  // Respect explicit empty arrays ([] means all features turned off).
  // Only fall back to role defaults when permissions is not an array at all.
  const staffPerms = Array.isArray(staff.permissions)
    ? staff.permissions
    : (ROLE_DEFAULT_PERMISSIONS[staff.role] || []);

  if (staffPerms.length === 0) return false;
  if (staffPerms.includes('*')) return true;
  if (staffPerms.includes(permissionKey)) return true;

  // PRICING PERMISSIONS ARE STRICT - DO NOT AUTO-GRANT FROM OTHER DOMAINS!
  if (permissionKey.startsWith('pricing.')) {
    if (staffPerms.includes('pricing.*') || staffPerms.includes('*')) return true;
    return false;
  }

  // Semantic aliases: staff management
  if (
    (permissionKey === 'staff.add' || permissionKey === 'staff.create') &&
    (staffPerms.includes('staff.add') || staffPerms.includes('staff.create') || staffPerms.includes('staff.manage'))
  ) {
    return true;
  }
  if (permissionKey === 'staff.view' && (staffPerms.includes('staff.manage') || staffPerms.includes('staff.view'))) return true;
  if (permissionKey === 'staff.edit' && (staffPerms.includes('staff.manage') || staffPerms.includes('staff.edit'))) return true;
  if (permissionKey === 'staff.delete' && (staffPerms.includes('staff.manage') || staffPerms.includes('staff.delete'))) return true;
  if (permissionKey === 'staff.change_roles' && (staffPerms.includes('staff.manage') || staffPerms.includes('staff.change_roles') || staffPerms.includes('staff.edit'))) return true;
  if (permissionKey === 'staff.reset_passwords' && (staffPerms.includes('staff.manage') || staffPerms.includes('staff.reset_passwords') || staffPerms.includes('staff.edit'))) return true;

  // Semantic aliases: brands
  if (
    (permissionKey === 'brands.add' || permissionKey === 'brands.create') &&
    (staffPerms.includes('brands.add') || staffPerms.includes('brands.create') || staffPerms.includes('brands.manage'))
  ) {
    return true;
  }
  if (
    permissionKey === 'brands.view' &&
    (staffPerms.includes('brands.manage') || staffPerms.includes('brands.add') || staffPerms.includes('brands.edit') || staffPerms.includes('brands.view'))
  ) {
    return true;
  }
  if (permissionKey === 'brands.edit' && staffPerms.includes('brands.manage')) return true;
  if (permissionKey === 'brands.delete' && staffPerms.includes('brands.manage')) return true;

  // Semantic aliases: categories
  if (
    (permissionKey === 'categories.add' || permissionKey === 'categories.create') &&
    (staffPerms.includes('categories.add') || staffPerms.includes('categories.create') || staffPerms.includes('categories.manage'))
  ) {
    return true;
  }
  if (
    permissionKey === 'categories.view' &&
    (staffPerms.includes('categories.manage') || staffPerms.includes('categories.add') || staffPerms.includes('categories.edit') || staffPerms.includes('categories.view'))
  ) {
    return true;
  }
  if (permissionKey === 'categories.edit' && (staffPerms.includes('categories.manage') || staffPerms.includes('categories.edit'))) return true;
  if (permissionKey === 'categories.delete' && (staffPerms.includes('categories.manage') || staffPerms.includes('categories.delete'))) return true;

  // Semantic aliases: products (strictly isolated from inventory stock adjust!)
  if (
    (permissionKey === 'products.add' || permissionKey === 'products.create') &&
    (staffPerms.includes('products.add') || staffPerms.includes('products.create') || staffPerms.includes('products.manage'))
  ) {
    return true;
  }
  if (
    permissionKey === 'products.view' &&
    (staffPerms.includes('products.view') || staffPerms.includes('products.manage'))
  ) {
    return true;
  }
  if (
    permissionKey === 'products.edit' &&
    (staffPerms.includes('products.edit') || staffPerms.includes('products.manage'))
  ) {
    return true;
  }
  if (permissionKey === 'products.delete' && (staffPerms.includes('products.delete') || staffPerms.includes('products.manage'))) return true;

  // Semantic aliases: inventory
  if (
    permissionKey === 'inventory.view' &&
    (staffPerms.includes('inventory.view') || staffPerms.includes('inventory.manage'))
  ) {
    return true;
  }
  if (
    (permissionKey === 'inventory.adjust_stock' || permissionKey === 'inventory.stock.edit' || permissionKey === 'inventory.stock') &&
    (staffPerms.includes('inventory.adjust_stock') || staffPerms.includes('inventory.stock.edit') || staffPerms.includes('inventory.stock') || staffPerms.includes('inventory.manage'))
  ) {
    return true;
  }
  if (
    permissionKey === 'inventory.edit_warning' &&
    (staffPerms.includes('inventory.edit_warning') || staffPerms.includes('inventory.manage'))
  ) {
    return true;
  }
  if (
    permissionKey === 'inventory.shop_bill' &&
    (staffPerms.includes('inventory.shop_bill') || staffPerms.includes('inventory.manage'))
  ) {
    return true;
  }

  // Semantic aliases: orders
  if (
    permissionKey === 'orders.view' &&
    (staffPerms.includes('orders.view') || staffPerms.includes('orders.manage'))
  ) {
    return true;
  }
  if (
    permissionKey === 'orders.update_status' &&
    (staffPerms.includes('orders.update_status') || staffPerms.includes('orders.manage'))
  ) {
    return true;
  }
  if (
    permissionKey === 'orders.process' &&
    (staffPerms.includes('orders.process') || staffPerms.includes('orders.manage'))
  ) {
    return true;
  }

  // Semantic aliases: promotions & deals
  if (
    (permissionKey === 'promotions.add' || permissionKey === 'promotions.create') &&
    (staffPerms.includes('promotions.add') || staffPerms.includes('promotions.create') || staffPerms.includes('promotions.manage'))
  ) {
    return true;
  }
  if (permissionKey === 'deals.view' && (staffPerms.includes('deals.view') || staffPerms.includes('deals.manage'))) return true;
  if (permissionKey === 'wholesale.view' && (staffPerms.includes('wholesale.view') || staffPerms.includes('wholesale.manage'))) return true;

  return false;
}

export function hasAnyStaffPermission(
  staff?: Pick<StaffUser, 'status' | 'isOwner' | 'role' | 'permissions'> | null,
  permissionKeys: string[] = []
): boolean {
  if (!staff || staff.status === 'inactive') return false;
  if (permissionKeys.length === 0) return true;
  if (Boolean(staff.isOwner)) return true;
  return permissionKeys.some((key) => hasStaffPermission(staff, key));
}

export function isSuperAdmin(user?: StaffUser | null): boolean {
  return Boolean(user?.isOwner);
}

export function isAdminOrSuper(user?: StaffUser | null): boolean {
  return Boolean(user?.isOwner) || user?.role === 'SUPER_ADMIN' || user?.role === 'ADMIN';
}

export function isManager(user?: StaffUser | null): boolean {
  return user?.role === 'Manager' || user?.role === 'MANAGER';
}

/**
 * Checks if a staff user (or role string) is permitted to access a given admin route.
 * Evaluates fine-grained permissions against the single central ADMIN_ROUTE_PERMISSIONS list.
 */
export function canAccessAdminRoute(
  userOrRole: StaffUser | { role?: string; isOwner?: boolean; permissions?: string[]; status?: string; email?: string } | AdminRole | string | undefined | null,
  pathname: string
): boolean {
  if (!userOrRole) return false;

  // Clean path (strip query params and trailing slash)
  const cleanPath = pathname.split('?')[0].replace(/\/$/, '') || '/admin';

  // Login page is accessible without admin permissions
  if (cleanPath === '/admin/login') return true;

  let staffObj: Pick<StaffUser, 'status' | 'isOwner' | 'role' | 'permissions'>;

  if (typeof userOrRole === 'object') {
    if (userOrRole.status === 'inactive') return false;
    if (Boolean(userOrRole.isOwner)) return true;
    staffObj = {
      status: (userOrRole.status as 'active' | 'inactive') || 'active',
      isOwner: Boolean(userOrRole.isOwner),
      role: userOrRole.role || '',
      permissions: Array.isArray(userOrRole.permissions)
        ? userOrRole.permissions
        : (ROLE_DEFAULT_PERMISSIONS[userOrRole.role || ''] || []),
    };
  } else {
    const roleStr = String(userOrRole).toLowerCase().replace(/[\s_-]/g, '');
    if (roleStr === 'owner') return true;
    staffObj = {
      status: 'active',
      isOwner: false,
      role: String(userOrRole),
      permissions: ROLE_DEFAULT_PERMISSIONS[String(userOrRole)] || [],
    };
  }

  const required = getRequiredPermissionsForAdminRoute(cleanPath);
  if (!required) {
    // Default fail-closed for unspecified admin routes
    return false;
  }

  return hasAnyStaffPermission(staffObj, required);
}
