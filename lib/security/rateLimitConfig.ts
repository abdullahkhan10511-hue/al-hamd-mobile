function parseLimit(envVal: string | undefined, fallback: number): number {
  const n = Number(envVal);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

/**
 * Central rate-limit configuration. Every limit can be overridden with the env var shown.
 * Public read limits are deliberately generous because Pakistani mobile carriers put many
 * customers behind one shared (CGNAT) IP. Requests with a valid admin session skip the
 * public-API limit and are only subject to the admin API limit.
 */
export function getRateLimitConfig() {
  const env = process.env;
  return {
    // Per IP, per minute
    publicGetPerMin: parseLimit(env.RATE_LIMIT_PUBLIC_GET_PER_MIN, 600),
    adminApiPerMin: parseLimit(env.RATE_LIMIT_ADMIN_API_PER_MIN, 300),
    searchPerMin: parseLimit(env.RATE_LIMIT_SEARCH_PER_MIN, 60),
    // Strict write / auth limits
    ordersPer10Min: parseLimit(env.RATE_LIMIT_ORDERS_PER_10MIN, 5),
    orderPhonePer10Min: parseLimit(env.RATE_LIMIT_ORDER_PHONE_PER_10MIN, 5),
    contactPer10Min: parseLimit(env.RATE_LIMIT_CONTACT_PER_10MIN, 3),
    contactIdPerHour: parseLimit(env.RATE_LIMIT_CONTACT_ID_PER_HOUR, 3),
    customerLoginPer15Min: parseLimit(env.RATE_LIMIT_CUSTOMER_LOGIN_PER_15MIN, 10),
    customerLoginIdPer15Min: parseLimit(env.RATE_LIMIT_CUSTOMER_LOGIN_ID_PER_15MIN, 5),
    customerRegisterPer15Min: parseLimit(env.RATE_LIMIT_CUSTOMER_REGISTER_PER_15MIN, 10),
    forgotPasswordPer15Min: parseLimit(env.RATE_LIMIT_FORGOT_PASSWORD_PER_15MIN, 10),
    resetPasswordGetPerMin: parseLimit(env.RATE_LIMIT_RESET_PASSWORD_GET_PER_MIN, 15),
    resetPasswordPostPerHour: parseLimit(env.RATE_LIMIT_RESET_PASSWORD_POST_PER_HOUR, 10),
    adminLoginPer15Min: parseLimit(env.RATE_LIMIT_ADMIN_LOGIN_PER_15MIN, 20),
    adminLoginEmailPer15Min: parseLimit(env.RATE_LIMIT_ADMIN_LOGIN_EMAIL_PER_15MIN, 5),
    trackOrderPer10Min: parseLimit(env.RATE_LIMIT_TRACK_ORDER_PER_10MIN, 15),
    promoValidatePerMin: parseLimit(env.RATE_LIMIT_PROMO_VALIDATE_PER_MIN, 10),
    promoValidatePerHour: parseLimit(env.RATE_LIMIT_PROMO_VALIDATE_PER_HOUR, 30),
    reviewsPerHour: parseLimit(env.RATE_LIMIT_REVIEWS_PER_HOUR, 10),
    orderQuotePerMin: parseLimit(env.RATE_LIMIT_ORDER_QUOTE_PER_MIN, 120),
    paymentProofUploadsPer10Min: parseLimit(env.RATE_LIMIT_PAYMENT_PROOF_UPLOADS_PER_10MIN, 6),
  };
}
