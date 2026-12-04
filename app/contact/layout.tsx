import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Contact Us',
  description: 'Contact AL-HAMD SHOP for order support, warranty claims, product inquiries, and wholesale assistance.',
};

export default function ContactLayout({ children }: { children: React.ReactNode }) {
  return children;
}

