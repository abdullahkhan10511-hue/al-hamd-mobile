import type { Metadata } from 'next';
import SearchPageClient from './SearchPageClient';

interface SearchPageProps {
  searchParams: Promise<{ q?: string }>;
}

export async function generateMetadata({ searchParams }: SearchPageProps): Promise<Metadata> {
  const sp = await searchParams;
  const q = (sp?.q || '').trim();
  if (q) {
    return {
      title: `Search: ${q}`,
      description: `Search results for "${q}" at AL-HAMD SHOP — genuine mobile accessories, chargers, cases, and audio gear.`,
      robots: { index: false, follow: true },
    };
  }
  return {
    title: 'Search Catalog',
    description: 'Search mobile accessories, chargers, cables, earbuds, cases, and power banks at AL-HAMD SHOP.',
  };
}

export default function SearchPage() {
  return <SearchPageClient />;
}
