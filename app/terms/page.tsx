import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { getPolicyStoreFacts } from '@/lib/db/policyData';

export const revalidate = 300;

export const metadata: Metadata = {
  title: 'Terms & Conditions',
  description: 'Terms and conditions for shopping and placing orders at AL-HAMD SHOP.',
};

export default async function TermsPage() {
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
            Terms &amp; Conditions
          </h1>
          <p className="text-sm text-neutral-600">
            By using the {facts.storeName} website or placing an order, you agree to the following simple terms.
          </p>
        </header>

        <div className="space-y-8 text-sm text-neutral-700 leading-relaxed">
          <section className="space-y-3">
            <h2 className="text-lg font-bold text-neutral-950">1. About Our Store</h2>
            <p>
              {facts.storeName} sells mobile accessories and everyday smartphone essentials from our shop in Mandi Bahauddin, Pakistan, with delivery across Pakistan.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-bold text-neutral-950">2. Products &amp; Pricing</h2>
            <ul className="list-disc pl-5 space-y-1.5">
              <li>All prices are listed in Pakistani Rupees (PKR / {facts.currencySymbol}).</li>
              <li>We try to keep product descriptions, photos, and prices accurate, but we may correct errors or update prices at any time without prior notice.</li>
              <li>Approved wholesale and super wholesale accounts may see separate pricing tiers and payment options when logged in.</li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-bold text-neutral-950">3. Placing an Order</h2>
            <ul className="list-disc pl-5 space-y-1.5">
              <li>When you submit an order, please provide accurate contact details, delivery address, and phone number.</li>
              <li>All orders are subject to confirmation by our team. If an item needs to be arranged or if we need to verify your order details, we will contact you on the phone number provided.</li>
              <li>We reserve the right to cancel an order if contact details are invalid, payment cannot be verified, or misuse is detected.</li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-bold text-neutral-950">4. Payments</h2>
            <p>
              Available payment options (such as Cash on Delivery for retail orders and enabled online transfer methods) are shown at checkout. Orders paid online are processed after our team verifies the payment reference.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-bold text-neutral-950">5. Shipping &amp; Returns</h2>
            <p>
              Delivery charges, free-shipping thresholds, and return support are explained on our{' '}
              <Link href="/shipping-returns" className="font-semibold text-neutral-950 underline underline-offset-2">
                Shipping &amp; Return Policy
              </Link>{' '}
              page.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-bold text-neutral-950">6. Customer &amp; Wholesale Accounts</h2>
            <p>
              If you create an account or receive a wholesale login from {facts.storeName}, you are responsible for keeping your password secure and for activity under your account.
            </p>
          </section>

          <section className="space-y-3 p-5 rounded-2xl bg-neutral-50 border border-neutral-200">
            <h2 className="text-base font-bold text-neutral-950">7. Contact Us</h2>
            <p className="text-xs sm:text-sm text-neutral-600">
              If you have any questions about these Terms &amp; Conditions, please visit our{' '}
              <Link href="/contact" className="font-semibold text-neutral-950 underline underline-offset-2">
                Contact Us
              </Link>{' '}
              page or reach us at:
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
