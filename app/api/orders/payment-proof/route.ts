import { NextRequest, NextResponse } from 'next/server';
import { checkRateLimit, getClientIp, createRateLimitResponse } from '@/lib/rateLimit';
import { getRateLimitConfig } from '@/lib/security/rateLimitConfig';
import { assertSameOrigin, createCsrfForbiddenResponse } from '@/lib/security/csrf';
import { savePaymentProof, PaymentProofError, PAYMENT_PROOF_MAX_BYTES } from '@/lib/payments/paymentProofStorage';

export const dynamic = 'force-dynamic';

/**
 * Customer uploads a payment screenshot during checkout. Returns a private proof id that is sent with the order.
 * The file is never publicly reachable; only admins can view it through /api/admin/orders/[id]/payment-proof.
 */
export async function POST(request: NextRequest) {
  try {
    const csrf = assertSameOrigin(request);
    if (!csrf.ok) return createCsrfForbiddenResponse(csrf.reason);

    const ip = getClientIp(request);
    const rate = await checkRateLimit(`payment_proof_${ip}`, getRateLimitConfig().paymentProofUploadsPer10Min, 600000);
    if (!rate.allowed) {
      return createRateLimitResponse(rate.retryAfterSeconds, 'Too many uploads, please wait a moment.');
    }

    const declared = Number(request.headers.get('content-length') || 0);
    if (declared > PAYMENT_PROOF_MAX_BYTES + 64 * 1024) {
      return NextResponse.json({ success: false, error: 'The screenshot is too large (max 5 MB).' }, { status: 413 });
    }

    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return NextResponse.json({ success: false, error: 'Invalid upload.' }, { status: 400 });
    }
    const file = form.get('file');
    if (!file || typeof file === 'string') {
      return NextResponse.json({ success: false, error: 'Please choose a screenshot to upload.' }, { status: 400 });
    }
    if (file.size > PAYMENT_PROOF_MAX_BYTES) {
      return NextResponse.json({ success: false, error: 'The screenshot is too large (max 5 MB).' }, { status: 413 });
    }

    const { fileName } = await savePaymentProof(Buffer.from(await file.arrayBuffer()));
    return NextResponse.json({ success: true, proofId: fileName }, { status: 201 });
  } catch (err) {
    if (err instanceof PaymentProofError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    console.error('[payment-proof] upload failed:', (err as any)?.message || err);
    return NextResponse.json({ success: false, error: 'Upload failed. Please try again.' }, { status: 500 });
  }
}
