import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { computeNextSequence, formatYearSequence } from '../../lib/db/repositories/orders';
import {
  getPakistanDateKey,
  getPakistanDayRangeUtc,
  getPakistanYear,
  parseDbUtc,
} from '../../lib/time/pakistanTime';

describe('Order sequence allocation', () => {
  it('starts above existing orders when the sequence row is missing', () => {
    // Live DB: ORD-2026-000001 and ORD-2026-000002 exist, no order_sequences row yet
    assert.equal(computeNextSequence(undefined, 2), 3);
    assert.equal(computeNextSequence(null, 0), 1);
  });

  it('never goes below existing data when the stored counter is behind', () => {
    assert.equal(computeNextSequence(1, 2), 3);
    assert.equal(computeNextSequence(0, 7), 8);
  });

  it('keeps counting from the stored counter when it is ahead', () => {
    assert.equal(computeNextSequence(25, 2), 26);
  });

  it('formats ORD/INV numbers with 6-digit padding', () => {
    assert.equal(formatYearSequence('ORD', 2026, 3), 'ORD-2026-000003');
    assert.equal(formatYearSequence('INV', 2026, 1234567), 'INV-2026-1234567');
  });
});

describe('Pakistan time (Asia/Karachi, UTC+5)', () => {
  it('maps a UTC instant late in the evening to the next Pakistan day', () => {
    const at = new Date('2026-12-04T20:30:00Z'); // 01:30 on 5 Dec in Karachi
    assert.equal(getPakistanDateKey(at), '2026-12-05');
    const r = getPakistanDayRangeUtc(at);
    assert.equal(r.pakistanDate, '2026-12-05');
    assert.equal(r.startUtc, '2026-12-04 19:00:00');
    assert.equal(r.endUtc, '2026-12-05 19:00:00');
  });

  it('uses the Pakistan year at the new-year boundary', () => {
    assert.equal(getPakistanYear(new Date('2026-12-31T19:30:00Z')), 2027);
    assert.equal(getPakistanYear(new Date('2026-12-31T18:59:59Z')), 2026);
  });

  it('parses DB UTC strings as UTC (not browser local time)', () => {
    assert.equal(parseDbUtc('2026-12-04 19:00:00')?.toISOString(), '2026-12-04T19:00:00.000Z');
    assert.equal(parseDbUtc('2026-12-04T19:00:00.000Z')?.toISOString(), '2026-12-04T19:00:00.000Z');
    assert.equal(parseDbUtc('2026-12-05T00:00:00+05:00')?.toISOString(), '2026-12-04T19:00:00.000Z');
    assert.equal(parseDbUtc('garbage'), null);
  });
});
