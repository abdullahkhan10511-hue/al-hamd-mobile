import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { NextConfig } from 'next';
import { STOREFRONT_PERMANENT_REDIRECTS, type RedirectRule } from '../../lib/navigation/redirects';
import * as nextConfigModule from '../../next.config';

function resolveNextConfig(mod: { default?: NextConfig } & Partial<NextConfig>): NextConfig {
  return mod.default ?? mod;
}

describe('Permanent redirects for removed and merged pages', () => {
  it('defines permanent redirects in next.config.ts for all removed/merged routes', async () => {
    const nextConfig = resolveNextConfig(nextConfigModule);
    assert.equal(typeof nextConfig.redirects, 'function');
    const redirects = (await nextConfig.redirects!()) as RedirectRule[];

    const expected: Array<{ source: string; destination: string }> = [
      { source: '/track-order', destination: '/contact' },
      { source: '/faq', destination: '/contact' },
      { source: '/about', destination: '/contact' },
      { source: '/shipping-policy', destination: '/shipping-returns' },
      { source: '/refund-policy', destination: '/shipping-returns' },
      { source: '/return-policy', destination: '/shipping-returns' },
    ];

    assert.equal(STOREFRONT_PERMANENT_REDIRECTS.length, expected.length);

    for (const rule of expected) {
      const match = redirects.find((r: RedirectRule) => r.source === rule.source);
      assert.ok(match, `Expected redirect for ${rule.source}`);
      assert.equal(match.destination, rule.destination, `${rule.source} should redirect to ${rule.destination}`);
      assert.equal(match.permanent, true, `${rule.source} redirect must be permanent`);
    }
  });
});
