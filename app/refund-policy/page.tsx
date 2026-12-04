import type { Metadata } from 'next';
import PolicyPageLayout from '@/components/ui/PolicyPageLayout';

export const revalidate = 300;

export const metadata: Metadata = {
  title: 'Refund & Return Policy',
  description: '7-day replacement and refund guidelines for mobile accessories purchased at AL-HAMD SHOP.',
};

export default function RefundPolicyPage() {
  return <PolicyPageLayout pageId="refund-policy" fallbackTitle="Refund & Return Policy" />;
}
