import 'server-only';
import { CustomPage } from '@/types/admin';
import { isDbConfigured } from './mysql';
import { getAllPagesFromDb, getPageBySlugFromDb } from './repositories/pages';
import { readPersistentPages } from './pagesStorage';
import { seedPages } from './pages';

const REMOVED_PAGE_SLUGS = new Set([
  'about',
  'faq',
  'track-order',
  'shipping-policy',
  'refund-policy',
  'return-policy',
]);

export function isRemovedPageSlug(slugOrId: string | undefined | null): boolean {
  const clean = String(slugOrId || '').trim().toLowerCase().replace(/^\//, '');
  return REMOVED_PAGE_SLUGS.has(clean);
}

export async function getServerPages(): Promise<CustomPage[]> {
  let pages: CustomPage[] = [];
  if (isDbConfigured()) {
    try {
      const dbPages = await getAllPagesFromDb();
      if (dbPages && dbPages.length > 0) pages = dbPages;
    } catch (err) {
      console.warn('MySQL error in getServerPages:', err);
    }
  }
  if (pages.length === 0) {
    const persistent = readPersistentPages();
    pages = persistent && persistent.length > 0 ? persistent : seedPages;
  }
  return pages.filter((p) => !isRemovedPageSlug(p.slug) && !isRemovedPageSlug(p.id));
}

export async function getServerPageById(idOrSlug: string): Promise<CustomPage | null> {
  const clean = (idOrSlug || '').trim().toLowerCase().replace(/^\//, '');
  if (isRemovedPageSlug(clean)) return null;
  if (isDbConfigured()) {
    try {
      const dbPage = await getPageBySlugFromDb(clean);
      if (dbPage) return dbPage;
    } catch (err) {
      console.warn(`MySQL error in getServerPageById(${clean}):`, err);
    }
  }
  const all = await getServerPages();
  return (
    all.find(
      (p) =>
        (p.id && p.id.toLowerCase() === clean) ||
        (p.slug && p.slug.toLowerCase().replace(/^\//, '') === clean)
    ) || null
  );
}

