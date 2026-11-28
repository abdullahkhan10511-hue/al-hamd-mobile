import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  slugifyCatalogValue,
  decodeRouteParam,
  matchesBrand,
  matchesCategory,
  getBrandCanonicalSlug,
  getCategoryCanonicalSlug,
} from '../../lib/catalog/matching';

describe('Catalog Matching & Slugification', () => {
  it('slugifyCatalogValue handles apostrophes, spaces, and special chars', () => {
    assert.equal(slugifyCatalogValue("BLUK'S"), 'bluk-s');
    assert.equal(slugifyCatalogValue("IT'S ME"), 'it-s-me');
    assert.equal(slugifyCatalogValue('UV / 3D FILM'), 'uv-3d-film');
    assert.equal(slugifyCatalogValue('  Al-Hamd  '), 'al-hamd');
    assert.equal(slugifyCatalogValue(null), '');
  });

  it('decodeRouteParam safely decodes and normalizes URI components', () => {
    assert.equal(decodeRouteParam('mix-products'), 'mix-products');
    assert.equal(decodeRouteParam('bluk%27s'), "bluk's");
    assert.equal(decodeRouteParam('%E0%A4%A'), '%e0%a4%a');
  });

  it('matchesBrand handles slug mismatches and case/whitespace differences', () => {
    const brand = { id: 'b1', name: 'MIX ITEM', slug: 'mix-products' };
    assert.equal(matchesBrand('MIX ITEM', brand), true);
    assert.equal(matchesBrand('  mix item ', brand), true);
    assert.equal(matchesBrand('Other Brand', brand), false);
  });

  it('matchesBrand supports virtual brands constructed from product values', () => {
    assert.equal(matchesBrand('Al-Hamd', { name: 'Al-Hamd', slug: 'al-hamd' }), true);
    assert.equal(matchesBrand('MIX PRODUCTS', { name: 'MIX PRODUCTS', slug: 'mix-products' }), true);
    assert.equal(matchesBrand('CHINA', { name: 'CHINA', slug: 'china' }), true);
  });

  it('matchesCategory handles slug and virtual category matching', () => {
    const cat = { id: 'c1', name: 'UV / 3D FILM', slug: 'uv-film' };
    assert.equal(matchesCategory({ categorySlug: 'uv-film', category: 'UV FILM' }, cat), true);
    assert.equal(
      matchesCategory({ categorySlug: 'earbuds', category: 'Earbuds' }, { id: 'earbuds', name: 'Earbuds', slug: 'earbuds' }),
      true
    );
    assert.equal(
      matchesCategory({ categorySlug: 'chargers', category: 'Chargers' }, { id: 'earbuds', name: 'Earbuds', slug: 'earbuds' }),
      false
    );
  });

  it('canonical slug helpers prefer stored slug over slugified name', () => {
    assert.equal(getBrandCanonicalSlug({ name: 'MIX ITEM', slug: 'mix-products' }), 'mix-products');
    assert.equal(getBrandCanonicalSlug({ name: "BLUK'S" }), 'bluk-s');
    assert.equal(getCategoryCanonicalSlug({ name: 'UV / 3D FILM', slug: 'uv-film' }), 'uv-film');
  });
});
