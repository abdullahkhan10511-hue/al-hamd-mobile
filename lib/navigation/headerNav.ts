/**
 * Storefront header menu, built the same way on the server (root layout) and in the browser (Header).
 * Client-safe: no server imports.
 *
 * Rules:
 *  - every item with visible === false is hidden (About, Contact, Deals included), desktop and mobile;
 *  - About also needs its page to be Published and allowed in the header;
 *  - published pages marked "show in header" are added only when the menu has no entry for that page
 *    (a hidden menu entry still counts, so hiding "Contact" cannot bring it back as a page link).
 */
import type { CustomPage, NavigationItem } from '@/types/admin';

type PageLike = Pick<CustomPage, 'id' | 'slug' | 'title' | 'status' | 'order'> &
  Partial<Pick<CustomPage, 'showInHeader' | 'showInMobile'>>;

const isAboutItem = (n: Pick<NavigationItem, 'href' | 'label'>) =>
  n.href === '/about' || String(n.label || '').toLowerCase() === 'about';

export function buildHeaderNavigation(
  rawNav: NavigationItem[],
  pages: PageLike[]
): { navItems: NavigationItem[]; mobilePages: PageLike[]; isAboutEnabled: boolean } {
  const aboutPage = pages.find((p) => p.id === 'about' || p.slug === 'about');
  const aboutNavItem = rawNav.find(isAboutItem);
  const isAboutNavVisible = aboutNavItem ? aboutNavItem.visible !== false : true;
  const isAboutPageVisible = aboutPage ? aboutPage.status === 'Published' && aboutPage.showInHeader !== false : true;
  const isAboutEnabled = isAboutNavVisible && isAboutPageVisible;

  const baseNav = rawNav.filter((n) => {
    if (n.visible === false) return false;
    if (isAboutItem(n)) return isAboutEnabled;
    return true;
  });

  const pageNavItems: NavigationItem[] = pages
    .filter((p) => p.status === 'Published' && p.showInHeader)
    .filter((p) => !rawNav.some((b) => b.href === `/${p.slug}` || b.href === p.slug))
    .filter((p) => p.slug !== 'about' && p.id !== 'about')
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
    if (p.slug === 'about' || p.id === 'about') {
      if (!isAboutEnabled) return false;
      if (navItems.some((n) => n.href === '/about')) return false;
      return true;
    }
    // A page whose menu entry the admin switched off is hidden from the mobile drawer too
    return !hiddenHrefs.has(`/${p.slug}`);
  });

  return { navItems, mobilePages, isAboutEnabled };
}
