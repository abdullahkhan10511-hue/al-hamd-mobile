'use client';

import React, { useEffect } from 'react';
import { CartProvider } from '@/context/CartContext';
import { WishlistProvider } from '@/context/WishlistContext';
import { SearchProvider } from '@/context/SearchContext';
import { CustomerAuthProvider } from '@/context/CustomerAuthContext';
import dynamic from 'next/dynamic';
import { CartToast } from '@/components/ui/Toast';
import { ScrollRestorationManager } from '@/components/ScrollRestorationManager';

const CartDrawer = dynamic(
  () => import('@/components/cart/CartDrawer').then((mod) => mod.CartDrawer),
  { ssr: false }
);

const SearchModal = dynamic(
  () => import('@/components/layout/SearchModal').then((mod) => mod.SearchModal),
  { ssr: false }
);

export function Providers({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return;
      const keysToDelete: string[] = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i);
        if (!k) continue;
        if (k.startsWith('alhamd_store_') || k === 'admin_users') {
          keysToDelete.push(k);
        }
      }
      for (const k of keysToDelete) {
        window.localStorage.removeItem(k);
      }
    } catch {}
  }, []);

  return (
    <CustomerAuthProvider>
      <CartProvider>
        <WishlistProvider>
          <SearchProvider>
            {children}
            <ScrollRestorationManager />
            <CartDrawer />
            <SearchModal />
            <CartToast />
          </SearchProvider>
        </WishlistProvider>
      </CartProvider>
    </CustomerAuthProvider>
  );
}

