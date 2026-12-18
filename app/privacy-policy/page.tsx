import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { getPolicyStoreFacts } from '@/lib/db/policyData';

export const revalidate = 300;

export const metadata: Metadata = {
  title: 'Privacy Policy',
  description: 'How AL-HAMD SHOP collects, uses, and protects your customer and order information.',
};

export default async function PrivacyPolicyPage() {
  const facts = await getPolicyStoreFacts();

  return (
    <div className="bg-white min-h-screen py-10 sm:py-16">
      <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8">
        <Link
          href="/"
          className="inline-flex items-center gap-2 text-xs font-semibold text-neutral-500 hover:text-neutral-900 transition-colors mb-8 group"
        >
          <ArrowLeft className="w-4 h-4 group-hover:-translate-x-0.5 transition-transform" />
          <span>Back to Store</span>
        </Link>

        <header className="space-y-2 mb-10 pb-6 border-b border-neutral-200">
          <p className="text-[11px] font-bold uppercase tracking-widest text-neutral-400">
            Legal
          </p>
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-neutral-950">
            Privacy Policy
          </h1>
          <p className="text-sm text-neutral-600">
            This Privacy Policy explains how {facts.storeName} collects, uses, and protects your personal information when you visit our website or place an order.
          </p>
        </header>

        <div className="space-y-8 text-sm text-neutral-700 leading-relaxed">
          <section className="space-y-3">
            <h2 className="text-lg font-bold text-neutral-950">1. Information We Collect</h2>
            <p>When you shop with us, create an account, or send an inquiry, we may collect:</p>
            <ul className="list-disc pl-5 space-y-1.5">
              <li>Your name, phone number, WhatsApp number, and email address (if provided).</li>
              <li>Your delivery address and city so we can ship your order.</li>
              <li>Your shop name and city if you submit a wholesale inquiry or use a wholesale account.</li>
              <li>Order details, selected payment method, and payment reference or proof when paying online.</li>
              <li>Messages you send through our Contact or Wholesale forms.</li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-bold text-neutral-950">2. How We Use Your Information</h2>
            <ul className="list-disc pl-5 space-y-1.5">
              <li>To process, confirm, and deliver your orders.</li>
              <li>To verify online payments and issue order invoices or receipts.</li>
              <li>To answer your customer support or wholesale account requests.</li>
              <li>To manage your customer or wholesale login and order history.</li>
              <li>To protect our website from spam, fraud, and unauthorized access.</li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-bold text-neutral-950">3. Sharing Your Information</h2>
            <p>
              We do not sell or rent your personal information. We only share the details needed to complete your order with courier and delivery partners (such as your name, address, and phone number), or when required by Pakistani law.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-bold text-neutral-950">4. Cookies &amp; Sessions</h2>
            <p>
              We use essential browser storage and cookies to keep items in your shopping cart, remember your wishlist, and keep you signed in to your account securely.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-bold text-neutral-950">5. Data Security</h2>
            <p>
              We take reasonable technical and administrative steps to protect your account and order information. Please keep your account password private and do not share OTPs, PINs, or passwords with anyone.
            </p>
          </section>

          <section className="space-y-3 p-5 rounded-2xl bg-neutral-50 border border-neutral-200">
            <h2 className="text-base font-bold text-neutral-950">6. Questions About Your Privacy</h2>
            <p className="text-xs sm:text-sm text-neutral-600">
              If you have questions about your information or want to update your details, please contact {facts.storeName}:
            </p>
            <ul className="text-xs sm:text-sm space-y-1 text-neutral-700">
              <li>
                <strong>Phone:</strong>{' '}
                <a href={`tel:${facts.phone.replace(/\s+/g, '')}`} className="hover:underline">
                  {facts.phone}
                </a>
              </li>
              <li>
                <strong>Email:</strong>{' '}
                <a href={`mailto:${facts.email}`} className="hover:underline">
                  {facts.email}
                </a>
              </li>
              <li>
                <strong>Address:</strong> {facts.address}
              </li>
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
