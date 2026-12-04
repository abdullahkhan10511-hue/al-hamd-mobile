import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Track Order',
  description: 'Check the live status of your AL-HAMD SHOP order using your order number and phone number.',
};

export default function TrackOrderLayout({ children }: { children: React.ReactNode }) {
  return children;
}

