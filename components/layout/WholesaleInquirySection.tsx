'use client';

import React, { useState, useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { Noto_Nastaliq_Urdu } from 'next/font/google';
import { Store, Send, Loader2, CheckCircle2, AlertCircle, ExternalLink } from 'lucide-react';
import { useCustomerAuth } from '@/context/CustomerAuthContext';
import { getStoreSettings, syncStoreSettingsFromApi } from '@/lib/db/settings';
import type { StoreSettings } from '@/types/admin';
import {
  WHOLESALE_FIELD_LIMITS,
  validateWholesaleInquiry,
  resolveShopWhatsAppNumber,
  buildWholesaleWhatsAppUrl,
} from '@/lib/validation/wholesaleInquiry';

const notoNastaliqUrdu = Noto_Nastaliq_Urdu({
  subsets: ['arabic'],
  weight: ['400', '700'],
  display: 'swap',
});

export function WholesaleInquirySection({
  initialSettings,
}: {
  initialSettings?: StoreSettings;
}) {
  const pathname = usePathname();
  const { isWholesale, isSuperWholesale } = useCustomerAuth();
  const [settings, setSettings] = useState<StoreSettings | null>(initialSettings || null);

  const [name, setName] = useState('');
  const [shopName, setShopName] = useState('');
  const [city, setCity] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [honeypotWebsite, setHoneypotWebsite] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [submittedState, setSubmittedState] = useState<{
    referenceNumber: string;
    whatsappUrl: string;
  } | null>(null);

  useEffect(() => {
    if (!initialSettings) {
      setSettings(getStoreSettings());
      syncStoreSettingsFromApi()
        .then((fresh) => {
          if (fresh) setSettings(fresh);
        })
        .catch(() => {});
    }

    const handleUpdate = (e: Event) => {
      const key = (e as CustomEvent)?.detail?.key;
      if (key && key !== 'store_settings') return;
      setSettings(getStoreSettings());
    };
    window.addEventListener('alhamd:data-updated', handleUpdate);
    return () => window.removeEventListener('alhamd:data-updated', handleUpdate);
  }, [initialSettings]);

  // Hide in admin, checkout, and for logged-in wholesale / super wholesale customers
  if (
    pathname?.startsWith('/admin') ||
    pathname?.startsWith('/checkout') ||
    isWholesale ||
    isSuperWholesale
  ) {
    return null;
  }

  const currentSettings = settings || initialSettings || null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const check = validateWholesaleInquiry({ name, shopName, city, whatsapp });
    if (!check.ok || !check.data) {
      setErrorMessage(check.error || 'Please check all fields.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch('/api/wholesale-inquiry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: check.data.name,
          shopName: check.data.shopName,
          city: check.data.city,
          whatsapp: check.data.whatsapp,
          website: honeypotWebsite || undefined,
        }),
      });

      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setErrorMessage(
          data?.error || 'Could not save your request right now. Please try again.'
        );
        setIsSubmitting(false);
        return;
      }

      const shopNumber = resolveShopWhatsAppNumber(currentSettings);
      const whatsappUrl = buildWholesaleWhatsAppUrl(shopNumber, {
        name: check.data.name,
        shopName: check.data.shopName,
        city: check.data.city,
        whatsapp: check.data.whatsapp,
      });

      setSubmittedState({
        referenceNumber: data.referenceNumber || 'INQ-WHOLESALE',
        whatsappUrl,
      });
      setName('');
      setShopName('');
      setCity('');
      setWhatsapp('');
      setIsSubmitting(false);

      // Open WhatsApp with the pre-filled message
      window.open(whatsappUrl, '_blank', 'noopener,noreferrer');
    } catch {
      setErrorMessage('Network error. Please check your internet connection and try again.');
      setIsSubmitting(false);
    }
  };

  return (
    <section
      aria-labelledby="wholesale-inquiry-heading"
      className="bg-neutral-50 border-t border-neutral-200 py-12 sm:py-14"
    >
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="bg-white rounded-3xl border border-neutral-200/90 shadow-xs p-6 sm:p-8 lg:p-10">
          <div className="max-w-3xl mx-auto text-center space-y-3 mb-8">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-neutral-100 text-neutral-700 text-[11px] font-bold uppercase tracking-wider">
              <Store className="w-3.5 h-3.5" />
              <span>Wholesale Partners</span>
            </div>

            <h2
              id="wholesale-inquiry-heading"
              className="text-xl sm:text-2xl font-extrabold text-neutral-950 tracking-tight leading-snug"
            >
              Are you a shopkeeper? Contact us for wholesale rates and get your own wholesale login.
            </h2>

            <p
              lang="ur"
              dir="rtl"
              className={`${notoNastaliqUrdu.className} text-base sm:text-lg text-neutral-700 leading-[2.2] pt-1`}
            >
              اگر آپ دکاندار ہیں تو ہول سیل ریٹ کے لیے ہم سے رابطہ کریں اور اپنا ہول سیل لاگ ان حاصل کریں۔
            </p>
          </div>

          {submittedState ? (
            <div className="max-w-xl mx-auto p-6 rounded-2xl bg-emerald-50 border border-emerald-200 text-center space-y-4">
              <div className="w-10 h-10 rounded-full bg-emerald-600 text-white flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-base font-bold text-emerald-950">
                  Wholesale Request Saved ({submittedState.referenceNumber})
                </h3>
                <p className="text-xs text-emerald-800 leading-relaxed">
                  We have saved your details. If WhatsApp did not open automatically, click the button below to send your message directly to our team.
                </p>
              </div>
              <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-1">
                <a
                  href={submittedState.whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors w-full sm:w-auto"
                >
                  <span>Open WhatsApp</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
                <button
                  type="button"
                  onClick={() => setSubmittedState(null)}
                  className="inline-flex items-center justify-center px-5 py-2.5 rounded-full bg-white border border-neutral-200 hover:bg-neutral-50 text-neutral-800 text-xs font-semibold transition-colors cursor-pointer w-full sm:w-auto"
                >
                  Submit Another Request
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4" noValidate>
              {/* Honeypot field */}
              <input
                type="text"
                name="website"
                value={honeypotWebsite}
                onChange={(e) => setHoneypotWebsite(e.target.value)}
                tabIndex={-1}
                autoComplete="off"
                aria-hidden="true"
                className="hidden"
              />

              {errorMessage && (
                <div
                  role="alert"
                  className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-700 flex items-center gap-2.5 text-xs font-medium"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
                  <span>{errorMessage}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 text-xs">
                <div>
                  <label
                    htmlFor="wholesale-name"
                    className="block font-semibold text-neutral-700 mb-1"
                  >
                    Name <span className="text-red-500">*</span>
                  </label>
                  <input
                    id="wholesale-name"
                    name="name"
                    type="text"
                    required
                    minLength={WHOLESALE_FIELD_LIMITS.name.min}
                    maxLength={WHOLESALE_FIELD_LIMITS.name.max}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Your name"
                    disabled={isSubmitting}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-neutral-200 bg-neutral-50/50 focus:bg-white focus:outline-none focus:border-neutral-950 transition-colors disabled:bg-neutral-100"
                  />
                </div>

                <div>
                  <label
                    htmlFor="wholesale-shop-name"
                    className="block font-semibold text-neutral-700 mb-1"
                  >
                    Shop Name <span className="text-red-500">*</span>
                  </label>
                  <input
                    id="wholesale-shop-name"
                    name="shopName"
                    type="text"
                    required
                    minLength={WHOLESALE_FIELD_LIMITS.shopName.min}
                    maxLength={WHOLESALE_FIELD_LIMITS.shopName.max}
                    value={shopName}
                    onChange={(e) => setShopName(e.target.value)}
                    placeholder="Your mobile shop name"
                    disabled={isSubmitting}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-neutral-200 bg-neutral-50/50 focus:bg-white focus:outline-none focus:border-neutral-950 transition-colors disabled:bg-neutral-100"
                  />
                </div>

                <div>
                  <label
                    htmlFor="wholesale-city"
                    className="block font-semibold text-neutral-700 mb-1"
                  >
                    City <span className="text-red-500">*</span>
                  </label>
                  <input
                    id="wholesale-city"
                    name="city"
                    type="text"
                    required
                    minLength={WHOLESALE_FIELD_LIMITS.city.min}
                    maxLength={WHOLESALE_FIELD_LIMITS.city.max}
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="e.g. Mandi Bahauddin"
                    disabled={isSubmitting}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-neutral-200 bg-neutral-50/50 focus:bg-white focus:outline-none focus:border-neutral-950 transition-colors disabled:bg-neutral-100"
                  />
                </div>

                <div>
                  <label
                    htmlFor="wholesale-whatsapp"
                    className="block font-semibold text-neutral-700 mb-1"
                  >
                    WhatsApp Number <span className="text-red-500">*</span>
                  </label>
                  <input
                    id="wholesale-whatsapp"
                    name="whatsapp"
                    type="tel"
                    required
                    minLength={WHOLESALE_FIELD_LIMITS.whatsapp.min}
                    maxLength={WHOLESALE_FIELD_LIMITS.whatsapp.max}
                    value={whatsapp}
                    onChange={(e) => setWhatsapp(e.target.value)}
                    placeholder="0300 1234567"
                    disabled={isSubmitting}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-neutral-200 bg-neutral-50/50 focus:bg-white focus:outline-none focus:border-neutral-950 transition-colors disabled:bg-neutral-100"
                  />
                </div>
              </div>

              <div className="flex justify-center pt-2">
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="inline-flex items-center justify-center gap-2 px-7 py-3 rounded-full bg-neutral-950 hover:bg-neutral-800 disabled:bg-neutral-400 text-white text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer shadow-xs disabled:cursor-not-allowed"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Submitting...</span>
                    </>
                  ) : (
                    <>
                      <Send className="w-3.5 h-3.5" />
                      <span>Contact on WhatsApp</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}

