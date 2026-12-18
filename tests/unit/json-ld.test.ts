import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildProductJsonLd,
  buildItemListJsonLd,
  serializeJsonLd,
  toAbsoluteUrl,
} from '../../lib/seo/jsonLd';
import type { Product } from '../../types';

function makeProduct(overrides: Partial<Product> = {}): Product {
  return {
    id: 'prod-1',
    name: 'Anker 20W Fast Charger',
    slug: 'anker-20w-fast-charger',
    sku: 'ANK-20W-01',
    brand: 'Anker',
    category: 'Chargers',
    categorySlug: 'chargers',
    price: 3500,
    compareAtPrice: 4200,
    wholesalePrice: 2800,
    superWholesalePrice: 2500,
    stock: 15,
    shopStock: 15,
    images: ['/uploads/anker-20w.jpg'],
    description: 'Compact 20W USB-C PD fast charger.',
    status: 'active',
    ...overrides,
  } as Product;
}

test('buildProductJsonLd produces valid Schema.org Product with retail PKR Offer and absolute URLs', () => {
  const product = makeProduct();
  const ld = buildProductJsonLd(product, {
    siteUrl: 'https://alhamdshop.com',
    allowZeroStock: false,
  });

  assert.equal(ld['@context'], 'https://schema.org');
  assert.equal(ld['@type'], 'Product');
  assert.equal(ld.name, 'Anker 20W Fast Charger');
  assert.equal(ld.sku, 'ANK-20W-01');
  assert.equal(ld.description, 'Compact 20W USB-C PD fast charger.');
  assert.deepEqual(ld.brand, { '@type': 'Brand', name: 'Anker' });
  assert.deepEqual(ld.image, ['https://alhamdshop.com/uploads/anker-20w.jpg']);

  const offers = ld.offers as Record<string, unknown>;
  assert.equal(offers['@type'], 'Offer');
  assert.equal(offers.priceCurrency, 'PKR');
  // Must use retail price (3500), never wholesalePrice (2800)
  assert.equal(offers.price, 3500);
  assert.equal(offers.availability, 'https://schema.org/InStock');
  assert.equal(offers.url, 'https://alhamdshop.com/product/anker-20w-fast-charger');
});

test('buildProductJsonLd marks out-of-stock products when allowZeroStock is false', () => {
  const product = makeProduct({ stock: 0, shopStock: 0, price: 0 });
  const ld = buildProductJsonLd(product, {
    siteUrl: 'https://alhamdshop.com',
    allowZeroStock: false,
  });

  const offers = ld.offers as Record<string, unknown>;
  assert.equal(offers.availability, 'https://schema.org/OutOfStock');
  assert.equal('price' in offers, false);
});

test('buildItemListJsonLd deduplicates products, respects maxItems, and outputs absolute URLs', () => {
  const p1 = makeProduct({ id: 'p1', slug: 'p1', name: 'Item 1' });
  const p2 = makeProduct({ id: 'p2', slug: 'p2', name: 'Item 2' });
  const ld = buildItemListJsonLd({
    name: 'Chargers',
    url: '/category/chargers',
    products: [p1, p1, p2],
    siteUrl: 'https://alhamdshop.com',
    maxItems: 10,
  });

  assert.equal(ld['@context'], 'https://schema.org');
  assert.equal(ld['@type'], 'ItemList');
  assert.equal(ld.name, 'Chargers');
  assert.equal(ld.url, 'https://alhamdshop.com/category/chargers');
  assert.equal(ld.numberOfItems, 2);

  const items = ld.itemListElement as Array<Record<string, unknown>>;
  assert.equal(items.length, 2);
  assert.equal(items[0].position, 1);
  assert.equal(items[0].url, 'https://alhamdshop.com/product/p1');
  assert.equal(items[1].position, 2);
  assert.equal(items[1].url, 'https://alhamdshop.com/product/p2');
});

test('serializeJsonLd escapes closing script tags safely and parses back cleanly', () => {
  const raw = serializeJsonLd({ name: 'Test </script><script>alert(1)</script>' });
  assert.equal(raw.includes('</script>'), false);
  const parsed = JSON.parse(raw);
  assert.equal(parsed.name, 'Test </script><script>alert(1)</script>');
  assert.equal(toAbsoluteUrl('https://cdn.example.com/a.jpg', 'https://alhamdshop.com'), 'https://cdn.example.com/a.jpg');
});

