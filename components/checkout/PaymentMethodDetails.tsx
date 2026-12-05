/**
 * The selected payment method's Details text at checkout (plain text, line breaks kept).
 * React renders it as text, so any HTML typed by the admin is shown escaped, never executed.
 */
import React from 'react';
import type { PaymentMethodConfig } from '@/types/admin';
import { getMethodDetails } from '@/lib/payments/methodDetails';

export default function PaymentMethodDetails({
  method,
}: {
  method: Partial<PaymentMethodConfig> & Pick<PaymentMethodConfig, 'id' | 'name' | 'instructions'>;
}) {
  const details = getMethodDetails(method);
  if (!details) return null;
  return (
    <div
      data-testid="payment-method-details"
      data-method-id={method.id}
      className="text-xs text-neutral-700 leading-relaxed whitespace-pre-line break-words bg-white p-4 rounded-xl border border-neutral-200/80"
    >
      {details}
    </div>
  );
}
