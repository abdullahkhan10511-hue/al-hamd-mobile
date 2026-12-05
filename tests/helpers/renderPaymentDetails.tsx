/**
 * Renders the checkout PaymentMethodDetails for the tests (no react-server condition here).
 * Usage: npx tsx tests/helpers/renderPaymentDetails.tsx <outFile>. Fake data only.
 */
import fs from 'fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import PaymentMethodDetails from '../../components/checkout/PaymentMethodDetails';

const out = process.argv[2];
const methods = [
  { id: 'easypaisa', name: 'Easypaisa', instructions: 'old text', details: 'Account name: Test Shop\nNumber: 0300-0000000\n<script>alert(1)</script>' },
  { id: 'jazzcash', name: 'JazzCash', instructions: 'Send money to the number below', merchantName: 'Test Shop', merchantIdentifier: '0301-1111111' },
  { id: 'cod', name: 'Cash on Delivery', instructions: '', details: 'Pay the rider in cash.' },
  { id: 'card', name: 'Card', instructions: '', details: '' },
];
const result: Record<string, string> = {};
for (const m of methods) result[m.id] = renderToStaticMarkup(React.createElement(PaymentMethodDetails, { method: m as any }));
fs.writeFileSync(out, JSON.stringify(result));
