/**
 * Clean, print-only invoice (A4 by default, thermal optional).
 * Pure component (no hooks / browser APIs) so it can also be rendered to static HTML in tests.
 *
 *  - All amounts are the SAVED order values (never recalculated here).
 *  - Long names wrap; the table header repeats on every printed page; rows never split;
 *    totals appear once, after the last row; no forced page breaks (no blank pages).
 */
import React from 'react';
import type { BillSettings, Order } from '@/types/admin';
import { formatPrice } from '@/lib/utils';
import { getPaymentSummaryLine } from '@/lib/orders/workflow';
import { formatPakistanDateTime } from '@/lib/orders/format';

export type InvoiceFormat = 'a4' | 'thermal';

export interface PrintableInvoiceProps {
  order: Order;
  settings: Pick<BillSettings, 'storeName' | 'storeAddress' | 'phone'> &
    Partial<Pick<BillSettings, 'storeLogo' | 'whatsapp' | 'email' | 'website' | 'taxNumber' | 'invoiceFooterText'>>;
  format?: InvoiceFormat;
  /** CSS width of the thermal roll, e.g. "80mm" */
  thermalWidth?: string;
}

function itemName(item: Order['items'][number]): string {
  return item.itemType === 'DEAL' ? item.dealName || item.productName : item.productName;
}

function itemModel(item: Order['items'][number]): string {
  const parts = [item.selectedModel, item.selectedColor, item.selectedSize].filter(Boolean);
  return parts.length ? parts.join(' / ') : '—';
}

export function buildInvoiceCss(format: InvoiceFormat, thermalWidth = '80mm'): string {
  const page =
    format === 'thermal'
      ? `@page { size: ${thermalWidth} auto; margin: 3mm; }`
      : `@page { size: A4; margin: 12mm 12mm 14mm 12mm; }`;
  return `
${page}
html, body { margin: 0; padding: 0; background: #fff; }
.inv { box-sizing: border-box; color: #111; font-family: Arial, Helvetica, sans-serif; font-size: ${format === 'thermal' ? '10.5px' : '12px'}; line-height: 1.35; width: 100%; max-width: ${format === 'thermal' ? thermalWidth : '186mm'}; margin: 0 auto; padding: ${format === 'thermal' ? '0' : '0'}; }
.inv *, .inv *::before, .inv *::after { box-sizing: border-box; }
.inv-head { display: flex; justify-content: space-between; gap: 12px; align-items: flex-start; border-bottom: 2px solid #111; padding-bottom: 8px; margin-bottom: 10px; ${format === 'thermal' ? 'flex-direction: column; align-items: center; text-align: center;' : ''} }
.inv-shop { min-width: 0; overflow-wrap: anywhere; }
.inv-shop img { max-height: ${format === 'thermal' ? '40px' : '56px'}; max-width: 160px; object-fit: contain; display: block; ${format === 'thermal' ? 'margin: 0 auto 4px;' : 'margin-bottom: 4px;'} }
.inv-shop h1 { font-size: ${format === 'thermal' ? '14px' : '18px'}; margin: 0 0 2px; }
.inv-meta { text-align: ${format === 'thermal' ? 'center' : 'right'}; white-space: nowrap; }
.inv-meta h2 { font-size: ${format === 'thermal' ? '13px' : '16px'}; margin: 0 0 4px; letter-spacing: 1px; }
.inv-cust { display: flex; gap: 16px; margin-bottom: 10px; ${format === 'thermal' ? 'flex-direction: column; gap: 4px;' : ''} }
.inv-cust > div { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.inv-label { font-size: 0.8em; text-transform: uppercase; color: #555; font-weight: bold; letter-spacing: 0.5px; }
table.inv-items { width: 100%; border-collapse: collapse; table-layout: fixed; }
table.inv-items thead { display: table-header-group; }
table.inv-items tr { break-inside: avoid; page-break-inside: avoid; }
table.inv-items th { text-align: left; border-bottom: 1.5px solid #111; padding: 5px 4px; font-size: 0.85em; text-transform: uppercase; }
table.inv-items td { border-bottom: 1px solid #ddd; padding: 5px 4px; vertical-align: top; overflow-wrap: anywhere; word-break: break-word; }
table.inv-items .num { text-align: right; white-space: nowrap; }
.inv-totals { margin-top: 10px; margin-left: auto; width: ${format === 'thermal' ? '100%' : '45%'}; break-inside: avoid; page-break-inside: avoid; }
.inv-totals div { display: flex; justify-content: space-between; gap: 8px; padding: 2px 0; }
.inv-totals .grand { border-top: 2px solid #111; margin-top: 4px; padding-top: 5px; font-weight: bold; font-size: 1.15em; }
.inv-pay { margin-top: 10px; padding: 6px 8px; border: 1px solid #111; font-weight: bold; break-inside: avoid; page-break-inside: avoid; overflow-wrap: anywhere; }
.inv-foot { margin-top: 12px; text-align: center; color: #444; font-size: 0.9em; overflow-wrap: anywhere; break-inside: avoid; }
@media print { .no-print { display: none !important; } }
`;
}

export default function PrintableInvoice({ order, settings, format = 'a4', thermalWidth = '80mm' }: PrintableInvoiceProps) {
  const thermal = format === 'thermal';
  const customerName =
    order.shopName ||
    [order.customer?.firstName, order.customer?.lastName].filter(Boolean).join(' ') ||
    'Walk-in customer';
  const address = [order.shippingAddress?.street, order.shippingAddress?.city].filter(Boolean).join(', ');

  return (
    <div className="inv" data-format={format} data-testid="printable-invoice">
      <style dangerouslySetInnerHTML={{ __html: buildInvoiceCss(format, thermalWidth) }} />

      <header className="inv-head">
        <div className="inv-shop">
          {settings.storeLogo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={settings.storeLogo} alt="" />
          ) : null}
          <h1>{settings.storeName}</h1>
          {settings.storeAddress && <div>{settings.storeAddress}</div>}
          <div>
            {[settings.phone && `Phone: ${settings.phone}`, settings.whatsapp && `WhatsApp: ${settings.whatsapp}`]
              .filter(Boolean)
              .join(' · ')}
          </div>
          {(settings.email || settings.website) && <div>{[settings.email, settings.website].filter(Boolean).join(' · ')}</div>}
          {settings.taxNumber && <div>NTN/Tax: {settings.taxNumber}</div>}
        </div>
        <div className="inv-meta">
          <h2>INVOICE</h2>
          <div>Order: <strong data-testid="inv-order-no">{order.id}</strong></div>
          {order.invoiceNumber && <div>Invoice: <strong>{order.invoiceNumber}</strong></div>}
          <div>Date: {formatPakistanDateTime(order.createdAt)}</div>
        </div>
      </header>

      <section className="inv-cust">
        <div>
          <div className="inv-label">Bill to</div>
          <div><strong>{customerName}</strong></div>
          {order.customer?.phone && <div>{order.customer.phone}</div>}
          {address && <div>{address}</div>}
        </div>
        {!thermal && (
          <div>
            <div className="inv-label">Order</div>
            <div>Status: {order.status}</div>
            <div>Payment method: {order.paymentMethod || 'Not recorded'}</div>
            {order.paymentReference && <div>TID: {order.paymentReference}</div>}
          </div>
        )}
      </section>

      <table className="inv-items">
        <colgroup>
          {thermal ? (
            <>
              <col style={{ width: '46%' }} />
              <col style={{ width: '12%' }} />
              <col style={{ width: '42%' }} />
            </>
          ) : (
            <>
              <col style={{ width: '5%' }} />
              <col style={{ width: '37%' }} />
              <col style={{ width: '18%' }} />
              <col style={{ width: '8%' }} />
              <col style={{ width: '15%' }} />
              <col style={{ width: '17%' }} />
            </>
          )}
        </colgroup>
        <thead>
          {thermal ? (
            <tr>
              <th>Item</th>
              <th className="num">Qty</th>
              <th className="num">Total</th>
            </tr>
          ) : (
            <tr>
              <th>#</th>
              <th>Item</th>
              <th>Model</th>
              <th className="num">Qty</th>
              <th className="num">Unit price</th>
              <th className="num">Line total</th>
            </tr>
          )}
        </thead>
        <tbody>
          {order.items.map((item, i) =>
            thermal ? (
              <tr key={i} data-testid="inv-row">
                <td>
                  {itemName(item)}
                  {itemModel(item) !== '—' && <div style={{ color: '#555' }}>{itemModel(item)}</div>}
                  <div style={{ color: '#555' }}>@ {formatPrice(item.price)}</div>
                </td>
                <td className="num">{item.quantity}</td>
                <td className="num">{formatPrice(item.total)}</td>
              </tr>
            ) : (
              <tr key={i} data-testid="inv-row">
                <td>{i + 1}</td>
                <td>{itemName(item)}</td>
                <td>{itemModel(item)}</td>
                <td className="num">{item.quantity}</td>
                <td className="num">{formatPrice(item.price)}</td>
                <td className="num">{formatPrice(item.total)}</td>
              </tr>
            )
          )}
        </tbody>
      </table>

      <section className="inv-totals" data-testid="inv-totals">
        <div>
          <span>Subtotal</span>
          <span data-testid="inv-subtotal">{formatPrice(order.subtotal)}</span>
        </div>
        {order.discount > 0 && (
          <div>
            <span>Discount{order.promoCode ? ` (${order.promoCode})` : ''}</span>
            <span data-testid="inv-discount">-{formatPrice(order.discount)}</span>
          </div>
        )}
        <div>
          <span>Shipping</span>
          <span data-testid="inv-shipping">{order.shipping > 0 ? formatPrice(order.shipping) : 'Free'}</span>
        </div>
        {order.tax > 0 && (
          <div>
            <span>Tax</span>
            <span>{formatPrice(order.tax)}</span>
          </div>
        )}
        <div className="grand">
          <span>Total</span>
          <span data-testid="inv-total">{formatPrice(order.total)}</span>
        </div>
      </section>

      <div className="inv-pay" data-testid="inv-payment-line">
        {getPaymentSummaryLine(order, formatPrice)}
      </div>

      <footer className="inv-foot">{settings.invoiceFooterText || 'Thank you for shopping with us.'}</footer>
    </div>
  );
}
