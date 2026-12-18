'use client';

import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ChevronRight, Sparkles } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { getAnnouncements, syncAnnouncementsFromApi } from '@/lib/db/announcements';
import { getStoreSettings } from '@/lib/db/settings';
import { AnnouncementItem, StoreSettings } from '@/types/admin';

export function AnnouncementBar({
  initialSettings,
  initialAnnouncements,
}: {
  initialSettings?: StoreSettings;
  initialAnnouncements?: AnnouncementItem[];
}) {
  const pathname = usePathname();
  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>(() => {
    if (Array.isArray(initialAnnouncements)) {
      return initialAnnouncements.filter((a) => a.active !== false);
    }
    return [];
  });
  const [settings, setSettings] = useState<StoreSettings | null>(initialSettings || null);
  const [currentIndex, setCurrentIndex] = useState(0);

  const loadData = () => {
    if (Array.isArray(initialAnnouncements)) {
      setAnnouncements(initialAnnouncements.filter((a) => a.active !== false));
    } else {
      const list = getAnnouncements().filter((a) => a.active !== false);
      setAnnouncements(list);
    }
    setSettings(getStoreSettings());
  };

  useEffect(() => {
    if (!initialAnnouncements) {
      loadData();
      syncAnnouncementsFromApi().then((fresh) => {
        if (Array.isArray(fresh)) {
          setAnnouncements(fresh.filter((a) => a.active !== false));
        }
      }).catch(() => {});
    }

    const handleUpdate = (e: Event) => {
      const key = (e as CustomEvent)?.detail?.key;
      if (key && key !== 'announcements' && key !== 'store_settings') return;
      loadData();
    };
    window.addEventListener('alhamd:data-updated', handleUpdate);
    return () => window.removeEventListener('alhamd:data-updated', handleUpdate);
  }, []);

  useEffect(() => {
    if (announcements.length <= 1) return;
    const timer = setInterval(() => {
      setCurrentIndex((prev) => (prev + 1) % announcements.length);
    }, 4500);
    return () => clearInterval(timer);
  }, [announcements.length]);

  if (pathname === '/' || announcements.length === 0) return null;

  const current = announcements[currentIndex] || announcements[0];
  const activeSettings = settings || initialSettings;

  return (
    <div className="bg-neutral-950 text-white text-xs py-2 px-4 select-none relative z-50 overflow-hidden border-b border-neutral-900">
      <div className="max-w-7xl mx-auto flex items-center justify-between">
        <div className="hidden sm:flex items-center gap-1.5 text-neutral-400 font-medium">
          <Sparkles className="w-3.5 h-3.5 text-amber-400 animate-pulse" />
          <span>{activeSettings?.storeTagline || 'Modern Mobile Essentials'}</span>
        </div>

        <div className="flex-1 flex justify-center items-center min-h-5">
          <AnimatePresence mode="wait">
            <motion.div
              key={current.id || currentIndex}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              transition={{ duration: 0.35, ease: 'easeInOut' }}
              className="text-center whitespace-normal leading-snug"
            >
              <Link
                href={current.link || '/shop'}
                className="hover:text-neutral-300 transition-colors inline-flex flex-wrap items-center justify-center gap-x-1 gap-y-0.5 font-medium tracking-wide py-0.5"
              >
                <span>{current.text}</span>
                {current.linkText && (
                  <span className="text-amber-400 text-[11px] underline ml-1 font-semibold">
                    {current.linkText}
                  </span>
                )}
                <ChevronRight className="w-3 h-3 inline-block opacity-70" />
              </Link>
            </motion.div>
          </AnimatePresence>
        </div>

        <div className="hidden sm:flex items-center gap-4 text-[11px] text-neutral-400">
          <Link href="/contact" className="hover:text-white transition-colors">
            Support: Mon–Sat 10am–10pm
          </Link>
          <span className="text-neutral-700">|</span>
          <span className="text-neutral-300 font-mono font-semibold">
            {activeSettings?.currency || 'PKR'} ({activeSettings?.currencySymbol || 'Rs.'})
          </span>
        </div>
      </div>
    </div>
  );
}
