'use client';

import React, { useState } from 'react';
import { PackageSearch, Loader2, CheckCircle2, AlertCircle } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';

interface TrackingResult {
  orderNumber: string;
  status: string;
  paymentStatus: string;
  updatedAt: string | null;
}

export default function TrackOrderPage() {
  const [orderNumber, setOrderNumber] = useState('');
  const [phone, setPhone] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<TrackingResult | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setResult(null);
    setIsLoading(true);

    try {
      const res = await fetch('/api/orders/track', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderNumber: orderNumber.trim(), phone: phone.trim() }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setError(data.error || 'Could not find a matching order.');
      } else {
        setResult(data.tracking);
      }
    } catch {
      setError('Network error while checking order status. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="bg-white min-h-screen py-8 sm:py-12">
      <div className="max-w-2xl mx-auto px-4 sm:px-6 lg:px-8">
        <PageHeader
          breadcrumb={[
            { label: 'Home', href: '/' },
            { label: 'Track Order' },
          ]}
          title="Track Your Order"
          subtitle="Enter your order number and phone number to check your current order status."
        />

        <form
          onSubmit={handleSubmit}
          className="p-6 sm:p-8 rounded-3xl bg-neutral-50 border border-neutral-200 space-y-4"
        >
          <div>
            <label htmlFor="track-order-number" className="block text-xs font-bold text-neutral-700 mb-1.5">
              Order Number
            </label>
            <input
              id="track-order-number"
              type="text"
              required
              value={orderNumber}
              onChange={(e) => setOrderNumber(e.target.value)}
              placeholder="e.g. ORD-2026-000123"
              className="w-full px-4 py-3 rounded-xl bg-white border border-neutral-200 text-sm text-neutral-950 focus:outline-none focus:ring-2 focus:ring-neutral-950"
            />
          </div>

          <div>
            <label htmlFor="track-order-phone" className="block text-xs font-bold text-neutral-700 mb-1.5">
              Phone Number
            </label>
            <input
              id="track-order-phone"
              type="tel"
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="e.g. 03001234567"
              className="w-full px-4 py-3 rounded-xl bg-white border border-neutral-200 text-sm text-neutral-950 focus:outline-none focus:ring-2 focus:ring-neutral-950"
            />
          </div>

          <button
            type="submit"
            disabled={isLoading}
            className="w-full min-h-[44px] py-3 px-6 rounded-full bg-neutral-950 text-white text-xs font-bold uppercase tracking-wider hover:bg-neutral-800 transition-colors cursor-pointer disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {isLoading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Checking...</span>
              </>
            ) : (
              <>
                <PackageSearch className="w-4 h-4" />
                <span>Check Status</span>
              </>
            )}
          </button>
        </form>

        {error && (
          <div className="mt-6 p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {result && (
          <div className="mt-6 p-6 rounded-2xl bg-emerald-50/70 border border-emerald-200 space-y-2">
            <div className="flex items-center gap-2 text-emerald-800 font-bold text-sm">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              <span>Order {result.orderNumber}</span>
            </div>
            <p className="text-xs text-neutral-700">
              Current Status: <strong className="text-neutral-950">{result.status}</strong>
            </p>
            <p className="text-xs text-neutral-700">
              Payment Status: <strong className="text-neutral-950">{result.paymentStatus}</strong>
            </p>
            {result.updatedAt && (
              <p className="text-[11px] text-neutral-500">
                Last updated: {new Date(result.updatedAt).toLocaleString()}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

