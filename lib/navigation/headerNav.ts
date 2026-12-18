/**
 * Storefront header menu, built the same way on the server (root layout) and in the browser (Header).
 * Client-safe: no server imports.
 *
 * Rules:
 *  - removed/excluded links (About, Contact, Deals, FAQ, Track Order) are never rendered in header nav;
 *  - every item with visible === false is hidden, desktop and mobile;
 *  - published pages marked "show in header" are added only when not excluded and when the menu has no entry for that page.
 */
import type { CustomPage, NavigationItem } from '@/types/admin';

type PageLike = Pick<CustomPage, 'id' | 'slug' | 'title' | 'status' | 'order'> &
  Partial<Pick<CustomPage, 'showInHeader' | 'showInMobile'>>;

const EXCLUDED_NAV_HREFS = new Set(['/about', '/contact', '/deals', '/faq', '/track-order', '/blog']);
const EXCLUDED_NAV_LABELS = new Set(['about', 'about us', 'contact', 'contact us', 'deals', 'faq', 'track order', 'blog']);
const EXCLUDED_PAGE_SLUGS = new Set(['about', 'contact', 'deals', 'faq', 'track-order', 'shipping-policy', 'refund-policy', 'return-policy']);

function isExcludedNavItem(n: Pick<NavigationItem, 'href' | 'label'>): boolean {
  const href = String(n.href || '').trim().toLowerCase().replace(/\/+$/, '') || '/';
  const label = String(n.label || '').trim().toLowerCase();
  return EXCLUDED_NAV_HREFS.has(href) || EXCLUDED_NAV_LABELS.has(label);
}

function isExcludedPage(p: Pick<PageLike, 'id' | 'slug'>): boolean {
  const slug = String(p.slug || '').trim().toLowerCase().replace(/^\//, '');
  const id = String(p.id || '').trim().toLowerCase();
  return EXCLUDED_PAGE_SLUGS.has(slug) || EXCLUDED_PAGE_SLUGS.has(id);
}

export function buildHeaderNavigation(
  rawNav: NavigationItem[],
  pages: PageLike[]
): { navItems: NavigationItem[]; mobilePages: PageLike[] } {
  const baseNav = rawNav.filter((n) => {
    if (n.visible === false) return false;
    if (isExcludedNavItem(n)) return false;
    return true;
  });

  const pageNavItems: NavigationItem[] = pages
    .filter((p) => p.status === 'Published' && p.showInHeader)
    .filter((p) => !isExcludedPage(p))
    .filter((p) => !rawNav.some((b) => b.href === `/${p.slug}` || b.href === p.slug))
    .map((p) => ({
      id: `page-nav-${p.id}`,
      label:
        p.title
          .replace(/AL[·\-\s]HAMD/gi, '')
          .replace(/Mobile Accessories/gi, '')
          .replace(/\bSHOP\b/gi, '')
          .trim() || p.title,
      href: `/${p.slug}`,
      displayOrder: 50 + (p.order || 0),
      visible: true,
    }));

  const navItems = [...baseNav, ...pageNavItems].sort((a, b) => (a.displayOrder || 0) - (b.displayOrder || 0));

  const hiddenHrefs = new Set(rawNav.filter((n) => n.visible === false).map((n) => n.href));
  const mobilePages = pages.filter((p) => {
    if (p.status !== 'Published' || !p.showInMobile) return false;
    if (isExcludedPage(p)) return false;
    return !hiddenHrefs.has(`/${p.slug}`);
  });

  return { navItems, mobilePages };
}
