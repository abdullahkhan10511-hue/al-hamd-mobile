import { NextResponse } from 'next/server';
import { isDbConfigured } from '@/lib/db/mysql';
import { getServerStoreSettings, normalizeCanonicalUrl } from '@/lib/db/settingsServer';
import { getStoreSettingsFromDb } from '@/lib/db/repositories/settings';
import { getServerAllCategories } from '@/lib/db/serverCatalog';
import { readPersistentLocations } from '@/lib/db/locationStorage';
import { readPersistentPaymentConfig } from '@/lib/db/paymentMethodsStorage';
import { getServerPages } from '@/lib/db/pagesServer';

export const revalidate = 300;

export async function GET() {
  let settings = getServerStoreSettings();
  if (isDbConfigured()) {
    try {
      const dbSettings = await getStoreSettingsFromDb();
      if (dbSettings) settings = dbSettings;
    } catch {}
  }

  const baseUrl = normalizeCanonicalUrl(
    settings.canonicalUrl || settings.seo?.canonicalUrl || 'https://alhamdshop.com'
  ).replace(/\/+$/, '');
  const storeName = settings.storeName?.trim() || 'AL-HAMD SHOP';
  const description =
    settings.seo?.metaDescription?.trim() ||
    settings.footerDescription?.trim() ||
    `${storeName} — Mobile accessories store in Pakistan.`;

  const [categories, allPages] = await Promise.all([
    getServerAllCategories().catch(() => []),
    getServerPages().catch(() => []),
  ]);

  const activeCategories = categories.filter((c) => c && c.status !== 'inactive' && c.status !== 'archived' && c.isActive !== false);
  const locations = readPersistentLocations().filter((l) => l.isActive);
  const paymentConfig = readPersistentPaymentConfig();
  const activePayments = (paymentConfig.methods || []).filter((m) => m.enabled !== false);
  const publishedPages = allPages.filter((p) => p.status === 'Published');

  const lines: string[] = [
    `# ${storeName}`,
    '',
    `> ${description}`,
    '',
    '## Store Details',
    `- Website: ${baseUrl}`,
    ...(settings.address ? [`- Address: ${settings.address}`] : ['- Address: Mandi Bahauddin, Punjab, Pakistan']),
    ...(settings.phone ? [`- Phone: ${settings.phone}`] : []),
    ...(settings.email ? [`- Email: ${settings.email}`] : []),
    ...(settings.businessHours ? [`- Hours: ${settings.businessHours}`] : []),
    '',
    '## What We Sell',
    ...(activeCategories.length > 0
      ? activeCategories.slice(0, 20).map((c) => `- [${c.name}](${baseUrl}/category/${c.slug})${typeof c.productCount === 'number' && c.productCount > 0 ? ` (${c.productCount} products)` : ''}`)
      : [`- [Shop Catalog](${baseUrl}/shop)`]),
    '',
    '## Delivery Coverage',
    ...(locations.length > 0
      ? locations.map((l) => `- Store Location: ${l.shopName}`)
      : []),
    `- Nationwide delivery across Pakistan (Lahore, Karachi, Islamabad, Rawalpindi, Faisalabad, Multan, Mandi Bahauddin, and other cities).`,
    ...(settings.estimatedDeliveryText ? [`- Estimated Delivery: ${settings.estimatedDeliveryText}`] : []),
    ...(typeof settings.freeShippingThreshold === 'number' && settings.freeShippingThreshold > 0
      ? [`- Free Standard Shipping on orders above Rs. ${settings.freeShippingThreshold.toLocaleString('en-PK')}`]
      : []),
    '',
    '## Payment Methods',
    ...(activePayments.length > 0
      ? activePayments.map((m) => `- ${m.name}${m.description ? `: ${m.description}` : ''}`)
      : ['- Cash on Delivery (Retail orders)', '- Online Bank Transfer / Mobile Wallets']),
    '',
    '## Key Links',
    `- [All Products (${baseUrl}/shop)](${baseUrl}/shop)`,
    `- [Categories (${baseUrl}/categories)](${baseUrl}/categories)`,
    `- [Brands (${baseUrl}/brands)](${baseUrl}/brands)`,
    `- [New Arrivals (${baseUrl}/new-arrivals)](${baseUrl}/new-arrivals)`,
    `- [Best Sellers (${baseUrl}/best-sellers)](${baseUrl}/best-sellers)`,
    `- [Contact Us (${baseUrl}/contact)](${baseUrl}/contact)`,
    `- [Shipping & Return Policy (${baseUrl}/shipping-returns)](${baseUrl}/shipping-returns)`,
    `- [Privacy Policy (${baseUrl}/privacy-policy)](${baseUrl}/privacy-policy)`,
    `- [Terms & Conditions (${baseUrl}/terms)](${baseUrl}/terms)`,
    ...publishedPages
      .filter((p) => !['about', 'contact', 'faq', 'track-order', 'shipping-policy', 'refund-policy', 'return-policy', 'shipping-returns', 'privacy-policy', 'terms'].includes(p.slug))
      .slice(0, 10)
      .map((p) => `- [${p.title}](${baseUrl}/${p.slug.replace(/^\//, '')})`),
    '',
  ];

  return new NextResponse(lines.join('\n'), {
    status: 200,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=60',
    },
  });
}

