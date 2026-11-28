import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { formatPrice } from '../../lib/utils';
import {
  resolveCustomerTier,
  getProductEffectivePrice,
  getWholesaleSavings,
  getSuperWholesaleSavings,
} from '../../lib/wholesale';

describe('Pricing & Wholesale Tier Logic', () => {
  it('formatPrice formats PKR currency consistently', () => {
    assert.equal(formatPrice(0), 'Rs. 0');
    assert.match(formatPrice(1500), /1,500/);
  });

  it('resolveCustomerTier distinguishes retail, wholesale, and super wholesale', () => {
    assert.equal(resolveCustomerTier(null), undefined);
    assert.equal(resolveCustomerTier({ customerType: 'WHOLESALE', status: 'active' } as any), 'WHOLESALE');
    assert.equal(resolveCustomerTier({ customerType: 'SUPER_WHOLESALE', status: 'active' } as any), 'SUPER_WHOLESALE');
    assert.equal(resolveCustomerTier({ customerType: 'RETAIL', status: 'active' } as any), 'RETAIL');
  });

  it('getProductEffectivePrice applies tier prices and safe fallbacks', () => {
    const product: any = {
      id: 'p1',
      price: 1000,
      salePrice: 900,
      wholesalePrice: 750,
      superWholesalePrice: 650,
    };
    assert.equal(getProductEffectivePrice(product, 'RETAIL'), 1000);
    assert.equal(getProductEffectivePrice(product, 'WHOLESALE'), 750);
    assert.equal(getProductEffectivePrice(product, 'SUPER_WHOLESALE'), 650);
  });

  it('savings helpers compute non-negative savings breakdown', () => {
    const product: any = { price: 1000, salePrice: 900, wholesalePrice: 750, superWholesalePrice: 650 };
    assert.deepEqual(getWholesaleSavings(product), { hasSavings: true, amount: 250, percentage: 25 });
    assert.deepEqual(getSuperWholesaleSavings(product), {
      hasSavings: true,
      amount: 350,
      percentage: 35,
      wholesaleDiff: 100,
    });
  });
});
