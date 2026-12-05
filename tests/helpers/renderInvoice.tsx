/**
 * Renders PrintableInvoice to standalone HTML files for the invoice tests.
 * Runs in a child process WITHOUT the react-server condition (react-dom/server is not available there).
 * Usage: npx tsx tests/helpers/renderInvoice.tsx <outDir>
 * Fake order data only.
 */
import fs from 'fs';
import path from 'path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import PrintableInvoice, { InvoiceFormat } from '../../components/admin/billing/PrintableInvoice';
import type { Order } from '../../types/admin';

const outDir = process.argv[2];
if (!outDir) throw new Error('outDir required');
fs.mkdirSync(outDir, { recursive: true });

const settings = {
  storeName: 'Test Mobile Shop',
  storeAddress: 'Shop 1, Test Plaza, Lahore',
  phone: '0300-0000000',
  whatsapp: '0300-0000001',
  email: 'shop@test.local',
  invoiceFooterText: 'Thank you!',
};

function makeOrder(n: number, cod: boolean): Order {
  const items = Array.from({ length: n }, (_, i) => {
    const price = 1000 + i * 37;
    const quantity = (i % 3) + 1;
    return {
      productId: `p${i}`,
      productName:
        i % 4 === 0
          ? `Very long product name number ${i + 1} — Ultra Fast 65W GaN Charger with Braided USB-C to USB-C Cable and Extra Long Description Text That Must Wrap`
          : `Product ${i + 1}`,
      sku: `SKU-${i}`,
      selectedModel: i % 2 === 0 ? `Model-X${i}-SuperLongModelNameWithoutSpaces1234567890` : undefined,
      price,
      quantity,
      total: price * quantity,
      image: '',
      itemType: 'PRODUCT' as const,
    };
  });
  const subtotal = items.reduce((s, i) => s + i.total, 0);
  const discount = n > 1 ? 500 : 0;
  const shipping = subtotal >= 5000 ? 0 : 200;
  return {
    id: `ORD-2026-${String(n).padStart(5, '0')}`,
    invoiceNumber: `INV-2026-${String(n).padStart(5, '0')}`,
    customer: { firstName: 'Ali', lastName: 'Khan', email: 'ali@test.local', phone: '03001234567' },
    shippingAddress: { street: 'House 12, Street 4, Very Long Area Name, Phase 2', city: 'Lahore', postalCode: '54000', country: 'Pakistan' },
    items,
    subtotal,
    discount,
    shipping,
    tax: 0,
    total: subtotal - discount + shipping,
    currency: 'PKR',
    status: cod ? 'Confirmed' : 'Packed',
    paymentStatus: cod ? 'Pending' : 'Paid',
    paymentMethod: cod ? 'Cash on Delivery' : 'Easypaisa',
    paymentMethodId: cod ? 'cod' : 'easypaisa',
    paymentReference: cod ? undefined : 'TID778899',
    deliveryMethod: 'standard',
    orderSource: 'ONLINE',
    createdAt: '2026-12-05 10:30:00',
    updatedAt: '2026-12-05 10:30:00',
  } as unknown as Order;
}

const cases: Array<{ name: string; order: Order; format: InvoiceFormat }> = [
  { name: 'a4-1', order: makeOrder(1, true), format: 'a4' },
  { name: 'a4-30', order: makeOrder(30, false), format: 'a4' },
  { name: 'thermal-30', order: makeOrder(30, false), format: 'thermal' },
];

const manifest = cases.map((c) => {
  const body = renderToStaticMarkup(React.createElement(PrintableInvoice, { order: c.order, settings, format: c.format, thermalWidth: '80mm' }));
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${c.name}</title></head><body>${body}</body></html>`;
  const file = path.join(outDir, `${c.name}.html`);
  fs.writeFileSync(file, html);
  const o = c.order;
  return { name: c.name, file, format: c.format, items: o.items.length, subtotal: o.subtotal, discount: o.discount, shipping: o.shipping, total: o.total, cod: o.paymentMethodId === 'cod' };
});
fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
