import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import nextConfig from '../../next.config';

describe('Permanent redirects for removed and merged pages', () => {
  it('defines permanent redirects in next.config.ts for all removed/merged routes', async () => {
    assert.equal(typeof nextConfig.redirects, 'function');
    const redirects = await nextConfig.redirects!();

    const expected: Array<{ source: string; destination: string }> = [
      { source: '/track-order', destination: '/contact' },
      { source: '/faq', destination: '/contact' },
      { source: '/about', destination: '/contact' },
      { source: '/shipping-policy', destination: '/shipping-returns' },
      { source: '/refund-policy', destination: '/shipping-returns' },
      { source: '/return-policy', destination: '/shipping-returns' },
    ];

    for (const rule of expected) {
      const match = redirects.find((r) => r.source === rule.source);
      assert.ok(match, `Expected redirect for ${rule.source}`);
      assert.equal(match.destination, rule.destination, `${rule.source} should redirect to ${rule.destination}`);
      assert.equal(match.permanent, true, `${rule.source} redirect must be permanent`);
    }
  });
});

