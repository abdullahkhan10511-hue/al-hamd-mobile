import type { Metadata } from 'next';
import Link from 'next/link';
import { PageHeader } from '@/components/layout/PageHeader';

export const metadata: Metadata = {
  title: 'Frequently Asked Questions',
  description: 'Answers about delivery timelines, Cash on Delivery, 7-day replacement warranty, and device compatibility at AL-HAMD SHOP.',
};

const FAQ_ITEMS = [
  {
    q: 'What is your standard delivery timeframe across Pakistan?',
    a: 'Verified orders are dispatched within 24 hours. Lahore, Karachi, and Islamabad typically receive parcels in 2 to 3 business days, while other cities take 3 to 5 business days via courier with Cash on Delivery (COD).',
  },
  {
    q: 'How does the 7-day replacement warranty work?',
    a: 'If your item arrives damaged or defective, contact our support team within 7 days of delivery with your order number. We will arrange a replacement or refund according to our Refund & Return Policy.',
  },
  {
    q: 'Are your mobile accessories genuine?',
    a: 'Yes. We supply genuine accessories from brands including Apple, Samsung, Anker, Baseus, UGREEN, Audionic, Xiaomi, and Realme.',
  },
  {
    q: 'How can I track my order?',
    a: 'Use our Track Order page with your order number (e.g. ORD-2026-000123) and the phone number used at checkout to see your current order status.',
  },
  {
    q: 'What payment methods do you accept?',
    a: 'We support Cash on Delivery (COD) nationwide as well as bank transfer and mobile wallet options shown during checkout.',
  },
];

export default function FaqPage() {
  return (
    <div className="bg-white min-h-screen py-8 sm:py-12">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
        <PageHeader
          breadcrumb={[
            { label: 'Home', href: '/' },
            { label: 'FAQ' },
          ]}
          title="Frequently Asked Questions"
          subtitle="Common questions about orders, delivery, and warranty."
        />

        <div className="space-y-4">
          {FAQ_ITEMS.map((item) => (
            <details
              key={item.q}
              className="group rounded-2xl border border-neutral-200 bg-neutral-50/70 p-5 open:bg-white open:shadow-xs transition-all"
            >
              <summary className="cursor-pointer list-none font-bold text-sm sm:text-base text-neutral-950 flex items-center justify-between gap-4">
                <span>{item.q}</span>
                <span className="text-neutral-400 group-open:rotate-45 transition-transform text-lg leading-none">+</span>
              </summary>
              <p className="mt-3 text-xs sm:text-sm text-neutral-600 leading-relaxed">
                {item.a}
              </p>
            </details>
          ))}
        </div>

        <div className="mt-10 p-6 rounded-2xl bg-neutral-50 border border-neutral-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-bold text-neutral-950">Still have questions?</h2>
            <p className="text-xs text-neutral-500 mt-1">Our support team is ready to help you.</p>
          </div>
          <Link
            href="/contact"
            className="inline-flex items-center justify-center px-5 py-2.5 rounded-full bg-neutral-950 text-white text-xs font-semibold hover:bg-neutral-800 transition-colors min-h-[40px]"
          >
            Contact Support
          </Link>
        </div>
      </div>
    </div>
  );
}

