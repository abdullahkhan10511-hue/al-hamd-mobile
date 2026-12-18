import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import { createInquiryInDb } from '@/lib/db/repositories/inquiries';
import { addNotification } from '@/lib/db/notifications';
import { checkRateLimit, getClientIp, createRateLimitResponse } from '@/lib/rateLimit';
import { getRateLimitConfig } from '@/lib/security/rateLimitConfig';
import { getDataFilePath } from '@/lib/storage/dataDir';
import { validateWholesaleInquiry } from '@/lib/validation/wholesaleInquiry';

export async function POST(request: NextRequest) {
  try {
    let body: Record<string, unknown>;
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      return NextResponse.json(
        { success: false, error: 'Invalid JSON request payload.' },
        { status: 400 }
      );
    }

    // Honeypot check: silently acknowledge bot submissions without storing them
    if (body.website || body.company || body.hp || body.url) {
      return NextResponse.json({
        success: true,
        referenceNumber: 'INQ-ACKNOWLEDGED',
        message: 'Thank you. Your wholesale request has been received.',
      });
    }

    // Existing rate limiter (per IP & per WhatsApp number)
    const clientIp = getClientIp(request);
    const rateConfig = getRateLimitConfig();
    const ipCheck = await checkRateLimit(`wholesale_ip_${clientIp}`, rateConfig.contactPer10Min, 600000);
    if (!ipCheck.allowed) {
      return createRateLimitResponse(
        ipCheck.retryAfterSeconds,
        'Too many requests. Please wait a few minutes before trying again.'
      );
    }

    const validation = validateWholesaleInquiry(body);
    if (!validation.ok || !validation.data) {
      return NextResponse.json(
        {
          success: false,
          error: validation.error || 'Please check your details and try again.',
          fieldErrors: validation.fieldErrors,
        },
        { status: 400 }
      );
    }

    const { name, shopName, city, whatsapp, whatsappNormalized } = validation.data;

    const phoneCheck = await checkRateLimit(
      `wholesale_phone_${whatsappNormalized}`,
      rateConfig.contactIdPerHour,
      3600000
    );
    if (!phoneCheck.allowed) {
      return createRateLimitResponse(
        phoneCheck.retryAfterSeconds,
        'Too many wholesale requests submitted for this WhatsApp number. Please try again later.'
      );
    }

    const subject = `Wholesale Inquiry — ${shopName} (${city})`.slice(0, 200);
    const message = [
      'Wholesale rates & login request',
      `Name: ${name}`,
      `Shop Name: ${shopName}`,
      `City: ${city}`,
      `WhatsApp: ${whatsapp} (+${whatsappNormalized})`,
    ].join('\n');

    let inquiry: { referenceNo: string; name: string; subject: string; inquiryType: string };
    try {
      inquiry = await createInquiryInDb({
        name,
        email: null,
        phone: `+${whatsappNormalized}`,
        inquiryType: 'wholesale',
        orderNumber: null,
        subject,
        message,
        priority: 'NORMAL',
      });
    } catch (dbErr: any) {
      const fallbackRef = `INQ-WH-${Date.now().toString(36).toUpperCase()}`;
      console.error('[WholesaleFallback] Inquiry DB insert failed; appending to fallback JSONL:', {
        referenceNo: fallbackRef,
        name,
        shopName,
        city,
        error: dbErr?.message || String(dbErr),
      });

      const fallbackInquiry = {
        id: fallbackRef,
        referenceNo: fallbackRef,
        name,
        email: null,
        phone: `+${whatsappNormalized}`,
        inquiryType: 'wholesale' as const,
        orderNumber: null,
        subject,
        message,
        status: 'NEW',
        priority: 'NORMAL',
        isFallback: true,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      let savedToFallback = false;
      try {
        const fallbackPath = getDataFilePath('inquiries-fallback.jsonl');
        fs.mkdirSync(path.dirname(fallbackPath), { recursive: true });
        fs.appendFileSync(fallbackPath, JSON.stringify(fallbackInquiry) + '\n', 'utf8');
        savedToFallback = true;
      } catch (fileErr) {
        console.error('[WholesaleFallback] Failed to append inquiries-fallback.jsonl:', fileErr);
      }

      if (!savedToFallback) {
        return NextResponse.json(
          {
            success: false,
            error: 'Unable to save your wholesale request right now. Please contact us directly on WhatsApp.',
          },
          { status: 503 }
        );
      }

      inquiry = fallbackInquiry;
    }

    try {
      await addNotification({
        title: 'Wholesale Inquiry',
        message: `${inquiry.name} (${shopName}, ${city}) — ${inquiry.referenceNo}`,
        type: 'system',
        link: '/admin/inquiries',
      });
    } catch (notifErr) {
      console.warn('Admin notification failed safely:', notifErr);
    }

    return NextResponse.json(
      {
        success: true,
        referenceNumber: inquiry.referenceNo,
        message: 'Your wholesale inquiry has been saved.',
      },
      { status: 201 }
    );
  } catch (err) {
    console.error('Unhandled error during wholesale inquiry submission:', err);
    return NextResponse.json(
      {
        success: false,
        error: 'Something went wrong while saving your request. Please try again.',
      },
      { status: 500 }
    );
  }
}

