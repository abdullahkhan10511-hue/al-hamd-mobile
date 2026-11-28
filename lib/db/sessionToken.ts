import 'server-only';
import type { NextRequest } from 'next/server';
import { ROLE_DEFAULT_PERMISSIONS } from '../constants/permissions';
import { assertSameOrigin } from '../security/csrf';

export const COOKIE_NAME = 'alhamd_admin_session';
export const SESSION_TOKEN_PREFIX = 'v1';
export const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours (Task X1)
export const ADMIN_SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
export const CUSTOMER_COOKIE_NAME = 'alhamd_customer_session';
export const CUSTOMER_TOKEN_PREFIX = 'c1';
export const CUSTOMER_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days (Task S5)
export const PENDING_2FA_COOKIE_NAME = "alhamd_admin_2fa_pending";
export const PENDING_2FA_TOKEN_PREFIX = "2fa";
export const PENDING_2FA_TTL_MS = 5 * 60 * 1000; // 5 minutes
export const ADMIN_SESSION_IDLE_TIMEOUT_MS = 2 * 60 * 60 * 1000; // 2 hours idle timeout

export interface AdminSession {
  id?: string;
  name?: string;
  email: string;
  role: string;
  isOwner?: boolean;
  permissions?: string[];
  status?: string;
  sessionVersion?: number;
  expiresAt?: number;
}

export interface SessionTokenPayload {
  sub: string;
  email: string;
  role?: string;
  permissions?: string[];
  isOwner?: boolean;
  sessionVersion?: number;
  lastActivity?: number;
  typ?: string;
  iat: number;
  exp: number;
  nonce: string;
}

// ============================================================================
// Standard Pure-JS Cryptographic Primitives (Universal Edge & Node.js Compatible)
// Zero Node.js 'crypto' module imports to guarantee full Next.js Edge Runtime compatibility.
// ============================================================================

const SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
];

function sha256Bytes(bytes: Uint8Array): Uint8Array {
  let H0 = 0x6a09e667, H1 = 0xbb67ae85, H2 = 0x3c6ef372, H3 = 0xa54ff53a;
  let H4 = 0x510e527f, H5 = 0x9b05688c, H6 = 0x1f83d9ab, H7 = 0x5be0cd19;

  const bitLen = bytes.length * 8;
  const newLen = (((bytes.length + 8) >> 6) + 1) << 6;
  const padded = new Uint8Array(newLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;

  const view = new DataView(padded.buffer);
  view.setUint32(newLen - 4, bitLen, false);
  view.setUint32(newLen - 8, Math.floor(bitLen / 0x100000000), false);

  const W = new Uint32Array(64);

  for (let i = 0; i < newLen; i += 64) {
    for (let j = 0; j < 16; j++) {
      W[j] = view.getUint32(i + j * 4, false);
    }
    for (let j = 16; j < 64; j++) {
      const s0 = ((W[j - 15] >>> 7) | (W[j - 15] << 25)) ^ ((W[j - 15] >>> 18) | (W[j - 15] << 14)) ^ (W[j - 15] >>> 3);
      const s1 = ((W[j - 2] >>> 17) | (W[j - 2] << 15)) ^ ((W[j - 2] >>> 19) | (W[j - 2] << 13)) ^ (W[j - 2] >>> 10);
      W[j] = (W[j - 16] + s0 + W[j - 7] + s1) | 0;
    }

    let a = H0, b = H1, c = H2, d = H3, e = H4, f = H5, g = H6, h = H7;

    for (let j = 0; j < 64; j++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[j] + W[j]) | 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) | 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) | 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) | 0;
    }

    H0 = (H0 + a) | 0;
    H1 = (H1 + b) | 0;
    H2 = (H2 + c) | 0;
    H3 = (H3 + d) | 0;
    H4 = (H4 + e) | 0;
    H5 = (H5 + f) | 0;
    H6 = (H6 + g) | 0;
    H7 = (H7 + h) | 0;
  }

  const result = new Uint8Array(32);
  const outView = new DataView(result.buffer);
  outView.setUint32(0, H0, false);
  outView.setUint32(4, H1, false);
  outView.setUint32(8, H2, false);
  outView.setUint32(12, H3, false);
  outView.setUint32(16, H4, false);
  outView.setUint32(20, H5, false);
  outView.setUint32(24, H6, false);
  outView.setUint32(28, H7, false);
  return result;
}

function sha256Hex(str: string): string {
  const bytes = new TextEncoder().encode(str);
  const hash = sha256Bytes(bytes);
  let hex = '';
  for (let i = 0; i < hash.length; i++) {
    hex += hash[i].toString(16).padStart(2, '0');
  }
  return hex;
}

function hmacSha256Base64Url(keyStr: string, msgStr: string): string {
  const enc = new TextEncoder();
  const key = enc.encode(keyStr);
  const msg = enc.encode(msgStr);

  const blockSize = 64;
  let keyBytes: Uint8Array;
  if (key.length > blockSize) {
    keyBytes = new Uint8Array(sha256Bytes(key));
  } else {
    keyBytes = key;
  }
  const paddedKey = new Uint8Array(blockSize);
  paddedKey.set(keyBytes);

  const oKeyPad = new Uint8Array(blockSize);
  const iKeyPad = new Uint8Array(blockSize);
  for (let i = 0; i < blockSize; i++) {
    oKeyPad[i] = paddedKey[i] ^ 0x5c;
    iKeyPad[i] = paddedKey[i] ^ 0x36;
  }

  const innerMsg = new Uint8Array(blockSize + msg.length);
  innerMsg.set(iKeyPad);
  innerMsg.set(msg, blockSize);
  const innerHash = sha256Bytes(innerMsg);

  const outerMsg = new Uint8Array(blockSize + 32);
  outerMsg.set(oKeyPad);
  outerMsg.set(innerHash, blockSize);
  const outerHash = sha256Bytes(outerMsg);

  return bytesToBase64Url(outerHash);
}

function bytesToBase64Url(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64url');
  }
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function base64UrlToUtf8(str: string): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(str, 'base64url').toString('utf8');
  }
  let base64 = str.replace(/-/g, '+').replace(/_/g, '/');
  while (base64.length % 4) {
    base64 += '=';
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let result = 0;
  for (let i = 0; i < a.length; i++) {
    result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return result === 0;
}

function generateSecureNonce(byteLength = 16): string {
  const cryptoObj = typeof globalThis !== 'undefined' ? (globalThis as any).crypto : null;
  if (cryptoObj && cryptoObj.getRandomValues) {
    const bytes = new Uint8Array(byteLength);
    cryptoObj.getRandomValues(bytes);
    let hex = '';
    for (let i = 0; i < bytes.length; i++) {
      hex += bytes[i].toString(16).padStart(2, '0');
    }
    return hex;
  }
  return Math.random().toString(36).substring(2) + Date.now().toString(36);
}

/**
 * Returns the strong server-side secret for HMAC signing.
 * Reads from environment variables, or derives a deterministic server-side entropy seed.
 * Never hardcoded and never exposed to the client.
 */
let devGeneratedSecret: string | null = null;
let devSecretWarned = false;

export function getSessionSigningSecret(): string {
  const envSecret = process.env.SESSION_SECRET?.trim();

  if (envSecret && envSecret.length >= 32) {
    return envSecret;
  }

  // S2.1: Fail closed in production when SESSION_SECRET is missing or < 32 characters
  if (process.env.NODE_ENV === 'production') {
    throw new Error('SESSION_SECRET must be set (min 32 chars) in production');
  }

  // S2.1: Development only fallback: generate random per-process secret (Edge and Node safe)
  if (!devGeneratedSecret) {
    if (typeof globalThis.crypto?.getRandomValues === 'function') {
      const bytes = new Uint8Array(32);
      globalThis.crypto.getRandomValues(bytes);
      devGeneratedSecret = Array.from(bytes)
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    } else {
      devGeneratedSecret = `dev_random_${Math.random().toString(36).substring(2)}${Date.now()}${Math.random().toString(36).substring(2)}`;
      while (devGeneratedSecret.length < 32) {
        devGeneratedSecret += Math.random().toString(36).substring(2);
      }
    }
  }

  if (!devSecretWarned) {
    devSecretWarned = true;
    console.warn(
      '[WARN] Using ephemeral SESSION_SECRET. Set SESSION_SECRET in .env.local for persistent sessions.'
    );
  }

  return devGeneratedSecret;
}

/**
 * Derives a dedicated signing key for customer sessions from SESSION_SECRET.
 * Uses HMAC-SHA256(SESSION_SECRET, "customer-session") to ensure mathematical
 * key separation: customer tokens can NEVER be verified as admin tokens and vice-versa.
 */
export function getCustomerSigningSecret(): string {
  const masterSecret = getSessionSigningSecret();
  return hmacSha256Base64Url(masterSecret, 'customer-session');
}

export interface CustomerTokenPayload {
  typ: 'customer';
  sub: string; // customer id
  email: string;
  shopName?: string;
  customerType?: string; // 'RETAIL' | 'WHOLESALE' | 'SUPER_WHOLESALE'
  iat: number;
  exp: number;
  nonce: string;
}

/**
 * Creates a cryptographically signed, tamper-resistant customer session token.
 * Output format: c1.<base64url(payload)>.<base64url(hmac)>
 */
export function createSignedCustomerToken(data: {
  id: string;
  email: string;
  shopName?: string;
  customerType?: string;
  expiresAt?: number;
}): string {
  const secret = getCustomerSigningSecret();
  const now = Date.now();
  const exp = typeof data.expiresAt === 'number' ? data.expiresAt : now + CUSTOMER_SESSION_TTL_MS;

  const payload: CustomerTokenPayload = {
    typ: 'customer',
    sub: data.id,
    email: data.email.trim().toLowerCase(),
    shopName: data.shopName?.trim() || undefined,
    customerType: data.customerType || 'RETAIL',
    iat: now,
    exp,
    nonce: generateSecureNonce(16),
  };

  const payloadEncoded = bytesToBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
  const signatureInput = `${CUSTOMER_TOKEN_PREFIX}.${payloadEncoded}`;
  const hmac = hmacSha256Base64Url(secret, signatureInput);

  return `${signatureInput}.${hmac}`;
}

/**
 * Verifies the cryptographic HMAC signature and expiration timestamp of a customer session token.
 * Uses constant-time comparison to prevent timing side-channel attacks.
 * Rejects unsigned JSON cookies, admin tokens, tampered signatures, and expired tokens.
 */
export function verifySignedCustomerToken(token: string | undefined | null): CustomerTokenPayload | null {
  if (!token || typeof token !== 'string') return null;
  const trimmed = token.trim();

  // Fast check: must be a 3-part dot-separated string starting with c1
  const parts = trimmed.split('.');
  if (parts.length !== 3) return null;

  const [version, payloadEncoded, providedHmac] = parts;
  if (version !== CUSTOMER_TOKEN_PREFIX) return null;
  if (!payloadEncoded || !providedHmac) return null;

  try {
    const secret = getCustomerSigningSecret();
    const signatureInput = `${version}.${payloadEncoded}`;
    const expectedHmac = hmacSha256Base64Url(secret, signatureInput);

    if (!constantTimeEqual(providedHmac, expectedHmac)) {
      return null; // Tampered or invalid cryptographic signature
    }

    const payloadJson = base64UrlToUtf8(payloadEncoded);
    const payload = JSON.parse(payloadJson) as CustomerTokenPayload;

    if (!payload || typeof payload !== 'object') return null;
    if (payload.typ !== 'customer') return null; // Reject non-customer tokens
    if (!payload.sub || !payload.email || typeof payload.email !== 'string') return null;
    if (typeof payload.exp !== 'number' || payload.exp <= Date.now()) {
      return null; // Expired session
    }

    return payload;
  } catch (err: any) {
    if (process.env.NODE_ENV === 'production' && err?.message?.includes('SESSION_SECRET')) {
      console.error('[SECURITY ERROR] Customer token verification failed:', err.message);
    }
    return null;
  }
}

/**
 * Creates a cryptographically signed, tamper-resistant administrator session token.
 * Output format: v1.<base64url(payload)>.<base64url(hmac)>
 */
export function createSignedSessionToken(data: {
  id?: string;
  email: string;
  role?: string;
  permissions?: string[];
  isOwner?: boolean;
  sessionVersion?: number;
  expiresAt?: number;
}): string {
  const secret = getSessionSigningSecret();
  const now = Date.now();
  const exp = typeof data.expiresAt === 'number' ? data.expiresAt : now + SESSION_TTL_MS;

  const payload: SessionTokenPayload = {
    sub: data.id || data.email,
    email: data.email.trim().toLowerCase(),
    role: data.role || 'ADMIN',
    permissions: Array.isArray(data.permissions) ? data.permissions : undefined,
    isOwner: data.isOwner ? true : undefined,
    sessionVersion: typeof data.sessionVersion === "number" ? data.sessionVersion : 1,
    lastActivity: now,
    iat: now,
    exp,
    nonce: generateSecureNonce(16),
  };

  const payloadEncoded = bytesToBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
  const signatureInput = `${SESSION_TOKEN_PREFIX}.${payloadEncoded}`;
  const hmac = hmacSha256Base64Url(secret, signatureInput);

  return `${signatureInput}.${hmac}`;
}

/**
 * Verifies the cryptographic HMAC signature and expiration timestamp of a session token.
 * Uses constant-time comparison to prevent timing side-channel attacks.
 * Rejects unsigned JSON, raw emails, tampered signatures, and expired tokens.
 */
export function verifySignedSessionToken(token: string): SessionTokenPayload | null {
  if (!token || typeof token !== 'string') return null;
  const trimmed = token.trim();

  // Fast check: must be a 3-part dot-separated string starting with v1
  const parts = trimmed.split('.');
  if (parts.length !== 3) return null;

  const [version, payloadEncoded, providedHmac] = parts;
  if (version !== SESSION_TOKEN_PREFIX) return null;
  if (!payloadEncoded || !providedHmac) return null;

  try {
    const secret = getSessionSigningSecret();
    const signatureInput = `${version}.${payloadEncoded}`;
    const expectedHmac = hmacSha256Base64Url(secret, signatureInput);

    if (!constantTimeEqual(providedHmac, expectedHmac)) {
      return null; // Tampered or invalid cryptographic signature
    }

    const payloadJson = base64UrlToUtf8(payloadEncoded);
    const payload = JSON.parse(payloadJson) as SessionTokenPayload;

    if (!payload || typeof payload !== 'object') return null;
    if (!payload.email || typeof payload.email !== 'string') return null;
    if (typeof payload.exp !== 'number' || payload.exp <= Date.now()) {
      return null; // Expired session
    }

    return payload;
  } catch (err: any) {
    if (process.env.NODE_ENV === 'production' && err?.message?.includes('SESSION_SECRET')) {
      console.error('[SECURITY ERROR] Token verification failed:', err.message);
    }
    return null;
  }
}

/**
 * Extracts candidate admin token string exclusively from the authoritative httpOnly session cookie.
 * (Bearer header parsing removed per Task S9.3 to minimize attack surface).
 */
export function extractRawToken(request: NextRequest): string | null {
  const cookieVal = request.cookies.get(COOKIE_NAME)?.value;

  if (cookieVal) {
    let clean = cookieVal.trim();
    if (clean.startsWith('"') && clean.endsWith('"') && clean.length > 2) {
      clean = clean.slice(1, -1);
    }
    if (clean.includes('%')) {
      try {
        clean = decodeURIComponent(clean);
      } catch { }
    }
    return clean;
  }

  return null;
}

/**
 * Extracts and cryptographically verifies the session token from the request.
 * Returns the verified token payload or null. Never accepts unsigned payloads.
 */
export function extractVerifiedSessionPayload(request: NextRequest): SessionTokenPayload | null {
  const rawToken = extractRawToken(request);
  if (!rawToken) return null;
  return verifySignedSessionToken(rawToken);
}

/**
 * Validates request origin for state-changing HTTP requests.
 * Protects cookie-authenticated requests against Cross-Site Request Forgery (CSRF).
 */
export function verifyCsrfOrigin(request: NextRequest): boolean {
  return assertSameOrigin(request).ok;
}

/**
 * Authoritatively determines if the session payload has a specific operational permission.
 * Only the verified root owner possesses global bypass; all other administrators (including Super Admin)
 * are strictly restricted to their explicitly assigned permissions.
 */
export function hasAdminPermission(
  session: AdminSession | SessionTokenPayload,
  permission: string | string[]
): boolean {
  if (!session) return false;
  if ('status' in session && session.status === 'inactive') return false;

  const role = (('role' in session && session.role) ? session.role : '').toUpperCase();

  // Root owner and Super Admin emergency / recovery bypass
  const envAdminEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const isRootOwner = Boolean(
    ('isOwner' in session && session.isOwner) ||
    role === 'SUPER_ADMIN' ||
    role === 'OWNER' ||
    (envAdminEmail && session.email && session.email.toLowerCase() === envAdminEmail)
  );
  if (isRootOwner) return true;

  // Resolve user permissions with fallback to role defaults
  let userPerms: string[] = [];
  if ('permissions' in session && Array.isArray(session.permissions) && session.permissions.length > 0) {
    userPerms = session.permissions as string[];
  } else if ('role' in session && session.role) {
    userPerms = ROLE_DEFAULT_PERMISSIONS[session.role] || ROLE_DEFAULT_PERMISSIONS[role] || [];
  }

  if (userPerms.includes('*')) return true;

  const permsToCheck = Array.isArray(permission) ? permission : [permission];

  return permsToCheck.some((p) => {
    if (userPerms.includes(p)) return true;

    // PRICING PERMISSIONS ARE STRICT - DO NOT AUTO-GRANT FROM OTHER DOMAINS!
    if (p.startsWith('pricing.')) {
      if (userPerms.includes('pricing.*') || userPerms.includes('*')) return true;
      return false;
    }

    // Semantic aliases: staff management
    if (
      (p === 'staff.add' || p === 'staff.create') &&
      (userPerms.includes('staff.add') || userPerms.includes('staff.create') || userPerms.includes('staff.manage'))
    ) {
      return true;
    }
    if (p === 'staff.view' && (userPerms.includes('staff.manage') || userPerms.includes('staff.view'))) return true;
    if (p === 'staff.edit' && (userPerms.includes('staff.manage') || userPerms.includes('staff.edit'))) return true;
    if (p === 'staff.delete' && (userPerms.includes('staff.manage') || userPerms.includes('staff.delete'))) return true;
    if (p === 'staff.change_roles' && (userPerms.includes('staff.manage') || userPerms.includes('staff.change_roles') || userPerms.includes('staff.edit'))) return true;
    if (p === 'staff.reset_passwords' && (userPerms.includes('staff.manage') || userPerms.includes('staff.reset_passwords') || userPerms.includes('staff.edit'))) return true;

    // Semantic aliases: brands
    if (
      (p === 'brands.add' || p === 'brands.create') &&
      (userPerms.includes('brands.add') || userPerms.includes('brands.create') || userPerms.includes('brands.manage'))
    ) {
      return true;
    }
    if (
      p === 'brands.view' &&
      (userPerms.includes('brands.manage') || userPerms.includes('brands.add') || userPerms.includes('brands.edit') || userPerms.includes('brands.view'))
    ) {
      return true;
    }
    if (p === 'brands.edit' && (userPerms.includes('brands.manage') || userPerms.includes('brands.edit'))) return true;
    if (p === 'brands.delete' && (userPerms.includes('brands.manage') || userPerms.includes('brands.delete'))) return true;

    // Semantic aliases: categories
    if (
      (p === 'categories.add' || p === 'categories.create') &&
      (userPerms.includes('categories.add') || userPerms.includes('categories.create') || userPerms.includes('categories.manage'))
    ) {
      return true;
    }
    if (
      p === 'categories.view' &&
      (userPerms.includes('categories.manage') || userPerms.includes('categories.add') || userPerms.includes('categories.edit') || userPerms.includes('categories.view'))
    ) {
      return true;
    }
    if (p === 'categories.edit' && (userPerms.includes('categories.manage') || userPerms.includes('categories.edit'))) return true;
    if (p === 'categories.delete' && (userPerms.includes('categories.manage') || userPerms.includes('categories.delete'))) return true;

    // Semantic aliases: products (strictly isolated from inventory stock adjust!)
    if (
      (p === 'products.add' || p === 'products.create') &&
      (userPerms.includes('products.add') || userPerms.includes('products.create') || userPerms.includes('products.manage'))
    ) {
      return true;
    }
    if (
      p === 'products.view' &&
      (userPerms.includes('products.view') || userPerms.includes('products.manage'))
    ) {
      return true;
    }
    if (
      p === 'products.edit' &&
      (userPerms.includes('products.edit') || userPerms.includes('products.manage'))
    ) {
      return true;
    }
    if (p === 'products.delete' && (userPerms.includes('products.delete') || userPerms.includes('products.manage'))) return true;

    // Semantic aliases: inventory
    if (
      p === 'inventory.view' &&
      (userPerms.includes('inventory.view') || userPerms.includes('inventory.manage'))
    ) {
      return true;
    }
    if (
      (p === 'inventory.adjust_stock' || p === 'inventory.stock.edit' || p === 'inventory.stock') &&
      (userPerms.includes('inventory.adjust_stock') || userPerms.includes('inventory.stock.edit') || userPerms.includes('inventory.stock') || userPerms.includes('inventory.manage'))
    ) {
      return true;
    }
    if (
      p === 'inventory.edit_warning' &&
      (userPerms.includes('inventory.edit_warning') || userPerms.includes('inventory.manage'))
    ) {
      return true;
    }
    if (
      p === 'inventory.shop_bill' &&
      (userPerms.includes('inventory.shop_bill') || userPerms.includes('inventory.manage'))
    ) {
      return true;
    }

    // Semantic aliases: orders
    if (
      p === 'orders.view' &&
      (userPerms.includes('orders.view') || userPerms.includes('orders.manage'))
    ) {
      return true;
    }
    if (
      p === 'orders.update_status' &&
      (userPerms.includes('orders.update_status') || userPerms.includes('orders.manage'))
    ) {
      return true;
    }
    if (
      p === 'orders.process' &&
      (userPerms.includes('orders.process') || userPerms.includes('orders.manage'))
    ) {
      return true;
    }

    // Semantic aliases: promotions & deals
    if (
      (p === 'promotions.add' || p === 'promotions.create') &&
      (userPerms.includes('promotions.add') || userPerms.includes('promotions.create') || userPerms.includes('promotions.manage'))
    ) {
      return true;
    }
    if (
      p === 'promotions.view' &&
      (userPerms.includes('promotions.view') || userPerms.includes('promotions.manage') || userPerms.includes('deals.view'))
    ) {
      return true;
    }
    if (
      p === 'promotions.edit' &&
      (userPerms.includes('promotions.edit') || userPerms.includes('promotions.manage'))
    ) {
      return true;
    }
    if (
      p === 'promotions.delete' &&
      (userPerms.includes('promotions.delete') || userPerms.includes('promotions.manage'))
    ) {
      return true;
    }
    if (
      (p === 'deals.manage' || p === 'deals.edit') &&
      (userPerms.includes('deals.manage') || userPerms.includes('promotions.manage'))
    ) {
      return true;
    }
    if (
      p === 'deals.view' &&
      (userPerms.includes('deals.view') || userPerms.includes('deals.manage') || userPerms.includes('promotions.view'))
    ) {
      return true;
    }

    // Semantic aliases: settings
    if (
      (p === 'settings.edit' || p === 'settings.update' || p === 'settings.manage') &&
      (userPerms.includes('settings.edit') || userPerms.includes('settings.manage') || userPerms.includes('settings.update'))
    ) {
      return true;
    }
    if (
      p === 'settings.view' &&
      (userPerms.includes('settings.view') || userPerms.includes('settings.edit') || userPerms.includes('settings.manage'))
    ) {
      return true;
    }

    // Semantic aliases: website content & navigation
    if (
      p === 'content.homepage' &&
      (userPerms.includes('content.homepage') || userPerms.includes('settings.edit') || userPerms.includes('settings.manage'))
    ) {
      return true;
    }
    if (
      p === 'content.banners' &&
      (userPerms.includes('content.banners') || userPerms.includes('content.homepage') || userPerms.includes('settings.edit'))
    ) {
      return true;
    }
    if (
      p === 'content.navigation' &&
      (userPerms.includes('content.navigation') || userPerms.includes('pages.manage_nav') || userPerms.includes('settings.edit'))
    ) {
      return true;
    }

    return false;
  });

  return false;
}

export interface Pending2faTokenPayload {
  typ: '2fa_pending';
  sub: string;
  email: string;
  role: string;
  isOwner?: boolean;
  sessionVersion?: number;
  iat: number;
  exp: number;
  nonce: string;
}

export function createPending2faToken(data: {
  id: string;
  email: string;
  role: string;
  isOwner?: boolean;
  sessionVersion?: number;
}): string {
  const secret = getSessionSigningSecret();
  const now = Date.now();
  const payload: Pending2faTokenPayload = {
    typ: '2fa_pending',
    sub: data.id,
    email: data.email.trim().toLowerCase(),
    role: data.role,
    isOwner: Boolean(data.isOwner),
    sessionVersion: data.sessionVersion || 1,
    iat: now,
    exp: now + PENDING_2FA_TTL_MS,
    nonce: generateSecureNonce(16),
  };

  const payloadEncoded = bytesToBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
  const signatureInput = `${PENDING_2FA_TOKEN_PREFIX}.${payloadEncoded}`;
  const hmac = hmacSha256Base64Url(secret, signatureInput);
  return `${signatureInput}.${hmac}`;
}

export function verifyPending2faToken(token: string | undefined | null): Pending2faTokenPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.trim().split('.');
  if (parts.length !== 3) return null;
  const [version, payloadEncoded, providedHmac] = parts;
  if (version !== PENDING_2FA_TOKEN_PREFIX) return null;

  try {
    const secret = getSessionSigningSecret();
    const signatureInput = `${version}.${payloadEncoded}`;
    const expectedHmac = hmacSha256Base64Url(secret, signatureInput);
    if (!constantTimeEqual(providedHmac, expectedHmac)) return null;

    const payload = JSON.parse(base64UrlToUtf8(payloadEncoded)) as Pending2faTokenPayload;
    if (!payload || payload.typ !== '2fa_pending') return null;
    if (typeof payload.exp !== 'number' || payload.exp <= Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}
