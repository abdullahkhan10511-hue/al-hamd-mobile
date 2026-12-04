import type { Metadata } from 'next';
import PolicyPageLayout from '@/components/ui/PolicyPageLayout';

export const revalidate = 300;

export const metadata: Metadata = {
  title: 'Privacy Policy',
  description: 'Read how AL-HAMD SHOP collects, protects, and uses your customer and order information.',
};

export default function PrivacyPolicyPage() {
  return <PolicyPageLayout pageId="privacy-policy" fallbackTitle="Privacy Policy" />;
}
