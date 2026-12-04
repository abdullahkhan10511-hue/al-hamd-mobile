import { test, expect } from '@playwright/test';

test.describe('Zero-stock online ordering (owner decision: allowed)', () => {
  test('zero-stock product shows In Stock, stays in cart after reload, and places order', async ({ page }) => {
    // 1. Visit seeded zero-stock product (prod-0001 has stock=0, status=active)
    await page.goto('/product/apple-usb-c-to-lightning-cable-99', { waitUntil: 'domcontentloaded' });
    await expect(page.getByText(/In Stock/i).first()).toBeVisible();

    const jsonLdText = await page.locator('script[type="application/ld+json"]').allInnerTexts();
    expect(jsonLdText.join('\n')).toContain('https://schema.org/InStock');

    // 2. Add to cart
    const addBtn = page.getByRole('button', { name: /add to cart/i }).first();
    await expect(addBtn).toBeEnabled();
    await addBtn.click();

    // 3. Reload and check cart persistence
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.goto('/cart', { waitUntil: 'domcontentloaded' });
    await expect(page.getByText('Apple USB-C to Lightning Cable 99%').first()).toBeVisible();

    // 4. Proceed to checkout and place order
    await page.goto('/checkout', { waitUntil: 'domcontentloaded' });
    await expect(page.getByText('Apple USB-C to Lightning Cable 99%').first()).toBeVisible();

    await page.getByPlaceholder('Hamza').fill('Test');
    await page.getByPlaceholder('Khan').fill('Customer');
    await page.getByPlaceholder('0300 1234567').first().fill('03001234567');
    await page.getByPlaceholder('e.g. Lahore, Karachi, Islamabad').fill('Lahore');
    await page.getByPlaceholder(/DHA Phase 5/i).fill('Gulberg III');
    await page.getByPlaceholder(/House \/ Flat No/i).fill('House 12, Street 4, Gulberg');

    const submitBtn = page.getByRole('button', { name: /place order|complete order|confirm order/i }).first();
    await submitBtn.click();

    await expect(page.getByText(/ORD-\d{4}-\d+|order.*placed|thank you/i).first()).toBeVisible({ timeout: 15000 });
  });
});

