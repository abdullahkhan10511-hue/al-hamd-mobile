import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { resolveTierUnitPrice } from '../../lib/billing/tierPrice';
import { getModelEffectivePrice, getProductEffectivePrice } from '../../lib/wholesale';

/** Owner decision #13: one price rule shared by billing (server) and cart/checkout/product page (client). */
describe('Tier price rule (owner decision #13)', () => {
  const product: any = { id: 'p', price: 3000, wholesalePrice: 2500, superWholesalePrice: 2400 };
  const max: any = { id: 'm1', name: 'Max', price: 4000, wholesalePrice: 2000, superWholesalePrice: 1800 };
  const pro: any = { id: 'm2', name: 'Pro', price: 3500, wholesalePrice: 0, superWholesalePrice: null };

  it('model price first, then product-level, then retail', () => {
    assert.equal(getModelEffectivePrice(product, max, 'WHOLESALE'), 2000);
    assert.equal(getModelEffectivePrice(product, pro, 'WHOLESALE'), 2500);
    assert.equal(getModelEffectivePrice(product, max, 'SUPER_WHOLESALE'), 1800);
    assert.equal(getModelEffectivePrice(product, pro, 'SUPER_WHOLESALE'), 2400);
    const bare: any = { id: 'b', price: 1000 };
    assert.equal(getModelEffectivePrice(bare, pro, 'WHOLESALE'), 3500, 'no wholesale anywhere → model retail');
    assert.equal(getProductEffectivePrice(bare, 'SUPER_WHOLESALE'), 1000);
  });

  it('retail is unchanged', () => {
    assert.equal(getModelEffectivePrice(product, max, 'RETAIL'), 4000);
    assert.equal(getModelEffectivePrice(product, max, undefined), 4000);
    assert.equal(getProductEffectivePrice(product, 'RETAIL'), 3000);
  });

  it('client helpers equal the billing rule', () => {
    for (const tier of ['RETAIL', 'WHOLESALE', 'SUPER_WHOLESALE'] as const) {
      for (const m of [max, pro]) {
        assert.equal(
          getModelEffectivePrice(product, m, tier),
          resolveTierUnitPrice(tier, {
            retail: m.price,
            productWholesale: product.wholesalePrice,
            productSuperWholesale: product.superWholesalePrice,
            modelWholesale: m.wholesalePrice,
            modelSuperWholesale: m.superWholesalePrice,
          }),
          `${tier} ${m.name}`
        );
      }
    }
  });
});
