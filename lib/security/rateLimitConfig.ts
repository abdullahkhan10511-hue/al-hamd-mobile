function parseLimit(envVal: string | undefined, fallback: number): number {
  const n = Number(envVal);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

export function getRateLimitConfig() {
  return {
    publicGetPerMin: parseLimit(process.env.RATE_LIMIT_PUBLIC_GET_PER_MIN, 600),
    adminApiPerMin: parseLimit(process.env.RATE_LIMIT_ADMIN_API_PER_MIN, 300),
    searchPerMin: parseLimit(process.env.RATE_LIMIT_SEARCH_PER_MIN, 60),
    ordersPer10Min: parseLimit(process.env.RATE_LIMIT_ORDERS_PER_10MIN, 5),
    contactPer10Min: parseLimit(process.env.RATE_LIMIT_CONTACT_PER_10MIN, 3),
    customerLoginPer15Min: parseLimit(process.env.RATE_LIMIT_CUSTOMER_LOGIN_PER_15MIN, 10),
    customerRegisterPer15Min: parseLimit(process.env.RATE_LIMIT_CUSTOMER_REGISTER_PER_15MIN, 10),
    forgotPasswordPer15Min: parseLimit(process.env.RATE_LIMIT_FORGOT_PASSWORD_PER_15MIN, 10),
    adminLoginPer15Min: parseLimit(process.env.RATE_LIMIT_ADMIN_LOGIN_PER_15MIN, 20),
  };
}

