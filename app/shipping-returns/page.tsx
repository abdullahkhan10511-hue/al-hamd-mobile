import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { getPolicyStoreFacts } from '@/lib/db/policyData';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Shipping & Return Policy',
  description:
    'Shipping charges, payment options, and return support for mobile accessories ordered from AL-HAMD SHOP in Pakistan.',
};

export default async function ShippingReturnsPage() {
  const facts = await getPolicyStoreFacts();
  const hasCod = facts.enabledPaymentMethods.some((m) => m.type === 'cod');
  const onlineMethods = facts.enabledPaymentMethods.filter((m) => m.type !== 'cod');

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
            Store Policy
          </p>
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-neutral-950">
            Shipping &amp; Return Policy
          </h1>
          <p className="text-sm text-neutral-600">
            Clear information about how {facts.storeName} delivers orders across Pakistan and how we handle returns or exchanges.
          </p>
        </header>

        <div className="space-y-8 text-sm text-neutral-700 leading-relaxed">
          <section className="space-y-3">
            <h2 className="text-lg font-bold text-neutral-950">1. Delivery Coverage</h2>
            <p>
              {facts.storeName} ships mobile accessories from our shop in Mandi Bahauddin to cities and towns across Pakistan.
            </p>
            <p>
              Delivery time depends on your city and the courier service schedule. Please make sure your phone number and complete delivery address are accurate at checkout so the courier can reach you without delay.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-bold text-neutral-950">2. Shipping Charges</h2>
            <ul className="list-disc pl-5 space-y-2">
              {facts.standardShippingFee > 0 && (
                <li>
                  <strong>Standard shipping fee:</strong> {facts.currencySymbol}{' '}
                  {facts.standardShippingFee.toLocaleString('en-PK')} per order.
                </li>
              )}
              {facts.freeShippingThreshold > 0 && (
                <li>
                  <strong>Free standard shipping:</strong> Orders above {facts.currencySymbol}{' '}
                  {facts.freeShippingThreshold.toLocaleString('en-PK')} qualify for free standard delivery.
                </li>
              )}
              <li>
                The exact shipping fee for your order is always shown clearly at checkout before you confirm your order.
              </li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-bold text-neutral-950">3. Payment Options</h2>
            <ul className="list-disc pl-5 space-y-2">
              {hasCod && (
                <li>
                  <strong>Cash on Delivery (COD):</strong> Available for retail orders. You pay cash to the courier when your parcel arrives.
                </li>
              )}
              {onlineMethods.length > 0 && (
                <li>
                  <strong>Online Payment ({onlineMethods.map((m) => m.name).join(', ')}):</strong>{' '}
                  Available for eligible accounts at checkout. Orders paid online are confirmed once our team verifies the payment reference.
                </li>
              )}
              <li>
                Only send payments to the official account details shown on our website at checkout.
              </li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-bold text-neutral-950">4. Order Confirmation &amp; Dispatch</h2>
            <p>
              After you place an order, our team reviews the details and prepares your items for courier dispatch. If we need to confirm your address, item availability, or payment details, we will contact you on the phone number you provided.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-bold text-neutral-950">5. Returns, Exchanges &amp; Damaged Items</h2>
            <p>
              We offer a <strong>7-day return/replacement for damaged, defective or wrong items</strong>. If your order arrives damaged, defective, or different from what you ordered, please contact us within 7 days of delivery with your order number and a short description of the issue.
            </p>
            <p>
              Please keep the item and its original packaging until our team reviews your request and confirms the next steps for a return, replacement, or refund.
            </p>
          </section>

          <section className="space-y-3 p-5 rounded-2xl bg-neutral-50 border border-neutral-200">
            <h2 className="text-base font-bold text-neutral-950">Need Help With an Order?</h2>
            <p className="text-xs sm:text-sm text-neutral-600">
              Reach out to our team via our{' '}
              <Link href="/contact" className="font-semibold text-neutral-950 underline underline-offset-2">
                Contact Us
              </Link>{' '}
              page, or directly using the details below:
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
                <strong>Shop Address:</strong> {facts.address}
              </li>
              {facts.businessHours && (
                <li>
                  <strong>Hours:</strong> {facts.businessHours}
                </li>
              )}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}

