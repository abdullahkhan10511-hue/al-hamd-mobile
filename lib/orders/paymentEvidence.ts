/**
 * Online payment rule: the customer must give AT LEAST ONE of a payment screenshot or a Transaction ID.
 * Client-safe (used by checkout for the same message and by POST /api/orders for enforcement).
 */
export const PAYMENT_EVIDENCE_HINT = 'Upload the payment screenshot or enter the Transaction ID';

const PROOF_ID_RE = /^[a-f0-9]{32}\.webp$/;
const TID_RE = /^[A-Za-z0-9][A-Za-z0-9 #/_.-]{2,63}$/;

export function sanitizeTransactionId(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u001f\u007f]/g, '').trim().replace(/\s+/g, ' ').slice(0, 64);
}

export type PaymentEvidenceResult =
  | { ok: true; paymentReference?: string; proofFile?: string }
  | { ok: false; error: string };

export function validatePaymentEvidence(input: {
  isCod: boolean;
  paymentReference?: unknown;
  paymentProofId?: unknown;
  /** Server only: confirms the uploaded proof file really exists */
  proofExists?: (fileName: string) => boolean;
}): PaymentEvidenceResult {
  if (input.isCod) return { ok: true };

  const tid = sanitizeTransactionId(input.paymentReference);
  if (tid && !TID_RE.test(tid)) {
    return { ok: false, error: 'The Transaction ID looks invalid. Use letters and numbers only (3–64 characters).' };
  }

  let proofFile: string | undefined;
  if (input.paymentProofId !== undefined && input.paymentProofId !== null && input.paymentProofId !== '') {
    const id = String(input.paymentProofId);
    if (!PROOF_ID_RE.test(id) || (input.proofExists && !input.proofExists(id))) {
      return { ok: false, error: 'The payment screenshot was not found. Please upload it again.' };
    }
    proofFile = id;
  }

  if (!tid && !proofFile) {
    return { ok: false, error: `${PAYMENT_EVIDENCE_HINT}.` };
  }
  return { ok: true, ...(tid ? { paymentReference: tid } : {}), ...(proofFile ? { proofFile } : {}) };
}
