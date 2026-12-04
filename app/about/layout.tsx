import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'About Us',
  description: 'Learn about AL-HAMD SHOP, authorized mobile accessories, genuine brands, and nationwide service in Pakistan.',
};

export default function AboutLayout({ children }: { children: React.ReactNode }) {
  return children;
}

