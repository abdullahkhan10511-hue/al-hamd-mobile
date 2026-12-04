import { NextRequest, NextResponse } from 'next/server';
import { createInquiryInDb } from '@/lib/db/repositories/inquiries';
import { addNotification } from '@/lib/db/notifications';
import { sendInquiryEmails } from '@/lib/email';
import { InquiryType } from '@/types/admin';
import { checkRateLimit, getClientIp, createRateLimitResponse } from '@/lib/rateLimit';
import { getRateLimitConfig } from '@/lib/security/rateLimitConfig';
import fs from 'fs';
import path from 'path';
import { getDataFilePath } from '@/lib/storage/dataDir';

// In-memory rate limiting map for basic spam / double-click protection:
// Tracks client IP or phone + timestamp
// Submission rate limiting now managed centrally via lib/rateLimit

const VALID_INQUIRY_TYPES: InquiryType[] = [
  'General Question',
  'Product Inquiry',
  'Order Issue',
  'Delivery Issue',
  'Return / Replacement',
  'Warranty',
  'Complaint',
  'Payment Issue',
  'Other',
];

function sanitizeString(str: any): string {
  if (typeof str !== 'string') return '';
  return str
    .replace(/[<>]/g, '') // Strip < and > to prevent HTML/script injection
    .trim();
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function isValidPakistaniPhone(rawPhone: string): boolean {
  const cleaned = String(rawPhone || '').replace(/[\s\-().]/g, '');
  return /^(\+92|92|0)[1-9][0-9]{6,12}$/.test(cleaned);
}

export async function POST(request: NextRequest) {
  try {
    let body: any;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, error: 'Invalid JSON request payload.' },
        { status: 400 }
      );
    }

    // Honeypot & minimum fill-time check against automated spam
    if (body.website || body.company || body.hp || body.url) {
      return NextResponse.json({
        success: true,
        referenceNumber: 'INQ-ACKNOWLEDGED',
        message: 'Thank you for reaching out. Your inquiry has been received.',
      });
    }
    const formStartedAt = Number(body._formStartedAt);
    if (Number.isFinite(formStartedAt) && formStartedAt > 0 && Date.now() - formStartedAt < 2000) {
      return NextResponse.json(
        { success: false, error: 'Please take a moment to complete the form before submitting.' },
        { status: 400 }
      );
    }

    // Rate Limiting: 3 per 10 min per IP, 3 per hour per phone/email
    const clientIp = getClientIp(request);
    const ipCheck = await checkRateLimit(`contact_ip_${clientIp}`, getRateLimitConfig().contactPer10Min, 600000);
    if (!ipCheck.allowed) {
      return createRateLimitResponse(ipCheck.retryAfterSeconds, 'Too many requests, please wait a moment.');
    }

    const contactId = (body.email || body.phone || '').trim().toLowerCase();
    if (contactId) {
      const idCheck = await checkRateLimit(`contact_id_${contactId}`, getRateLimitConfig().contactIdPerHour, 3600000);
      if (!idCheck.allowed) {
        return createRateLimitResponse(idCheck.retryAfterSeconds, 'Too many inquiries submitted for this contact.');
      }
    }

    // Input Sanitization & Validation
    const name = sanitizeString(body.name);
    const email = body.email ? String(body.email).trim() : '';
    const phone = sanitizeString(body.phone);
    const rawInquiryType = String(body.inquiryType || '').trim();
    const orderNumber = sanitizeString(body.orderNumber);
    const subject = sanitizeString(body.subject);
    const message = sanitizeString(body.message);

    // 1. Name validation
    if (!name || name.length < 2) {
      return NextResponse.json(
        { success: false, error: 'Full Name is required (minimum 2 characters).' },
        { status: 400 }
      );
    }
    if (name.length > 100) {
      return NextResponse.json(
        { success: false, error: 'Full Name cannot exceed 100 characters.' },
        { status: 400 }
      );
    }

    // 2. Email validation (Optional, but if provided must be valid)
    if (email) {
      if (email.length > 200 || !isValidEmail(email)) {
        return NextResponse.json(
          { success: false, error: 'Please enter a valid email address.' },
          { status: 400 }
        );
      }
    }

    // 3. Phone validation (Required, Pakistani phone format)
    if (!phone || !isValidPakistaniPhone(phone)) {
      return NextResponse.json(
        { success: false, error: 'Please enter a valid Pakistani phone number (e.g. 0300-1234567 or +923001234567).' },
        { status: 400 }
      );
    }
    if (phone.length > 30) {
      return NextResponse.json(
        { success: false, error: 'Phone Number cannot exceed 30 characters.' },
        { status: 400 }
      );
    }

    // 4. Inquiry Type validation
    if (!rawInquiryType || !VALID_INQUIRY_TYPES.includes(rawInquiryType as InquiryType)) {
      return NextResponse.json(
        {
          success: false,
          error: `Please select a valid Inquiry Type. Supported options: ${VALID_INQUIRY_TYPES.join(', ')}`,
        },
        { status: 400 }
      );
    }
    const inquiryType = rawInquiryType as InquiryType;

    // 5. Order Number validation (Optional)
    if (orderNumber && orderNumber.length > 100) {
      return NextResponse.json(
        { success: false, error: 'Order Number cannot exceed 100 characters.' },
        { status: 400 }
      );
    }

    // 6. Subject validation
    if (!subject || subject.length < 3) {
      return NextResponse.json(
        { success: false, error: 'Subject is required (minimum 3 characters).' },
        { status: 400 }
      );
    }
    if (subject.length > 200) {
      return NextResponse.json(
        { success: false, error: 'Subject cannot exceed 200 characters.' },
        { status: 400 }
      );
    }

    // 7. Message validation
    if (!message || message.length < 10) {
      return NextResponse.json(
        { success: false, error: 'Message is required (minimum 10 characters).' },
        { status: 400 }
      );
    }
    if (message.length > 2000) {
      return NextResponse.json(
        { success: false, error: 'Message cannot exceed 2,000 characters.' },
        { status: 400 }
      );
    }

    // Determine initial priority:
    // Complaints and Order Issues default to HIGH for urgent support response
    const priority =
      inquiryType === 'Complaint' || inquiryType === 'Payment Issue'
        ? 'HIGH'
        : 'NORMAL';

    // Step 1: PERSIST INQUIRY TO DATABASE FIRST (with append-only JSONL fallback if DB insert fails)
    let inquiry: any = null;
    try {
      inquiry = await createInquiryInDb({
        name,
        email: email || null,
        phone,
        inquiryType,
        orderNumber: orderNumber || null,
        subject,
        message,
        priority,
      });
    } catch (dbErr: any) {
      const fallbackRef = `INQ-FB-${Date.now().toString(36).toUpperCase()}`;
      console.error('[ContactFallback] Inquiry DB insert failed; appending to fallback JSONL:', {
        referenceNo: fallbackRef,
        name,
        email,
        phone,
        inquiryType,
        orderNumber,
        subject,
        error: dbErr?.message || String(dbErr),
      });

      const fallbackInquiry: any = {
        id: fallbackRef,
        referenceNo: fallbackRef,
        name,
        email: email || null,
        phone,
        inquiryType,
        orderNumber: orderNumber || null,
        subject,
        message,
        status: 'NEW',
        priority,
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
        console.error('[ContactFallback] Failed to append inquiries-fallback.jsonl:', fileErr);
      }

      if (!savedToFallback) {
        return NextResponse.json(
          {
            success: false,
            error:
              'Unable to save your inquiry right now. Please contact our support team via WhatsApp or telephone.',
          },
          { status: 503 }
        );
      }

      inquiry = fallbackInquiry;
    }



    // Step 2: Push Admin Notification (Non-blocking)
    try {
      await addNotification({
        title: `Inquiry: ${inquiry.inquiryType}`,
        message: `${inquiry.name} (${inquiry.referenceNo}): ${inquiry.subject}`,
        type: 'system',
        link: '/admin/inquiries',
      });
    } catch (notifErr) {
      console.warn('Admin notification failed safely:', notifErr);
    }

    // Step 3: Attempt Email Dispatch (Non-blocking, never fails submission)
    sendInquiryEmails({ inquiry }).catch((err) => {
      console.warn('Email dispatch failed safely:', err);
    });

    // Step 4: Return success with reference number
    return NextResponse.json(
      {
        success: true,
        referenceNumber: inquiry.referenceNo,
        message:
          'Your inquiry has been submitted successfully. Our support team will review your message and get back to you as soon as possible.',
      },
      { status: 201 }
    );
  } catch (err: any) {
    // Critical: Do NOT expose internal database errors or stack traces to customers
    console.error('Unhandled error during customer inquiry submission:', err);
    const isMissingTable =
      err?.code === 'ER_NO_SUCH_TABLE' ||
      err?.errno === 1146 ||
      /doesn't exist/i.test(err?.message || '');
    if (isMissingTable) {
      return NextResponse.json(
        {
          success: false,
          error:
            'Our inquiry form is temporarily unavailable while maintenance completes. Please contact us via WhatsApp or telephone.',
        },
        { status: 503 }
      );
    }
    return NextResponse.json(
      {
        success: false,
        error:
          'An unexpected error occurred while submitting your inquiry. Please try again or reach our support team via telephone or WhatsApp.',
      },
      { status: 500 }
    );
  }
}
