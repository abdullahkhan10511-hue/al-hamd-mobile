import type { Metadata } from 'next';
import PolicyPageLayout from '@/components/ui/PolicyPageLayout';

export const revalidate = 300;

export const metadata: Metadata = {
  title: 'Shipping Policy',
  description: 'Nationwide delivery timelines, shipping rates, and Cash on Delivery details across Pakistan.',
};

export default function ShippingPolicyPage() {
  return <PolicyPageLayout pageId="shipping-policy" fallbackTitle="Shipping Policy" />;
}
