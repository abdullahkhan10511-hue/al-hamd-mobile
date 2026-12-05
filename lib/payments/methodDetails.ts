/**
 * Simple payment-method "Details" text (owner request: one plain-text box per method).
 * Client-safe. Plain text only: it is always rendered as React text (HTML is escaped, never injected),
 * line breaks are kept, max 2,000 characters.
 */
import type { PaymentMethodConfig } from '@/types/admin';

export const METHOD_DETAILS_MAX = 2000;

/** Normalises line breaks, drops control characters (keeps \n and \t), trims, caps the length. */
export function sanitizeMethodDetails(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '')
    .replace(/[ \t]+$/gm, '')
    .trim()
    .slice(0, METHOD_DETAILS_MAX);
}

/** Builds the details text once from the older fields (instructions + account name + number). */
export function buildDefaultMethodDetails(
  m: Pick<PaymentMethodConfig, 'instructions'> &
    Partial<Pick<PaymentMethodConfig, 'merchantName' | 'merchantIdentifier' | 'accountNameLabel' | 'accountNumberLabel'>>
): string {
  const lines: string[] = [];
  const instructions = String(m.instructions || '').trim();
  if (instructions) lines.push(instructions);
  const account: string[] = [];
  if (m.merchantName?.trim()) account.push(`${m.accountNameLabel?.trim() || 'Account name'}: ${m.merchantName.trim()}`);
  if (m.merchantIdentifier?.trim()) account.push(`${m.accountNumberLabel?.trim() || 'Account number'}: ${m.merchantIdentifier.trim()}`);
  if (account.length) {
    if (lines.length) lines.push('');
    lines.push(...account);
  }
  return sanitizeMethodDetails(lines.join('\n'));
}

/** Details shown to customers: the saved text, or (if never set) the text built from the older fields. */
export function getMethodDetails(m: Partial<PaymentMethodConfig> & Pick<PaymentMethodConfig, 'instructions'>): string {
  if (typeof m.details === 'string') return sanitizeMethodDetails(m.details);
  return buildDefaultMethodDetails(m);
}
