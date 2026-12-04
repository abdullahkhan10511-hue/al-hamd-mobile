import { NextRequest, NextResponse } from 'next/server';

const MAX_KEYS = 50_000;
const slidingWindows = new Map<string, number[]>();
let hasLoggedIpHeader = false;

function evictIfNeeded(now: number) {
  if (slidingWindows.size < MAX_KEYS) return;
  for (const [k, timestamps] of slidingWindows.entries()) {
    if (timestamps.length === 0 || timestamps[timestamps.length - 1] < now - 3600_000) {
      slidingWindows.delete(k);
    }
    if (slidingWindows.size < MAX_KEYS * 0.9) break;
  }
  while (slidingWindows.size >= MAX_KEYS) {
    const oldestKey = slidingWindows.keys().next().value;
    if (!oldestKey) break;
    slidingWindows.delete(oldestKey);
  }
}

/**
 * Extracts real client IP behind Hostinger/Cloudflare CDN without trusting spoofed X-Forwarded-For prefixes.
 * Logs once at startup which header was selected.
 */
export function getRealClientIp(request: NextRequest): string {
  const trustProxy = (process.env.TRUST_PROXY || 'true').toLowerCase().trim() !== 'false';

  if (trustProxy) {
    const cfIp = request.headers.get('cf-connecting-ip')?.trim();
    if (cfIp) {
      if (!hasLoggedIpHeader) {
        hasLoggedIpHeader = true;
        console.info('[RateLimit] Using client IP header: cf-connecting-ip');
      }
      return cfIp;
    }

    const realIp = request.headers.get('x-real-ip')?.trim();
    if (realIp) {
      if (!hasLoggedIpHeader) {
        hasLoggedIpHeader = true;
        console.info('[RateLimit] Using client IP header: x-real-ip');
      }
      return realIp;
    }

    const forwardedFor = request.headers.get('x-forwarded-for');
    if (forwardedFor) {
      const parts = forwardedFor
        .split(',')
        .map((p) => p.trim())
        .filter(Boolean);
      if (parts.length > 0) {
        const hops = Math.max(1, parseInt(process.env.TRUSTED_PROXY_HOPS || '1', 10));
        const index = Math.max(0, parts.length - hops);
        if (!hasLoggedIpHeader) {
          hasLoggedIpHeader = true;
          console.info(`[RateLimit] Using client IP header: x-forwarded-for (right-most hop=${hops})`);
        }
        return parts[index];
      }
    }
  }

  const socketIp =
    (request as any).ip ||
    (request as any).socket?.remoteAddress ||
    'unknown';

  if (!hasLoggedIpHeader) {
    hasLoggedIpHeader = true;
    console.info('[RateLimit] Using socket remote address for client IP');
  }

  return socketIp;
}

/**
 * In-memory LRU sliding-window rate limiter (Edge-compatible, max 50k keys).
 */
export function checkSlidingWindowLimit(
  key: string,
  maxAttempts: number,
  windowMs: number
): { allowed: boolean; remaining: number; retryAfterSeconds: number } {
  const now = Date.now();
  const windowStart = now - windowMs;

  let timestamps = slidingWindows.get(key);
  if (timestamps) {
    // Refresh LRU order
    slidingWindows.delete(key);
    timestamps = timestamps.filter((t) => t > windowStart);
  } else {
    evictIfNeeded(now);
    timestamps = [];
  }

  if (timestamps.length >= maxAttempts) {
    slidingWindows.set(key, timestamps);
    const oldestInWindow = timestamps[0] || now;
    const retryAfterSeconds = Math.max(1, Math.ceil((oldestInWindow + windowMs - now) / 1000));
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds,
    };
  }

  timestamps.push(now);
  slidingWindows.set(key, timestamps);
  return {
    allowed: true,
    remaining: Math.max(0, maxAttempts - timestamps.length),
    retryAfterSeconds: 0,
  };
}

export function createSlidingRateLimitResponse(
  retryAfterSeconds: number,
  message = 'Too many requests, please wait a moment.'
): NextResponse {
  return NextResponse.json(
    {
      success: false,
      error: message,
      retryAfter: retryAfterSeconds,
    },
    {
      status: 429,
      headers: {
        'Retry-After': String(retryAfterSeconds),
        'Cache-Control': 'no-store',
      },
    }
  );
}

