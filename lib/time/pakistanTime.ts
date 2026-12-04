/**
 * Pakistan business-day helpers (Asia/Karachi = UTC+05:00, no daylight saving time).
 *
 * The database stores `created_at` in UTC (NOW() = UTC_TIMESTAMP() on the live server).
 * "Today", daily sales and chart buckets must follow the Pakistan calendar day, so we
 * compute the Pakistan day boundaries here, convert them to UTC, and query
 * `created_at >= startUtc AND created_at < endUtc`. Stored data is never changed.
 *
 * Safe to import from both server and client code (no Node APIs).
 */

export const PAKISTAN_UTC_OFFSET_MS = 5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const pad = (n: number) => String(n).padStart(2, '0');

/** Formats a Date as a UTC SQL DATETIME string: `YYYY-MM-DD HH:MM:SS`. */
export function toUtcSqlDateTime(date: Date): string {
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ${pad(
    date.getUTCHours()
  )}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}`;
}

/**
 * Parses a DB timestamp as UTC. Accepts `YYYY-MM-DD HH:MM:SS` (mysql2 dateStrings, stored in UTC),
 * ISO strings with or without `Z`/offset, and Date objects. Returns null for invalid input.
 */
export function parseDbUtc(value: unknown): Date | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value !== 'string' || !value.trim()) return null;
  const s = value.trim();
  const hasZone = /([zZ]|[+-]\d{2}:?\d{2})$/.test(s);
  const iso = s.includes('T') ? s : s.replace(' ', 'T');
  const d = new Date(hasZone ? iso : `${iso}${/T/.test(iso) ? '' : 'T00:00:00'}Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Pakistan calendar date (`YYYY-MM-DD`) for an instant. */
export function getPakistanDateKey(instant: Date = new Date()): string {
  const pk = new Date(instant.getTime() + PAKISTAN_UTC_OFFSET_MS);
  return `${pk.getUTCFullYear()}-${pad(pk.getUTCMonth() + 1)}-${pad(pk.getUTCDate())}`;
}

/** Pakistan calendar year for an instant (used for ORD-/INV- yearly numbering). */
export function getPakistanYear(instant: Date = new Date()): number {
  return new Date(instant.getTime() + PAKISTAN_UTC_OFFSET_MS).getUTCFullYear();
}

/** UTC instant of 00:00 Pakistan time on the Pakistan day containing `instant`, shifted by `dayOffset` days. */
export function getPakistanDayStart(instant: Date = new Date(), dayOffset = 0): Date {
  const [y, m, d] = getPakistanDateKey(instant).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + dayOffset) - PAKISTAN_UTC_OFFSET_MS);
}

/** Half-open UTC window [startUtc, endUtc) covering one Pakistan calendar day. */
export function getPakistanDayRangeUtc(
  instant: Date = new Date(),
  dayOffset = 0
): { pakistanDate: string; start: Date; end: Date; startUtc: string; endUtc: string } {
  const start = getPakistanDayStart(instant, dayOffset);
  const end = new Date(start.getTime() + DAY_MS);
  return {
    pakistanDate: getPakistanDateKey(start),
    start,
    end,
    startUtc: toUtcSqlDateTime(start),
    endUtc: toUtcSqlDateTime(end),
  };
}

/** UTC instant of 00:00 Pakistan time on the 1st of the current Pakistan month / 1 Jan of the current Pakistan year. */
export function getPakistanMonthStart(instant: Date = new Date()): Date {
  const [y, m] = getPakistanDateKey(instant).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1) - PAKISTAN_UTC_OFFSET_MS);
}

export function getPakistanYearStart(instant: Date = new Date()): Date {
  return new Date(Date.UTC(getPakistanYear(instant), 0, 1) - PAKISTAN_UTC_OFFSET_MS);
}
