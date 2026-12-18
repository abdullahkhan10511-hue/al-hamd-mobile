import 'server-only';
import { isDbConfigured } from '@/lib/db/mysql';
import { getServerStoreSettings } from '@/lib/db/settingsServer';
import { getStoreSettingsFromDb } from '@/lib/db/repositories/settings';
import { readPersistentPaymentConfig } from '@/lib/db/paymentMethodsStorage';
import type { StoreSettings, PaymentMethodConfig } from '@/types/admin';

export interface PolicyStoreFacts {
  storeName: string;
  phone: string;
  whatsapp: string;
  email: string;
  address: string;
  businessHours: string;
  currencySymbol: string;
  standardShippingFee: number;
  freeShippingThreshold: number;
  pakistanOnly: boolean;
  enabledPaymentMethods: PaymentMethodConfig[];
}

export async function getPolicyStoreFacts(): Promise<PolicyStoreFacts> {
  let settings: StoreSettings = getServerStoreSettings();
  if (isDbConfigured()) {
    try {
      const dbSettings = await getStoreSettingsFromDb();
      if (dbSettings) settings = dbSettings;
    } catch {
      // Fallback to persistent/default settings
    }
  }

  let enabledPaymentMethods: PaymentMethodConfig[] = [];
  try {
    const paymentConfig = readPersistentPaymentConfig();
    enabledPaymentMethods = (paymentConfig.methods || [])
      .filter((m) => m.enabled === true && m.isConfigured !== false)
      .sort((a, b) => (a.displayOrder || 0) - (b.displayOrder || 0));
  } catch {
    enabledPaymentMethods = [];
  }

  return {
    storeName: settings.storeName?.trim() || 'AL-HAMD SHOP',
    phone: settings.phone?.trim() || '+92 343 2200995',
    whatsapp: settings.whatsapp?.trim() || settings.phone?.trim() || '+923432200995',
    email: settings.email?.trim() || 'support@alhamd-mobile.com',
    address:
      settings.address?.trim() ||
      'Mobile Street, Opposite Habib Bank, Katchery Road, Mandi Bahauddin, Pakistan',
    businessHours: settings.businessHours?.trim() || 'Mon – Sat: 10:00 AM – 10:00 PM PKT',
    currencySymbol: settings.currencySymbol?.trim() || 'Rs.',
    standardShippingFee:
      typeof settings.standardShippingFee === 'number' && Number.isFinite(settings.standardShippingFee)
        ? settings.standardShippingFee
        : 0,
    freeShippingThreshold:
      typeof settings.freeShippingThreshold === 'number' && Number.isFinite(settings.freeShippingThreshold)
        ? settings.freeShippingThreshold
        : 0,
    pakistanOnly: settings.pakistanOnly !== false,
    enabledPaymentMethods,
  };
}

