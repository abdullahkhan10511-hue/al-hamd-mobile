import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizePakistaniWhatsApp,
  validateWholesaleInquiry,
  resolveShopWhatsAppNumber,
  buildWholesaleWhatsAppUrl,
  WHOLESALE_FIELD_LIMITS,
} from '../../lib/validation/wholesaleInquiry';

describe('Wholesale Inquiry Validation & WhatsApp URL', () => {
  it('accepts valid Pakistani mobile WhatsApp formats and normalizes to 923XXXXXXXXX', () => {
    assert.equal(normalizePakistaniWhatsApp('03001234567'), '923001234567');
    assert.equal(normalizePakistaniWhatsApp('0343-2200995'), '923432200995');
    assert.equal(normalizePakistaniWhatsApp('+92 300 1234567'), '923001234567');
    assert.equal(normalizePakistaniWhatsApp('923211234567'), '923211234567');
    assert.equal(normalizePakistaniWhatsApp('00923331234567'), '923331234567');
  });

  it('rejects invalid WhatsApp numbers (wrong prefix, landline, wrong length, letters)', () => {
    assert.equal(normalizePakistaniWhatsApp(''), null);
    assert.equal(normalizePakistaniWhatsApp('0300123456'), null); // 10 digits
    assert.equal(normalizePakistaniWhatsApp('030012345678'), null); // 12 digits starting with 03
    assert.equal(normalizePakistaniWhatsApp('04235761234'), null); // landline, not 03xx
    assert.equal(normalizePakistaniWhatsApp('+14155551234'), null); // non-PK
    assert.equal(normalizePakistaniWhatsApp('0300abc4567'), null); // letters
  });

  it('validates all 4 required fields and enforces length limits', () => {
    const valid = validateWholesaleInquiry({
      name: 'Muhammad Ali',
      shopName: 'Ali Mobile Center',
      city: 'Mandi Bahauddin',
      whatsapp: '0300-1234567',
    });
    assert.equal(valid.ok, true);
    assert.equal(valid.data?.whatsappNormalized, '923001234567');

    const tooShort = validateWholesaleInquiry({
      name: 'A',
      shopName: 'S',
      city: 'C',
      whatsapp: '123',
    });
    assert.equal(tooShort.ok, false);
    assert.ok(tooShort.fieldErrors?.name);
    assert.ok(tooShort.fieldErrors?.shopName);
    assert.ok(tooShort.fieldErrors?.city);
    assert.ok(tooShort.fieldErrors?.whatsapp);

    const tooLong = validateWholesaleInquiry({
      name: 'A'.repeat(WHOLESALE_FIELD_LIMITS.name.max + 1),
      shopName: 'B'.repeat(WHOLESALE_FIELD_LIMITS.shopName.max + 1),
      city: 'C'.repeat(WHOLESALE_FIELD_LIMITS.city.max + 1),
      whatsapp: '03001234567',
    });
    assert.equal(tooLong.ok, false);
    assert.ok(tooLong.fieldErrors?.name);
    assert.ok(tooLong.fieldErrors?.shopName);
    assert.ok(tooLong.fieldErrors?.city);
  });

  it('strips angle brackets during sanitization', () => {
    const res = validateWholesaleInquiry({
      name: '<script>Ali</script>',
      shopName: '<b>Khan</b> Mobiles',
      city: 'Lahore',
      whatsapp: '03001234567',
    });
    assert.equal(res.ok, true);
    assert.ok(!res.data?.name.includes('<'));
    assert.ok(!res.data?.shopName.includes('>'));
  });

  it('resolves shop WhatsApp number from store settings with fallback', () => {
    assert.equal(resolveShopWhatsAppNumber({ whatsapp: '+92 343 2200995' }), '923432200995');
    assert.equal(resolveShopWhatsAppNumber({ phone: '0301-9876543' }), '923019876543');
    assert.equal(resolveShopWhatsAppNumber(null), '923432200995');
  });

  it('builds a properly URL-encoded wa.me link containing all 4 fields', () => {
    const url = buildWholesaleWhatsAppUrl('+92 343 2200995', {
      name: 'Usman & Sons',
      shopName: 'Al-Madina Mobile #1',
      city: 'Mandi Bahauddin',
      whatsapp: '0300-1234567',
    });
    assert.ok(url.startsWith('https://wa.me/923432200995?text='));
    const parsed = new URL(url);
    const decoded = parsed.searchParams.get('text') || '';
    assert.ok(decoded.includes('Name: Usman & Sons'));
    assert.ok(decoded.includes('Shop Name: Al-Madina Mobile #1'));
    assert.ok(decoded.includes('City: Mandi Bahauddin'));
    assert.ok(decoded.includes('WhatsApp: 0300-1234567'));
  });
});

