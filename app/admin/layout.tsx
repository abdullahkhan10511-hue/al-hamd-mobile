'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  LayoutDashboard,
  ShoppingBag,
  Package,
  Layers,
  Tag,
  Warehouse,
  Users,
  TrendingUp,
  Sparkles,
  Image as ImageIcon,
  Menu as MenuIcon,
  FileText,
  Settings,
  ShieldAlert,
  FileCode,
  Globe,
  Bell,
  Search,
  LogOut,
  ExternalLink,
  ChevronRight,
  X,
  Printer,
  History,
  Flame,
  CreditCard,
  Lock,
  ReceiptText,
  MapPin,
  Palette,
  Store,
  TicketPercent,
  Building2,
  Crown,
  MessageSquare,
  Zap,
  CheckCircle2,
  LogIn,
  ClipboardCheck,
} from 'lucide-react';
import { AdminAuthProvider, useAdminAuth } from '@/context/AdminAuthContext';
import type { DashboardNotificationItem } from '@/lib/db/repositories/dashboard';
import { canAccessAdminRoute } from '@/lib/permissions';

interface NavItemConfig {
  label: string;
  href: string;
  icon: any;
  permission?: string;
  permissions?: string[];
  superOnly?: boolean;
}

// Master Admin Navigation Items mapped to permissions
const allAdminNavItems: NavItemConfig[] = [
  { label: 'Dashboard', href: '/admin', icon: LayoutDashboard, permission: 'dashboard.view' },
  { label: 'Shop Counter / POS', href: '/admin/pos', icon: Store, permissions: ['pos.view', 'orders.view'] },
  { label: 'Orders', href: '/admin/orders', icon: ShoppingBag, permission: 'orders.view' },
  { label: 'Invoices & Bills', href: '/admin/invoices', icon: Printer, permissions: ['orders.print_bills', 'orders.view'] },
  { label: 'Store & Bill Settings', href: '/admin/bill-settings', icon: ReceiptText, permissions: ['settings.view', 'orders.print_bills'] },
  { label: 'Payment Methods & CMS', href: '/admin/payment-methods', icon: CreditCard, permissions: ['settings.payment_methods', 'settings.edit', 'settings.view'] },
  { label: 'Products', href: '/admin/products', icon: Package, permissions: ['products.view', 'products.create', 'products.add', 'products.edit'] },
  { label: 'Pricing Check', href: '/admin/pricing-check', icon: ClipboardCheck, permission: 'pricing.check' },
  { label: 'New Arrivals', href: '/admin/new-arrivals', icon: Sparkles, permission: 'content.new_arrivals' },
  { label: 'Best Sellers', href: '/admin/best-sellers', icon: Flame, permission: 'content.best_sellers' },
  { label: 'Categories', href: '/admin/categories', icon: Layers, permission: 'categories.view' },
  { label: 'Brands', href: '/admin/brands', icon: Tag, permissions: ['brands.view', 'brands.manage', 'brands.add', 'brands.create', 'brands.edit'] },
  { label: 'Inventory (Warehouse)', href: '/admin/inventory', icon: Warehouse, permission: 'inventory.view' },
  { label: 'Shop Inventory', href: '/admin/shop-inventory', icon: Store, permissions: ['inventory.view_shop', 'inventory.view'] },
  { label: 'Customers', href: '/admin/customers', icon: Users, permission: 'customers.view' },
  { label: 'Customer Inquiries', href: '/admin/inquiries', icon: MessageSquare, permissions: ['inquiries.view', 'customers.view'] },
  { label: 'Wholesale Accounts', href: '/admin/wholesale', icon: Building2, permissions: ['wholesale.view', 'wholesale.manage'] },
  { label: 'Super Wholesale Accounts', href: '/admin/super-wholesale', icon: Crown, permissions: ['wholesale.view', 'wholesale.manage'] },
  { label: 'Sales & Reports', href: '/admin/sales', icon: TrendingUp, permissions: ['finance.view', 'orders.view'] },
  { label: 'Home Carousel', href: '/admin/home-carousel', icon: Sparkles, permissions: ['content.homepage', 'settings.appearance'] },
  { label: 'Homepage Animations', href: '/admin/homepage-animations', icon: Sparkles, permissions: ['settings.appearance', 'content.homepage'] },
  { label: 'Homepage Control', href: '/admin/homepage', icon: Sparkles, permission: 'content.homepage' },
  { label: 'Deals', href: '/admin/deals', icon: Zap, permissions: ['deals.view', 'deals.manage', 'promotions.view'] },
  { label: 'Promo Codes', href: '/admin/promo-codes', icon: TicketPercent, permissions: ['promotions.view', 'promotions.add', 'promotions.create', 'promotions.edit'] },
  { label: 'Navigation Menu', href: '/admin/navigation', icon: MenuIcon, permission: 'content.navigation' },
  { label: 'Pages & Legal', href: '/admin/pages', icon: FileCode, permissions: ['pages.view', 'pages.edit', 'pages.create'] },
  { label: 'Shop Location', href: '/admin/shop-location', icon: MapPin, permission: 'settings.view' },
  { label: 'WhatsApp Button', href: '/admin/whatsapp', icon: MessageSquare, permissions: ['settings.appearance', 'settings.view'] },
  { label: 'Store Settings', href: '/admin/settings', icon: Settings, permissions: ['settings.view', 'settings.edit'] },
  { label: 'Order Success Page', href: '/admin/settings/order-success', icon: CheckCircle2, permissions: ['settings.appearance', 'settings.view', 'settings.edit'] },
  { label: 'SEO & Website Settings', href: '/admin/settings/seo', icon: Globe, permissions: ['settings.view', 'settings.edit'] },
  { label: 'Login Appearance', href: '/admin/settings/login-appearance', icon: Palette, permissions: ['settings.view', 'settings.edit'] },
  { label: 'Staff Management', href: '/admin/staff', icon: Users, permissions: ['staff.view', 'staff.manage', 'staff.add', 'staff.create', 'staff.edit'] },
  { label: 'Activity Logs', href: '/admin/activity', icon: History, permissions: ['staff.view', 'settings.view'] },
];

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <AdminAuthProvider>
      <AdminShell>{children}</AdminShell>
    </AdminAuthProvider>
  );
}

function AccessDeniedView({
  userRole,
  pathname,
  fallbackHref = '/admin',
  fallbackLabel = 'Return to Dashboard',
}: {
  userRole?: string;
  pathname: string;
  fallbackHref?: string;
  fallbackLabel?: string;
}) {
  const router = useRouter();
  const [countdown, setCountdown] = useState(5);
  const redirectedRef = React.useRef(false);

  useEffect(() => {
    const timer = setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (countdown <= 0 && !redirectedRef.current) {
      redirectedRef.current = true;
      router.replace(fallbackHref);
    }
  }, [countdown, router, fallbackHref]);

  return (
    <div className="min-h-[70vh] flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-white rounded-3xl p-8 sm:p-10 border border-neutral-200 shadow-xl text-center space-y-4">
        <div className="w-16 h-16 rounded-3xl bg-rose-50 text-rose-600 flex items-center justify-center mx-auto border border-rose-100 shadow-inner">
          <ShieldAlert className="w-8 h-8" />
        </div>
        <div>
          <span className="text-[10px] font-extrabold uppercase tracking-widest text-rose-600 bg-rose-50 border border-rose-200 px-3 py-1 rounded-full">
            403 Forbidden
          </span>
          <h2 className="text-xl sm:text-2xl font-extrabold text-neutral-950 mt-3">
            Access Denied
          </h2>
          <p className="text-xs text-neutral-600 mt-2 leading-relaxed">
            Your staff account role (<strong className="text-neutral-900">{userRole || 'Staff Member'}</strong>) does not have authorization to access <code className="bg-neutral-100 px-1.5 py-0.5 rounded text-neutral-900 font-mono text-[11px]">{pathname}</code>.
          </p>
          <p className="text-[11px] text-neutral-400 mt-1 leading-relaxed">
            Module access is dynamically controlled by Role-Based Access Control (RBAC). Please contact the store administrator if you require additional operational permissions.
          </p>
        </div>

        <div className="pt-4 border-t border-neutral-100 flex flex-col gap-2">
          <Link
            href={fallbackHref}
            className="w-full py-3 px-4 rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white font-semibold text-xs transition-colors flex items-center justify-center gap-2 cursor-pointer shadow-sm"
          >
            <span>{fallbackLabel}</span>
          </Link>
          <span className="text-[10px] text-neutral-400">
            Automatically redirecting in {countdown}s...
          </span>
        </div>
      </div>
    </div>
  );
}

function AdminShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const {
    admin,
    logout,
    isSuperAdmin,
    isManager,
    isAuthenticated,
    isLoading,
    authLoading,
    hasPermission,
    hasAnyPermission,
  } = useAdminAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notifications, setNotifications] = useState<DashboardNotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [readIds, setReadIds] = useState<Set<string>>(new Set());
  const [paymentPendingCount, setPaymentPendingCount] = useState(0);
  const [noAccessBanner, setNoAccessBanner] = useState(false);

  // Show "No access" banner when redirected from a blocked admin page
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('notice') === 'no_access') {
      setNoAccessBanner(true);
      params.delete('notice');
      const qs = params.toString();
      const cleanUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
      window.history.replaceState({}, '', cleanUrl);
    }
  }, [pathname]);

  // "Payment pending" badge on the Orders item (refreshes every minute and after any order action)
  useEffect(() => {
    if (!admin) return;
    let active = true;
    const load = () =>
      fetch('/api/admin/orders/summary', { credentials: 'include', cache: 'no-store' })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (active && data?.success) setPaymentPendingCount(Number(data.counts?.['payment-pending'] || 0));
        })
        .catch(() => {});
    load();
    const timer = window.setInterval(load, 60000);
    window.addEventListener('orders:changed', load);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('orders:changed', load);
    };
  }, [admin]);

  useEffect(() => {
    if (!admin) return;
    let active = true;
    fetch('/api/admin/dashboard', { credentials: 'include', cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data?.success || !data.summary?.notifications?.ok) return;
        const n = data.summary.notifications.data;
        setNotifications(Array.isArray(n?.items) ? n.items : []);
        setUnreadCount(Number(n?.unreadCount || 0));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [admin]);

  useEffect(() => {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return;
      const keysToDelete: string[] = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i);
        if (!k) continue;
        if (k.startsWith('alhamd_store_') || k === 'admin_users') {
          keysToDelete.push(k);
        }
      }
      for (const k of keysToDelete) {
        window.localStorage.removeItem(k);
      }
    } catch {}
  }, []);

  // Check if current user is authorized for the active route
  const isAuthorized = admin ? canAccessAdminRoute(admin, pathname) : true;

  // Dynamically filter navigation items from the single central route permission list
  const navItems = allAdminNavItems.filter((item) => {
    if (!admin) return false;
    return canAccessAdminRoute(admin, item.href);
  });

  const firstAllowed = navItems.find((item) => item.href !== '/admin' && item.href !== '/admin/dashboard');

  // Client-side route protection redirect if unauthenticated
  // All React hooks MUST be declared at the top before any conditional returns!
  useEffect(() => {
    if (!isLoading && !authLoading && (!isAuthenticated || !admin) && pathname !== '/admin/login') {
      const redirectUrl =
        pathname !== '/admin' && pathname !== '/admin/dashboard'
          ? `/admin/login?next=${encodeURIComponent(pathname)}&redirect=${encodeURIComponent(pathname)}`
          : '/admin/login';
      router.replace(redirectUrl);
    }
  }, [isLoading, authLoading, isAuthenticated, admin, pathname, router]);

  // Redirect unauthorized admin pages immediately to dashboard (or first allowed page) with "No access"
  useEffect(() => {
    if (!isLoading && !authLoading && isAuthenticated && admin && pathname !== '/admin/login' && !isAuthorized) {
      const isDashboardRoute = pathname === '/admin' || pathname === '/admin/dashboard';
      if (!isDashboardRoute && canAccessAdminRoute(admin, '/admin')) {
        router.replace('/admin?notice=no_access');
      } else if (firstAllowed?.href && firstAllowed.href !== pathname) {
        router.replace(`${firstAllowed.href}?notice=no_access`);
      }
    }
  }, [isLoading, authLoading, isAuthenticated, admin, pathname, isAuthorized, firstAllowed, router]);

  // If on login page, render plain without sidebar (AFTER all hooks are executed)
  if (pathname === '/admin/login') {
    return <>{children}</>;
  }

  // Loading state while auth hydrates
  if (isLoading || authLoading) {
    return (
      <div className="min-h-screen bg-neutral-950 flex flex-col items-center justify-center text-white p-4">
        <div className="w-10 h-10 border-2 border-white/20 border-t-white rounded-full animate-spin mb-4" />
        <p className="text-xs text-neutral-400 font-mono tracking-wider uppercase">
          Verifying Staff Permissions...
        </p>
      </div>
    );
  }

  // Not authenticated / session expired (never render a blank page)
  if (!isAuthenticated || !admin) {
    const nextDestination =
      pathname && pathname !== '/admin' && pathname !== '/admin/dashboard'
        ? `/admin/login?next=${encodeURIComponent(pathname)}&redirect=${encodeURIComponent(pathname)}`
        : '/admin/login';

    return (
      <div className="min-h-screen bg-neutral-950 flex flex-col items-center justify-center text-white p-4">
        <div className="max-w-md w-full bg-neutral-900 border border-neutral-800 rounded-3xl p-8 sm:p-10 text-center space-y-4 shadow-2xl">
          <div className="w-14 h-14 rounded-2xl bg-amber-500/10 text-amber-400 flex items-center justify-center mx-auto border border-amber-500/20 shadow-inner">
            <Lock className="w-7 h-7" />
          </div>
          <div>
            <h2 className="text-xl sm:text-2xl font-extrabold text-white tracking-tight">
              Session Expired
            </h2>
            <p className="text-xs text-neutral-400 mt-2 leading-relaxed">
              Session expired, please log in again.
            </p>
          </div>
          <div className="pt-2">
            <Link
              href={nextDestination}
              className="w-full py-3 px-4 rounded-xl bg-white hover:bg-neutral-100 text-neutral-950 font-bold text-xs tracking-wider uppercase transition-colors flex items-center justify-center gap-2 shadow-md"
            >
              <LogIn className="w-4 h-4" />
              <span>Log in again</span>
            </Link>
          </div>
          <span className="text-[11px] text-neutral-500 block">
            Redirecting to login...
          </span>
        </div>
      </div>
    );
  }

  // Print pages (invoice) render only the document: no sidebar, header or buttons
  if (/^\/admin\/orders\/[^/]+\/print\/?$/.test(pathname)) {
    return isAuthorized ? <>{children}</> : <div className="p-10 text-sm">You do not have permission to print this invoice.</div>;
  }

  const visibleUnreadCount = Math.max(0, unreadCount - readIds.size);

  const panelBadgeLabel = isSuperAdmin
    ? 'ADMIN PANEL'
    : `${(admin.role || 'STAFF').toUpperCase()} PANEL`;

  return (
    <div className="min-h-screen bg-neutral-100 text-neutral-900 flex font-sans antialiased print:min-h-0 print:bg-white print:block">
      {/* Sidebar for Desktop */}
      <aside className="hidden lg:flex flex-col w-64 bg-neutral-950 text-white border-r border-neutral-800 shrink-0 select-none print:hidden">
        {/* Brand Header */}
        <div className="p-5 border-b border-neutral-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div
              className={`w-8 h-8 rounded-lg font-extrabold flex items-center justify-center text-xs tracking-wider ${
                isSuperAdmin
                  ? 'bg-white text-neutral-950'
                  : 'bg-amber-400 text-neutral-950'
              }`}
            >
              AL
            </div>
            <div>
              <span className="font-bold text-sm tracking-tight text-white uppercase block">
                AL·HAMD
              </span>
              <span
                className={`text-[10px] font-mono tracking-wider font-semibold uppercase ${
                  isSuperAdmin ? 'text-emerald-400' : 'text-amber-400'
                }`}
              >
                {panelBadgeLabel}
              </span>
            </div>
          </div>
        </div>

        {/* Role Scope Notice for Non-Super Admin */}
        {!isSuperAdmin && (
          <div className="mx-3 mt-3 px-3 py-2 rounded-xl bg-amber-400/10 border border-amber-400/20 text-amber-300 text-[11px] font-medium flex items-center gap-2">
            <Lock className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">
              {admin.role} ({admin.permissions?.length || 0} permissions)
            </span>
          </div>
        )}

        {/* Navigation list */}
        <nav className="flex-1 overflow-y-auto p-3 space-y-1 text-xs">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive =
              pathname === item.href ||
              (item.href !== '/admin' && pathname.startsWith(item.href));

            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center justify-between px-3 py-2.5 rounded-xl font-medium transition-colors ${
                  isActive
                    ? 'bg-neutral-800 text-white font-semibold shadow-xs'
                    : 'text-neutral-400 hover:text-white hover:bg-neutral-900'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <Icon className={`w-4 h-4 ${isActive ? 'text-white' : 'text-neutral-500'}`} />
                  <span>{item.label}</span>
                </div>
                {item.href === '/admin/orders' && paymentPendingCount > 0 ? (
                  <span className="min-w-[1.25rem] px-1.5 py-0.5 rounded-full bg-amber-500 text-white text-[10px] font-bold text-center" title={`${paymentPendingCount} payment pending`}>
                    {paymentPendingCount}
                  </span>
                ) : (
                  isActive && <ChevronRight className="w-3.5 h-3.5 text-neutral-400" />
                )}
              </Link>
            );
          })}
        </nav>

        {/* Profile Footer */}
        <div className="p-4 border-t border-neutral-800/80 bg-neutral-900/50 flex items-center justify-between">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold text-white shrink-0 overflow-hidden ${
                isSuperAdmin
                  ? 'bg-neutral-800 border border-neutral-700'
                  : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
              }`}
            >
              {admin?.avatar ? (
                <img src={admin.avatar} alt={admin.name} className="w-full h-full object-cover" />
              ) : (
                admin?.name?.slice(0, 2).toUpperCase() || 'ST'
              )}
            </div>
            <div className="truncate">
              <p className="text-xs font-semibold text-white truncate">{admin?.name || 'Staff'}</p>
              <span
                className={`text-[10px] font-mono uppercase tracking-wider font-bold ${
                  isSuperAdmin ? 'text-emerald-400' : 'text-amber-400'
                }`}
              >
                {admin?.role || 'STAFF'}
              </span>
            </div>
          </div>

          <button
            onClick={logout}
            className="p-1.5 rounded-lg hover:bg-neutral-800 text-neutral-400 hover:text-rose-400 transition-colors cursor-pointer"
            title="Sign out"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </aside>

      {/* Main Area */}
      <div className="flex-1 flex flex-col min-w-0 print:block print:w-full">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 bg-white border-b border-neutral-200/80 px-4 sm:px-6 py-3 flex items-center justify-between gap-4 shadow-xs print:hidden">
          {/* Mobile menu trigger & Live Store */}
          <div className="flex items-center gap-3">
            <button
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-2 rounded-lg text-neutral-600 hover:text-neutral-900 hover:bg-neutral-100"
              aria-label="Open navigation drawer"
            >
              <MenuIcon className="w-5 h-5" />
            </button>

            <Link
              href="/"
              target="_blank"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-neutral-100 hover:bg-neutral-200 text-xs font-semibold text-neutral-700 transition-colors"
            >
              <span>Live Store</span>
              <ExternalLink className="w-3 h-3 text-neutral-400" />
            </Link>

            <span
              className={`text-xs font-bold px-2.5 py-0.5 rounded-full uppercase tracking-wider ${
                isSuperAdmin
                  ? 'bg-neutral-100 text-neutral-800 border border-neutral-200'
                  : 'bg-amber-100 text-amber-800 border border-amber-200'
              }`}
            >
              {panelBadgeLabel}
            </span>
          </div>

          {/* Right Actions */}
          <div className="flex items-center gap-2 sm:gap-4">
            {/* Notification Dropdown */}
            <div className="relative">
              <button
                onClick={() => setNotificationsOpen(!notificationsOpen)}
                className="relative p-2 rounded-full hover:bg-neutral-100 text-neutral-600 hover:text-neutral-900 transition-colors cursor-pointer"
                aria-label="Notifications"
              >
                <Bell className="w-5 h-5" />
                {visibleUnreadCount > 0 && (
                  <span className="absolute top-1 right-1 min-w-4 h-4 px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center leading-none">
                    {visibleUnreadCount > 99 ? '99+' : visibleUnreadCount}
                  </span>
                )}
              </button>

              {/* Notification Popover */}
              {notificationsOpen && (
                <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-white rounded-2xl shadow-xl border border-neutral-200 p-4 z-50">
                  <div className="flex items-center justify-between pb-3 border-b border-neutral-100">
                    <h4 className="text-xs font-bold text-neutral-900 uppercase tracking-wider">
                      Notifications ({visibleUnreadCount})
                    </h4>
                    <button
                      onClick={() => setNotificationsOpen(false)}
                      className="text-xs text-neutral-400 hover:text-neutral-700"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="divide-y divide-neutral-100 max-h-80 overflow-y-auto mt-2">
                    {notifications.length === 0 ? (
                      <p className="py-6 text-center text-xs text-neutral-400">All caught up.</p>
                    ) : (
                      notifications.map((n) => {
                        const isRead = readIds.has(n.id);
                        return (
                          <Link
                            key={n.id}
                            href={n.href}
                            onClick={() => {
                              setReadIds((prev) => new Set(prev).add(n.id));
                              setNotificationsOpen(false);
                            }}
                            className={`block p-3 rounded-xl transition-colors cursor-pointer hover:bg-neutral-100 ${
                              isRead ? 'opacity-60' : 'bg-neutral-50 font-medium'
                            }`}
                          >
                            <p className="text-xs font-bold text-neutral-900">{n.title}</p>
                            <p className="text-xs text-neutral-600 mt-0.5">{n.message}</p>
                            <span className="text-[10px] text-neutral-400 mt-1 block">
                              {new Date(n.timestamp).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          </Link>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Current Staff Pill */}
            <div className="hidden sm:flex items-center gap-2 pl-3 border-l border-neutral-200">
              <span
                className={`w-2 h-2 rounded-full ${
                  isSuperAdmin ? 'bg-emerald-500' : 'bg-amber-500'
                } animate-pulse`}
              />
              <div className="flex flex-col text-left">
                <span className="text-xs font-semibold text-neutral-800 truncate max-w-[150px]">
                  {admin.name || 'Account'}
                </span>
              </div>
            </div>
          </div>
        </header>

                {/* Step 14 Phase 1: Two-Factor Authentication Prompt / Migration Banner */}
        <div className="px-4 sm:px-6 lg:px-8 pt-4">
          {admin.requiresTotpEnrollment && (
            <div className="mb-4 p-4 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-900 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0" />
                <div>
                  <p className="text-xs font-bold">Two-Factor Authentication Required</p>
                  <p className="text-xs text-amber-800">
                    Your account role requires two-factor authentication (TOTP) to secure store administrative access.
                  </p>
                </div>
              </div>
              <Link
                href="/admin/staff/2fa"
                className="px-3.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs shrink-0 transition-colors shadow-sm"
              >
                Enroll Now
              </Link>
            </div>
          )}
        </div>

        {/* Content Body with Route Guard Check */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 overflow-y-auto print:p-0 print:overflow-visible">
          {noAccessBanner && (
            <div
              role="alert"
              className="mb-4 px-4 py-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center justify-between gap-3 shadow-xs"
            >
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0" />
                <span>No access — You do not have permission to open that page.</span>
              </div>
              <button
                type="button"
                onClick={() => setNoAccessBanner(false)}
                className="text-rose-500 hover:text-rose-800 p-1 cursor-pointer"
                aria-label="Dismiss notice"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
          {isAuthorized ? (
            children
          ) : (
            <AccessDeniedView
              userRole={admin.role}
              pathname={pathname}
              fallbackHref={canAccessAdminRoute(admin, '/admin') ? '/admin?notice=no_access' : (firstAllowed?.href || '/admin/login')}
              fallbackLabel={canAccessAdminRoute(admin, '/admin') ? 'Return to Dashboard' : (firstAllowed ? `Go to ${firstAllowed.label}` : 'Return to Login')}
            />
          )}
        </main>
      </div>

      {/* Mobile Sidebar Drawer */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-50 lg:hidden print:hidden">
          <div
            onClick={() => setSidebarOpen(false)}
            className="fixed inset-0 bg-black/60 backdrop-blur-xs"
          />

          <div className="fixed inset-y-0 left-0 w-4/5 max-w-xs bg-neutral-950 text-white z-50 flex flex-col justify-between overflow-y-auto">
            <div className="p-5 border-b border-neutral-800 flex items-center justify-between">
              <div>
                <span className="font-bold text-sm uppercase tracking-wider block">AL·HAMD</span>
                <span
                  className={`text-[10px] font-mono font-semibold uppercase ${
                    isSuperAdmin ? 'text-emerald-400' : 'text-amber-400'
                  }`}
                >
                  {panelBadgeLabel}
                </span>
              </div>
              <button
                onClick={() => setSidebarOpen(false)}
                className="text-neutral-400 hover:text-white p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <nav className="flex-1 overflow-y-auto p-3 space-y-1 text-xs">
              {navItems.map((item) => {
                const Icon = item.icon;
                const isActive = pathname === item.href;

                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setSidebarOpen(false)}
                    className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl font-medium ${
                      isActive
                        ? 'bg-neutral-800 text-white font-bold'
                        : 'text-neutral-400 hover:text-white'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{item.label}</span>
                    {item.href === '/admin/orders' && paymentPendingCount > 0 && (
                      <span className="ml-auto min-w-[1.25rem] px-1.5 py-0.5 rounded-full bg-amber-500 text-white text-[10px] font-bold text-center">
                        {paymentPendingCount}
                      </span>
                    )}
                  </Link>
                );
              })}
            </nav>

            <div className="p-4 border-t border-neutral-800 flex items-center justify-between">
              <div className="truncate pr-2">
                <p className="text-xs font-semibold text-white truncate">{admin.name}</p>
                <span
                  className={`text-[10px] font-mono uppercase ${
                    isSuperAdmin ? 'text-emerald-400' : 'text-amber-400'
                  }`}
                >
                  {admin.role}
                </span>
              </div>
              <button
                onClick={logout}
                className="text-rose-400 hover:text-rose-300 text-xs font-semibold shrink-0 cursor-pointer"
              >
                Sign Out
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
