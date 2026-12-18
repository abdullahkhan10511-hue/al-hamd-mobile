export const WHOLESALE_FIELD_LIMITS = {
  name: { min: 2, max: 100 },
  shopName: { min: 2, max: 120 },
  city: { min: 2, max: 80 },
  whatsapp: { min: 10, max: 25 },
} as const;

export const FALLBACK_SHOP_WHATSAPP = '923432200995';

export interface WholesaleInquiryInput {
  name: string;
  shopName: string;
  city: string;
  whatsapp: string;
}

export interface SanitizedWholesaleInquiry extends WholesaleInquiryInput {
  whatsappNormalized: string;
}

export interface WholesaleValidationResult {
  ok: boolean;
  data?: SanitizedWholesaleInquiry;
  error?: string;
  fieldErrors?: Partial<Record<keyof WholesaleInquiryInput, string>>;
}

function sanitizeText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[<>]/g, '').replace(/\s+/g, ' ').trim();
}

/**
 * Validates and normalizes a Pakistani mobile/WhatsApp number to 923XXXXXXXXX (12 digits).
 * Accepts: 03XXXXXXXXX, +923XXXXXXXXX, 923XXXXXXXXX, 00923XXXXXXXXX (with optional spaces/dashes/parens).
 */
export function normalizePakistaniWhatsApp(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > WHOLESALE_FIELD_LIMITS.whatsapp.max) return null;

  // Reject letters or unexpected characters
  if (/[^0-9+\-\s().]/.test(trimmed)) return null;

  const digits = trimmed.replace(/\D/g, '');

  if (/^03\d{9}$/.test(digits)) {
    return `92${digits.slice(1)}`;
  }
  if (/^923\d{9}$/.test(digits)) {
    return digits;
  }
  if (/^00923\d{9}$/.test(digits)) {
    return digits.slice(2);
  }
  return null;
}

export function validateWholesaleInquiry(raw: Record<string, unknown>): WholesaleValidationResult {
  const name = sanitizeText(raw?.name);
  const shopName = sanitizeText(raw?.shopName);
  const city = sanitizeText(raw?.city);
  const whatsappRaw = typeof raw?.whatsapp === 'string' ? raw.whatsapp.trim() : '';

  const fieldErrors: Partial<Record<keyof WholesaleInquiryInput, string>> = {};

  if (!name || name.length < WHOLESALE_FIELD_LIMITS.name.min) {
    fieldErrors.name = `Please enter your name (at least ${WHOLESALE_FIELD_LIMITS.name.min} characters).`;
  } else if (name.length > WHOLESALE_FIELD_LIMITS.name.max) {
    fieldErrors.name = `Name cannot exceed ${WHOLESALE_FIELD_LIMITS.name.max} characters.`;
  }

  if (!shopName || shopName.length < WHOLESALE_FIELD_LIMITS.shopName.min) {
    fieldErrors.shopName = `Please enter your shop name (at least ${WHOLESALE_FIELD_LIMITS.shopName.min} characters).`;
  } else if (shopName.length > WHOLESALE_FIELD_LIMITS.shopName.max) {
    fieldErrors.shopName = `Shop name cannot exceed ${WHOLESALE_FIELD_LIMITS.shopName.max} characters.`;
  }

  if (!city || city.length < WHOLESALE_FIELD_LIMITS.city.min) {
    fieldErrors.city = `Please enter your city (at least ${WHOLESALE_FIELD_LIMITS.city.min} characters).`;
  } else if (city.length > WHOLESALE_FIELD_LIMITS.city.max) {
    fieldErrors.city = `City cannot exceed ${WHOLESALE_FIELD_LIMITS.city.max} characters.`;
  }

  const whatsappNormalized = normalizePakistaniWhatsApp(whatsappRaw);
  if (!whatsappNormalized) {
    fieldErrors.whatsapp =
      'Please enter a valid Pakistani WhatsApp number (e.g. 0300-1234567 or +923001234567).';
  }

  const firstError = Object.values(fieldErrors)[0];
  if (firstError || !whatsappNormalized) {
    return {
      ok: false,
      error: firstError || 'Please check the form fields.',
      fieldErrors,
    };
  }

  return {
    ok: true,
    data: {
      name,
      shopName,
      city,
      whatsapp: whatsappRaw,
      whatsappNormalized,
    },
  };
}

/**
 * Resolves the shop's WhatsApp number from admin store settings into digits-only format for wa.me.
 */
export function resolveShopWhatsAppNumber(
  settings?: { whatsapp?: string; phone?: string } | null
): string {
  const candidates = [settings?.whatsapp, settings?.phone];
  for (const candidate of candidates) {
    if (!candidate || typeof candidate !== 'string') continue;
    const pk = normalizePakistaniWhatsApp(candidate);
    if (pk) return pk;
    const digits = candidate.replace(/\D/g, '');
    if (digits.length >= 10 && digits.length <= 15) return digits;
  }
  return FALLBACK_SHOP_WHATSAPP;
}

/**
 * Builds a wa.me URL with a properly URL-encoded pre-filled message containing all 4 wholesale fields.
 */
export function buildWholesaleWhatsAppUrl(
  shopWhatsAppNumber: string,
  fields: WholesaleInquiryInput
): string {
  const cleanShopNumber =
    normalizePakistaniWhatsApp(shopWhatsAppNumber) ||
    String(shopWhatsAppNumber || '').replace(/\D/g, '') ||
    FALLBACK_SHOP_WHATSAPP;

  const message = [
    'Assalam o Alaikum! I am a shopkeeper interested in wholesale rates and a wholesale login.',
    `Name: ${fields.name.trim()}`,
    `Shop Name: ${fields.shopName.trim()}`,
    `City: ${fields.city.trim()}`,
    `WhatsApp: ${fields.whatsapp.trim()}`,
  ].join('\n');

  return `https://wa.me/${cleanShopNumber}?text=${encodeURIComponent(message)}`;
}

