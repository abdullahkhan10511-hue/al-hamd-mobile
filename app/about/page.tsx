'use client';

import React, { useState, useEffect } from 'react';
import { ShieldCheck, Sparkles, Recycle } from 'lucide-react';
import { getPageById } from '@/lib/db/pages';
import { PageContent } from '@/types/admin';
import { PageHeader } from '@/components/layout/PageHeader';

export default function AboutPage() {
  const [aboutPage, setAboutPage] = useState<PageContent | null>(null);

  const loadData = async () => {
    const found = await getPageById('about');
    setAboutPage(found);
  };

  useEffect(() => {
    loadData();

    const handleUpdate = () => loadData();
    window.addEventListener('alhamd:data-updated', handleUpdate);
    return () => window.removeEventListener('alhamd:data-updated', handleUpdate);
  }, []);

  return (
    <div className="bg-white min-h-screen py-8 sm:py-12">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <PageHeader
          breadcrumb={[
            { label: 'Home', href: '/' },
            { label: 'About' },
          ]}
          title={aboutPage?.title || 'About AL-HAMD'}
          subtitle="Genuine mobile accessories, chargers, cases, and audio gear."
        />

        {/* Core Pillars */}
        <section className="py-12 sm:py-16 bg-neutral-50 border border-neutral-200/80 rounded-3xl px-6 sm:px-10">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-8 sm:gap-12">
            <div className="space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-white border border-neutral-200 flex items-center justify-center text-amber-600 shadow-2xs">
                <Sparkles className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-bold text-neutral-950">Uncompromising Quality</h3>
              <p className="text-xs sm:text-sm text-neutral-600 leading-relaxed">
                Every charger, cable, and phone case is inspected for daily durability and reliable performance.
              </p>
            </div>

            <div className="space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-white border border-neutral-200 flex items-center justify-center text-emerald-600 shadow-2xs">
                <Recycle className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-bold text-neutral-950">Certified Safe Charging</h3>
              <p className="text-xs sm:text-sm text-neutral-600 leading-relaxed">
                MultiProtect IC chips, GaN III thermal efficiency, and Qi2 wireless certification to protect your device battery.
              </p>
            </div>

            <div className="space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-white border border-neutral-200 flex items-center justify-center text-blue-600 shadow-2xs">
                <ShieldCheck className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-bold text-neutral-950">100% Genuine Brands</h3>
              <p className="text-xs sm:text-sm text-neutral-600 leading-relaxed">
                Authorized partnerships with leading global mobile accessory brands (Apple, Samsung, Anker, Baseus, UGREEN).
              </p>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
