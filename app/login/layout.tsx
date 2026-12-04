import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Customer Sign In',
  description: 'Sign in or create your AL-HAMD SHOP account to track orders and manage your wishlist.',
  robots: { index: false, follow: false },
};

export default function LoginLayout({ children }: { children: React.ReactNode }) {
  return children;
}

