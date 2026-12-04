import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Shopping Bag',
  description: 'Review items in your shopping bag, apply promo codes, and proceed to checkout at AL-HAMD SHOP.',
  robots: { index: false, follow: false },
};

export default function CartLayout({ children }: { children: React.ReactNode }) {
  return children;
}

