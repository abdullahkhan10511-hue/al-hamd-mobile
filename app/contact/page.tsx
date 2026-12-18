'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import {
  Mail,
  Phone,
  MapPin,
  Clock,
  Send,
  CheckCircle2,
  ChevronDown,
  ExternalLink,
  Loader2,
  AlertCircle,
  Hash,
} from 'lucide-react';
import { getStoreSettings, getActiveSocialAccounts, syncStoreSettingsFromApi } from '@/lib/db/settings';
import { getActiveShopLocation, syncShopLocationsFromApi } from '@/lib/db/locations';
import { StoreSettings, ShopLocation, InquiryType } from '@/types/admin';
import { ShopLocationCard } from '@/components/ui/ShopLocationCard';

const INQUIRY_TYPES: InquiryType[] = [
  'General Question',
  'Product Inquiry',
  'Order Issue',
  'Delivery Issue',
  'Return / Replacement',
  'Warranty',
  'Complaint',
  'Payment Issue',
  'Other',
];

const OFFICIAL_PHONE = '+92 343 2200995';
const OFFICIAL_EMAIL = 'support@alhamd-mobile.com';
const OFFICIAL_ADDRESS = 'Mobile Street, Opposite Habib Bank, Katchery Road, Mandi Bahauddin, Pakistan';
const OFFICIAL_HOURS = 'Mon – Sat: 10:00 AM – 10:00 PM PKT';

export default function ContactPage() {
  const [settings, setSettings] = useState<StoreSettings | null>(null);
  const [activeLocation, setActiveLocation] = useState<ShopLocation | null>(null);

  // Form Fields
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [inquiryType, setInquiryType] = useState<InquiryType>('General Question');
  const [orderNumber, setOrderNumber] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');

  // Submission States
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [submittedReference, setSubmittedReference] = useState<string | null>(null);

  const [honeypotWebsite, setHoneypotWebsite] = useState('');
  const formStartedAtRef = useRef<number>(Date.now());
  const activeSocialAccounts = getActiveSocialAccounts(settings);

  const loadData = () => {
    setSettings(getStoreSettings());
    setActiveLocation(getActiveShopLocation());
  };

  useEffect(() => {
    loadData();
    syncStoreSettingsFromApi(true)
      .then((fresh) => {
        if (fresh) setSettings(fresh);
      })
      .catch(() => {});
    syncShopLocationsFromApi()
      .then((fresh) => {
        if (fresh) setActiveLocation(fresh.find((l) => l.isActive) || null);
      })
      .catch(() => {});

    const handleUpdate = (e: Event) => {
      const key = (e as CustomEvent)?.detail?.key;
      const CONTACT_KEYS = ['store_settings', 'shop_locations'];
      if (key && !CONTACT_KEYS.includes(key)) return;
      loadData();
    };
    window.addEventListener('alhamd:data-updated', handleUpdate);
    return () => window.removeEventListener('alhamd:data-updated', handleUpdate);
  }, []);

  const resetForm = () => {
    setName('');
    setEmail('');
    setPhone('');
    setInquiryType('General Question');
    setOrderNumber('');
    setSubject('');
    setMessage('');
    setSubmittedReference(null);
    setErrorMessage(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!name.trim()) {
      setErrorMessage('Please enter your full name.');
      return;
    }
    if (!phone.trim()) {
      setErrorMessage('Please enter your phone number.');
      return;
    }
    if (phone.trim().length < 7) {
      setErrorMessage('Please enter a valid phone number.');
      return;
    }
    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setErrorMessage('Please enter a valid email address.');
      return;
    }
    if (!subject.trim()) {
      setErrorMessage('Please enter a subject.');
      return;
    }
    if (!message.trim()) {
      setErrorMessage('Please enter your message.');
      return;
    }
    if (message.trim().length < 10) {
      setErrorMessage('Your message must be at least 10 characters long.');
      return;
    }

    setIsSubmitting(true);

    try {
      const res = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim() || undefined,
          phone: phone.trim(),
          inquiryType,
          orderNumber: orderNumber.trim() || undefined,
          subject: subject.trim(),
          message: message.trim(),
          website: honeypotWebsite || undefined,
          _formStartedAt: formStartedAtRef.current,
        }),
      });

      const data = await res.json();

      if (!res.ok || !data.success) {
        setErrorMessage(
          data.error ||
            'Unable to send your message right now. Please check your details or call us directly.'
        );
        setIsSubmitting(false);
        return;
      }

      setSubmittedReference(data.referenceNumber || 'INQ-ACKNOWLEDGED');
      setIsSubmitting(false);
    } catch {
      setErrorMessage('Network error. Please check your internet connection and try again.');
      setIsSubmitting(false);
    }
  };

  const storeName = settings?.storeName?.trim() || 'AL-HAMD SHOP';
  const displayPhone = settings?.phone?.trim() || OFFICIAL_PHONE;
  const displayEmail = settings?.email?.trim() || OFFICIAL_EMAIL;
  const displayAddress = settings?.address?.trim() || OFFICIAL_ADDRESS;
  const displayHours = settings?.businessHours?.trim() || OFFICIAL_HOURS;

  return (
    <div className="bg-white min-h-screen py-12 sm:py-16">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Header */}
        <div className="text-center max-w-2xl mx-auto mb-12 sm:mb-16">
          <span className="text-xs font-bold uppercase tracking-widest text-neutral-400">
            Customer Support
          </span>
          <h1 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold tracking-tight text-neutral-950 mt-1">
            Contact {storeName}
          </h1>
          <p className="text-xs sm:text-sm text-neutral-600 mt-3 leading-relaxed">
            Have a question about a mobile accessory, an existing order, delivery, or returns? Send us a message below or contact our shop in Mandi Bahauddin directly.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
          {/* Customer Inquiry Form (Left) */}
          <div className="lg:col-span-7 bg-neutral-50/70 p-6 sm:p-10 rounded-3xl border border-neutral-200/80 shadow-xs">
            <h2 className="text-xl font-bold text-neutral-950 mb-1.5">Send Us a Message</h2>
            <p className="text-xs text-neutral-500 mb-6">
              Fill out the form below and our team will get back to you during shop hours. For order updates or returns, include your order number if you have one.
            </p>

            {submittedReference ? (
              <div className="p-6 sm:p-8 rounded-2xl bg-emerald-50/90 border border-emerald-200 text-emerald-950 space-y-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                    <CheckCircle2 className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-emerald-900">
                      Message Received
                    </h3>
                    <p className="text-xs text-emerald-700">
                      Thank you for contacting {storeName}.
                    </p>
                  </div>
                </div>

                <div className="bg-white/90 p-4 rounded-xl border border-emerald-200/80 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-neutral-500 flex items-center gap-1.5">
                      <Hash className="w-3.5 h-3.5 text-emerald-600" />
                      Reference Number:
                    </span>
                    <span className="text-sm font-extrabold text-neutral-950 font-mono tracking-wider bg-neutral-100 px-2.5 py-0.5 rounded-lg border border-neutral-200">
                      #{submittedReference}
                    </span>
                  </div>
                  <p className="text-xs text-neutral-600 leading-relaxed pt-1">
                    Our team has received your message and will contact you on your phone number or email. Keep this reference number handy if you follow up.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={resetForm}
                  className="w-full py-3 px-6 rounded-full bg-neutral-950 hover:bg-neutral-800 text-white font-semibold text-xs tracking-wider uppercase transition-colors cursor-pointer shadow-xs"
                >
                  Send Another Message
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4 text-xs">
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
                  <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-700 flex items-center gap-2.5">
                    <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
                    <span className="text-xs font-medium">{errorMessage}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="font-semibold text-neutral-700 block mb-1">
                      Full Name <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={100}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Your name"
                      disabled={isSubmitting}
                      className="w-full px-4 py-2.5 rounded-xl border border-neutral-200 bg-white focus:outline-none focus:border-neutral-950 transition-colors disabled:bg-neutral-100"
                    />
                  </div>

                  <div>
                    <label className="font-semibold text-neutral-700 block mb-1">
                      Phone Number <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="tel"
                      required
                      maxLength={30}
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="0300 1234567"
                      disabled={isSubmitting}
                      className="w-full px-4 py-2.5 rounded-xl border border-neutral-200 bg-white focus:outline-none focus:border-neutral-950 transition-colors disabled:bg-neutral-100"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="font-semibold text-neutral-700 block mb-1">
                      Email Address <span className="text-neutral-400 font-normal">(Optional)</span>
                    </label>
                    <input
                      type="email"
                      maxLength={200}
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="your.email@example.com"
                      disabled={isSubmitting}
                      className="w-full px-4 py-2.5 rounded-xl border border-neutral-200 bg-white focus:outline-none focus:border-neutral-950 transition-colors disabled:bg-neutral-100"
                    />
                  </div>

                  <div>
                    <label className="font-semibold text-neutral-700 block mb-1">
                      Topic <span className="text-red-500">*</span>
                    </label>
                    <div className="relative">
                      <select
                        value={inquiryType}
                        onChange={(e) => setInquiryType(e.target.value as InquiryType)}
                        disabled={isSubmitting}
                        className="w-full px-4 py-2.5 rounded-xl border border-neutral-200 bg-white focus:outline-none focus:border-neutral-950 transition-colors appearance-none pr-10 cursor-pointer disabled:bg-neutral-100"
                      >
                        {INQUIRY_TYPES.map((type) => (
                          <option key={type} value={type}>
                            {type}
                          </option>
                        ))}
                      </select>
                      <ChevronDown className="w-4 h-4 text-neutral-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="font-semibold text-neutral-700 block mb-1">
                      Order Number <span className="text-neutral-400 font-normal">(Optional)</span>
                    </label>
                    <input
                      type="text"
                      maxLength={100}
                      value={orderNumber}
                      onChange={(e) => setOrderNumber(e.target.value)}
                      placeholder="e.g. ORD-2026-000123"
                      disabled={isSubmitting}
                      className="w-full px-4 py-2.5 rounded-xl border border-neutral-200 bg-white focus:outline-none focus:border-neutral-950 transition-colors disabled:bg-neutral-100"
                    />
                  </div>

                  <div>
                    <label className="font-semibold text-neutral-700 block mb-1">
                      Subject <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={200}
                      value={subject}
                      onChange={(e) => setSubject(e.target.value)}
                      placeholder="Short summary of your message"
                      disabled={isSubmitting}
                      className="w-full px-4 py-2.5 rounded-xl border border-neutral-200 bg-white focus:outline-none focus:border-neutral-950 transition-colors disabled:bg-neutral-100"
                    />
                  </div>
                </div>

                <div>
                  <label className="font-semibold text-neutral-700 block mb-1">
                    Message <span className="text-red-500">*</span>
                  </label>
                  <textarea
                    rows={4}
                    required
                    maxLength={2000}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="Write your question or order details here..."
                    disabled={isSubmitting}
                    className="w-full px-4 py-2.5 rounded-xl border border-neutral-200 bg-white focus:outline-none focus:border-neutral-950 transition-colors disabled:bg-neutral-100"
                  />
                  <div className="flex justify-between text-[11px] text-neutral-400 mt-1">
                    <span>Minimum 10 characters</span>
                    <span>{message.length} / 2000</span>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full py-3.5 px-6 rounded-full bg-neutral-950 hover:bg-neutral-800 disabled:bg-neutral-400 text-white font-semibold text-xs tracking-wider uppercase transition-colors flex items-center justify-center gap-2 cursor-pointer shadow-sm disabled:cursor-not-allowed"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin text-white" />
                      <span>Sending Message...</span>
                    </>
                  ) : (
                    <>
                      <Send className="w-3.5 h-3.5" />
                      <span>Send Message</span>
                    </>
                  )}
                </button>
              </form>
            )}
          </div>

          {/* Contact Details & Info (Right) */}
          <div className="lg:col-span-5 space-y-6">
            <ShopLocationCard />

            <div className="bg-white p-6 sm:p-8 rounded-3xl border border-neutral-200/80 shadow-xs space-y-5">
              <h3 className="text-base font-bold text-neutral-950 uppercase tracking-tight border-b border-neutral-100 pb-3">
                Shop Contact Details
              </h3>

              <div className="space-y-4 text-xs">
                <div className="flex items-start gap-3.5">
                  <div className="w-9 h-9 rounded-xl bg-neutral-100 flex items-center justify-center shrink-0 text-neutral-800">
                    <Phone className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="font-bold text-neutral-900">Phone</p>
                    <a
                      href={`tel:${displayPhone.replace(/\s+/g, '')}`}
                      className="text-neutral-600 hover:text-neutral-950"
                    >
                      {displayPhone}
                    </a>
                  </div>
                </div>

                <div className="flex items-start gap-3.5">
                  <div className="w-9 h-9 rounded-xl bg-neutral-100 flex items-center justify-center shrink-0 text-neutral-800">
                    <Mail className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="font-bold text-neutral-900">Email</p>
                    <a
                      href={`mailto:${displayEmail}`}
                      className="text-neutral-600 hover:text-neutral-950"
                    >
                      {displayEmail}
                    </a>
                  </div>
                </div>

                <div className="flex items-start gap-3.5">
                  <div className="w-9 h-9 rounded-xl bg-neutral-100 flex items-center justify-center shrink-0 text-neutral-800">
                    <MapPin className="w-4 h-4 text-amber-600" />
                  </div>
                  <div>
                    <p className="font-bold text-neutral-900">
                      {activeLocation?.shopName || storeName}
                    </p>
                    <p className="text-neutral-600 leading-relaxed mt-0.5">
                      {displayAddress}
                    </p>
                    {activeLocation?.googleMapsUrl && (
                      <a
                        href={activeLocation.googleMapsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-neutral-900 hover:text-amber-600 mt-1.5 underline underline-offset-2 transition-colors"
                      >
                        <span>View on Google Maps</span>
                        <ExternalLink className="w-3 h-3 opacity-70" />
                      </a>
                    )}
                  </div>
                </div>

                <div className="flex items-start gap-3.5">
                  <div className="w-9 h-9 rounded-xl bg-neutral-100 flex items-center justify-center shrink-0 text-neutral-800">
                    <Clock className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="font-bold text-neutral-900">Shop Hours</p>
                    <p className="text-neutral-600 leading-relaxed mt-0.5 whitespace-pre-line">
                      {displayHours}
                    </p>
                  </div>
                </div>

                {activeSocialAccounts.length > 0 && (
                  <div className="pt-3 border-t border-neutral-100">
                    <p className="font-bold text-neutral-900 mb-2">Direct Channels</p>
                    <div className="flex flex-wrap items-center gap-2">
                      {activeSocialAccounts.map((account) => {
                        const p = account.platform.toLowerCase();
                        const href =
                          p === 'whatsapp' && !account.url.startsWith('http')
                            ? `https://wa.me/${account.url.replace(/\D/g, '')}`
                            : account.url;

                        const badgeText =
                          p === 'instagram'
                            ? 'IG'
                            : p === 'facebook'
                              ? 'FB'
                              : p === 'tiktok'
                                ? 'TK'
                                : p === 'youtube'
                                  ? 'YT'
                                  : p === 'whatsapp'
                                    ? 'WA'
                                    : account.name.slice(0, 2).toUpperCase();

                        return (
                          <a
                            key={account.platform}
                            href={href}
                            target="_blank"
                            rel="noopener noreferrer"
                            id={`contact-social-${account.platform}`}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-neutral-100 hover:bg-neutral-950 hover:text-white text-neutral-800 font-medium text-xs transition-colors"
                          >
                            <span className="font-bold">{badgeText}</span>
                            <span>{account.name}</span>
                            <ExternalLink className="w-3 h-3 opacity-60" />
                          </a>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="pt-3 border-t border-neutral-100">
                  <p className="text-neutral-600 leading-relaxed">
                    Looking for delivery charges or return information? Read our{' '}
                    <Link
                      href="/shipping-returns"
                      className="font-semibold text-neutral-950 underline underline-offset-2"
                    >
                      Shipping &amp; Return Policy
                    </Link>
                    .
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
