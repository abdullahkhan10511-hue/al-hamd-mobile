'use client';

/**
 * Print-only invoice page. The admin layout renders this route without the sidebar/header
 * (after the normal admin auth + permission check), so only the invoice is printed.
 * ?format=thermal switches to the thermal roll layout; A4 is the default.
 */
import React, { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import type { BillSettings, Order } from '@/types/admin';
import PrintableInvoice, { InvoiceFormat } from '@/components/admin/billing/PrintableInvoice';
import { getBillSettings, syncBillSettingsFromApi } from '@/lib/db/billSettings';
import { resolveThermalWidth } from '@/lib/utils/thermalWidth';

export default function PrintInvoicePage() {
  const params = useParams();
  const orderId = String(params.id || '');
  const [order, setOrder] = useState<Order | null>(null);
  const [settings, setSettings] = useState<BillSettings>(getBillSettings());
  const [error, setError] = useState('');
  const [format, setFormat] = useState<InvoiceFormat>('a4');

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('format') === 'thermal') setFormat('thermal');
    syncBillSettingsFromApi().then(() => setSettings(getBillSettings())).catch(() => {});
  }, []);

  useEffect(() => {
    if (!orderId) return;
    fetch(`/api/admin/orders/${encodeURIComponent(orderId)}`, { credentials: 'include', cache: 'no-store' })
      .then((res) => res.json().catch(() => null).then((data) => ({ ok: res.ok, data })))
      .then(({ ok, data }) => {
        if (ok && data?.success && data.order) setOrder(data.order);
        else setError(data?.error || 'Order not found.');
      })
      .catch(() => setError('Could not load the order.'));
  }, [orderId]);

  const thermal = resolveThermalWidth(settings.thermalPaperWidth, settings.thermalCustomWidth);

  const switchFormat = (f: InvoiceFormat) => {
    setFormat(f);
    const url = new URL(window.location.href);
    if (f === 'thermal') url.searchParams.set('format', 'thermal');
    else url.searchParams.delete('format');
    window.history.replaceState(null, '', url.toString());
  };

  return (
    <div style={{ background: '#fff' }}>
      <div
        className="no-print"
        style={{ display: 'flex', gap: 8, justifyContent: 'center', padding: '12px', borderBottom: '1px solid #e5e5e5', fontFamily: 'Arial, sans-serif', fontSize: 13 }}
      >
        <button type="button" onClick={() => switchFormat('a4')} aria-pressed={format === 'a4'} style={btn(format === 'a4')}>
          A4
        </button>
        <button type="button" onClick={() => switchFormat('thermal')} aria-pressed={format === 'thermal'} style={btn(format === 'thermal')}>
          Thermal ({thermal.widthCss})
        </button>
        <button type="button" onClick={() => window.print()} disabled={!order} style={{ ...btn(true), background: '#047857', borderColor: '#047857' }}>
          Print
        </button>
        <button type="button" onClick={() => window.close()} style={btn(false)}>
          Close
        </button>
      </div>
      <style>{'.inv-wrap { padding: 16px 0; } @media print { .no-print { display: none !important; } .inv-wrap { padding: 0; } }'}</style>
      <div className="inv-wrap">
        {error ? (
          <p style={{ textAlign: 'center', fontFamily: 'Arial, sans-serif' }}>{error}</p>
        ) : order ? (
          <PrintableInvoice order={order} settings={settings} format={format} thermalWidth={thermal.widthCss} />
        ) : (
          <p className="no-print" style={{ textAlign: 'center', fontFamily: 'Arial, sans-serif' }}>Loading invoice…</p>
        )}
      </div>
    </div>
  );
}

function btn(active: boolean): React.CSSProperties {
  return {
    padding: '6px 14px',
    borderRadius: 8,
    border: '1px solid #111',
    background: active ? '#111' : '#fff',
    color: active ? '#fff' : '#111',
    fontWeight: 600,
    cursor: 'pointer',
  };
}
