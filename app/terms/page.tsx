import type { Metadata } from 'next';
import PolicyPageLayout from '@/components/ui/PolicyPageLayout';

export const revalidate = 300;

export const metadata: Metadata = {
  title: 'Terms of Service',
  description: 'Terms and conditions for shopping, ordering, and warranty coverage at AL-HAMD SHOP.',
};

export default function TermsPage() {
  return <PolicyPageLayout pageId="terms" fallbackTitle="Terms of Service" />;
}
