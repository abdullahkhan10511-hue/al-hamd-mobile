import { parseDbUtc, PAKISTAN_UTC_OFFSET_MS } from '@/lib/time/pakistanTime';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "05 Dec 2026, 3:45 PM" in Pakistan time (UTC+5), same output on server and in every browser. */
export function formatPakistanDateTime(value: unknown, withTime = true): string {
  const d = parseDbUtc(value);
  if (!d) return '—';
  const pk = new Date(d.getTime() + PAKISTAN_UTC_OFFSET_MS);
  const date = `${String(pk.getUTCDate()).padStart(2, '0')} ${MONTHS[pk.getUTCMonth()]} ${pk.getUTCFullYear()}`;
  if (!withTime) return date;
  const h24 = pk.getUTCHours();
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${date}, ${h12}:${String(pk.getUTCMinutes()).padStart(2, '0')} ${h24 < 12 ? 'AM' : 'PM'}`;
}
