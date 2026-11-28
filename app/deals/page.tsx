'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { PackageX } from 'lucide-react';
import { getDeals, syncDealsFromApi, isDealCurrentlyActive } from '@/lib/db/deals';
import { Deal } from '@/types/admin';
import { DealCard } from '@/components/deals/DealCard';
import { DealModal } from '@/components/deals/DealModal';
import { PageHeader } from '@/components/layout/PageHeader';

export default function DealsPage() {
  const [deals, setDeals] = useState<Deal[]>([]);
  const [selectedDealForModal, setSelectedDealForModal] = useState<Deal | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const loadData = () => {
    // Only show active deals currently within timing window
    const list = getDeals().filter((d) => d && d.status === 'active' && isDealCurrentlyActive(d));
    setDeals(list);
    setIsLoading(false);
  };

  useEffect(() => {
    loadData();

    // Fetch fresh active deals from public API route
    fetch('/api/deals', { cache: 'no-store' })
      .then((res) => res.json())
      .then((data) => {
        if (data.success && Array.isArray(data.deals)) {
          const active = data.deals.filter((d: Deal) => d && d.status === 'active' && isDealCurrentlyActive(d));
          setDeals(active);
        }
      })
      .catch(() => {})
      .finally(() => setIsLoading(false));

    syncDealsFromApi().then(() => loadData());

    const handleUpdate = (e: Event) => {
      const key = (e as CustomEvent)?.detail?.key;
      if (key && key !== 'store_deals') return;
      loadData();
    };

    window.addEventListener('alhamd:data-updated', handleUpdate);
    return () => window.removeEventListener('alhamd:data-updated', handleUpdate);
  }, []);

  return (
    <div className="min-h-screen bg-white py-8 sm:py-12">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <PageHeader
          breadcrumb={[
            { label: 'Home', href: '/' },
            { label: 'Deals' },
          ]}
          title="Deals"
          subtitle="Current bundle offers and promotions"
          count={deals.length > 0 ? `${deals.length} deals` : undefined}
        />

        {/* Deals Listing Grid */}
        {isLoading ? (
          <div className="py-20 text-center">
            <div className="inline-block w-8 h-8 border-2 border-neutral-200 border-t-neutral-950 rounded-full animate-spin mb-4" />
            <p className="text-xs text-neutral-500">Loading active deals...</p>
          </div>
        ) : deals.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {deals.map((deal, idx) => (
              <DealCard
                key={deal.id}
                deal={deal}
                index={idx}
                onViewDetails={(d) => setSelectedDealForModal(d)}
              />
            ))}
          </div>
        ) : (
          <div className="text-center py-20 px-4 bg-neutral-50 rounded-3xl border border-neutral-200/80 max-w-lg mx-auto">
            <div className="w-14 h-14 rounded-2xl bg-neutral-100 flex items-center justify-center mx-auto mb-4 text-neutral-500 border border-neutral-200">
              <PackageX className="w-7 h-7" />
            </div>
            <h2 className="text-lg font-bold text-neutral-950 mb-1">No Active Deals Right Now</h2>
            <p className="text-xs text-neutral-500 mb-6 max-w-sm mx-auto">
              Check back soon for new promotional deals.
            </p>
            <Link
              href="/shop"
              className="inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-neutral-950 text-white font-bold text-xs hover:bg-neutral-800 transition-colors"
            >
              <span>Browse Catalog</span>
            </Link>
          </div>
        )}
      </div>

      {/* Deal Details Modal */}
      <DealModal
        deal={selectedDealForModal}
        onClose={() => setSelectedDealForModal(null)}
      />
    </div>
  );
}
