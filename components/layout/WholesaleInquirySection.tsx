'use client';

import React, { useState, useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { Noto_Nastaliq_Urdu } from 'next/font/google';
import { Check, Loader2, CheckCircle2, AlertCircle, ExternalLink } from 'lucide-react';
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

const WHOLESALE_POINTS = [
  'Special wholesale prices',
  'Bulk stock available',
  'Delivery all over Pakistan',
];

function WhatsAppIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true" focusable="false">
      <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.82 11.82 0 00-3.48-8.413z" />
    </svg>
  );
}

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
      data-wholesale-section=""
      className="bg-neutral-50 border-t border-neutral-200 py-12 sm:py-16"
    >
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="rounded-3xl overflow-hidden border border-neutral-200 shadow-sm grid grid-cols-1 lg:grid-cols-12 bg-white">
          {/* Left Panel: Black background, white text */}
          <div className="lg:col-span-5 bg-neutral-950 text-white p-7 sm:p-9 lg:p-10 flex flex-col justify-between gap-6">
            <div className="space-y-4">
              <span className="inline-block text-[11px] font-bold uppercase tracking-widest text-neutral-400">
                Wholesale
              </span>

              <h2
                id="wholesale-inquiry-heading"
                className="text-xl sm:text-2xl font-extrabold tracking-tight text-white leading-snug"
              >
                Are you a shopkeeper? Contact us for wholesale rates and get your own wholesale login.
              </h2>

              <p
                lang="ur"
                dir="rtl"
                className={`${notoNastaliqUrdu.className} text-base sm:text-lg text-neutral-300 leading-[2.2] pt-1`}
              >
                اگر آپ دکاندار ہیں تو ہول سیل ریٹ کے لیے ہم سے رابطہ کریں اور اپنا ہول سیل لاگ ان حاصل کریں۔
              </p>
            </div>

            <ul className="space-y-3 pt-4 border-t border-neutral-800 text-xs sm:text-sm text-neutral-200">
              {WHOLESALE_POINTS.map((point) => (
                <li key={point} className="flex items-center gap-3">
                  <span className="w-5 h-5 rounded-full bg-white/10 border border-white/15 flex items-center justify-center shrink-0 text-white">
                    <Check className="w-3 h-3" />
                  </span>
                  <span className="font-medium">{point}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* Right Panel: White background, 2x2 form grid */}
          <div className="lg:col-span-7 bg-white p-7 sm:p-9 lg:p-10 flex flex-col justify-center">
            {submittedState ? (
              <div className="p-6 rounded-2xl bg-emerald-50 border border-emerald-200 text-center space-y-4">
                <div className="w-10 h-10 rounded-full bg-emerald-600 text-white flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-base font-bold text-emerald-950">
                    Wholesale Request Saved ({submittedState.referenceNumber})
                  </h3>
                  <p className="text-xs text-emerald-800 leading-relaxed">
                    We have saved your details. If WhatsApp did not open automatically, click below to send your message directly.
                  </p>
                </div>
                <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-1">
                  <a
                    href={submittedState.whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-neutral-950 hover:bg-neutral-800 text-white text-xs font-bold transition-colors w-full sm:w-auto"
                  >
                    <WhatsAppIcon className="w-4 h-4 text-[#25D366]" />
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
              <form onSubmit={handleSubmit} className="space-y-5" noValidate>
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

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                  <div>
                    <label
                      htmlFor="wholesale-name"
                      className="block font-semibold text-neutral-700 mb-1.5"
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
                      placeholder="Your full name"
                      disabled={isSubmitting}
                      className="w-full px-4 py-2.5 rounded-xl border border-neutral-200 bg-white text-neutral-950 focus:outline-none focus:border-neutral-950 transition-colors disabled:bg-neutral-100"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="wholesale-shop-name"
                      className="block font-semibold text-neutral-700 mb-1.5"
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
                      className="w-full px-4 py-2.5 rounded-xl border border-neutral-200 bg-white text-neutral-950 focus:outline-none focus:border-neutral-950 transition-colors disabled:bg-neutral-100"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="wholesale-city"
                      className="block font-semibold text-neutral-700 mb-1.5"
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
                      className="w-full px-4 py-2.5 rounded-xl border border-neutral-200 bg-white text-neutral-950 focus:outline-none focus:border-neutral-950 transition-colors disabled:bg-neutral-100"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="wholesale-whatsapp"
                      className="block font-semibold text-neutral-700 mb-1.5"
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
                      className="w-full px-4 py-2.5 rounded-xl border border-neutral-200 bg-white text-neutral-950 focus:outline-none focus:border-neutral-950 transition-colors disabled:bg-neutral-100"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full py-3.5 px-6 rounded-full bg-neutral-950 hover:bg-neutral-800 disabled:bg-neutral-400 text-white text-xs font-bold uppercase tracking-wider transition-colors flex items-center justify-center gap-2.5 cursor-pointer shadow-xs disabled:cursor-not-allowed"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin text-white" />
                      <span>Sending...</span>
                    </>
                  ) : (
                    <>
                      <WhatsAppIcon className="w-4 h-4 text-[#25D366]" />
                      <span>Send on WhatsApp</span>
                    </>
                  )}
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
