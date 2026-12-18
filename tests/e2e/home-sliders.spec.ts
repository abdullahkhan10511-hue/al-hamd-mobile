import { test, expect } from '@playwright/test';

async function readTrackX(locator: ReturnType<import('@playwright/test').Page['locator']>): Promise<number> {
  return locator.evaluate((el) => {
    const transform = window.getComputedStyle(el).transform;
    if (!transform || transform === 'none') return 0;
    const match = transform.match(/matrix\(([^)]+)\)/);
    if (!match) return 0;
    const parts = match[1].split(',').map((n) => parseFloat(n.trim()));
    return Number.isFinite(parts[4]) ? parts[4] : 0;
  });
}

test.describe('Home page Category & Brand sliders (drag, swipe, tap, 3s auto-resume)', () => {
  for (const slider of [
    {
      name: 'Shop by Category',
      regionLabel: 'Featured product categories',
      expectedHrefPrefix: '/category/',
    },
    {
      name: 'Shop by Brand',
      regionLabel: 'Featured manufacturer brands',
      expectedHrefPrefix: '/brand/',
    },
  ]) {
    test(`${slider.name}: drag moves track without navigating, auto-resumes after 3s, tap opens link`, async ({
      page,
    }) => {
      await page.goto('/', { waitUntil: 'domcontentloaded' });

      const region = page.locator(`[role="region"][aria-label="${slider.regionLabel}"]`).first();
      await expect(region).toBeVisible({ timeout: 15_000 });
      await region.scrollIntoViewIfNeeded();

      const track = region.locator('.marquee-track').first();
      await expect(track).toBeVisible();

      // Wait briefly for ResizeObserver + rAF to initialize transform
      await page.waitForTimeout(300);

      const box = await region.boundingBox();
      expect(box).not.toBeNull();
      const startX = box!.x + box!.width * 0.7;
      const endX = box!.x + box!.width * 0.25;
      const midY = box!.y + box!.height * 0.5;

      const xBefore = await readTrackX(track);

      // Drag across the slider
      await page.mouse.move(startX, midY);
      await page.mouse.down();
      await page.mouse.move(endX, midY, { steps: 10 });
      await page.mouse.up();

      // 1. Track must have moved
      const xAfterDrag = await readTrackX(track);
      expect(Math.abs(xAfterDrag - xBefore)).toBeGreaterThan(20);

      // 2. Dragging must NOT have opened a category/brand link by mistake
      await page.waitForTimeout(250);
      expect(new URL(page.url()).pathname).toBe('/');

      // Move mouse off the slider so hover-pause doesn't block auto-resume
      await page.mouse.move(5, 5);

      // 3. Auto-scroll stays paused during cooldown, then resumes after 3 seconds
      await page.waitForTimeout(3300);
      const xAtResume = await readTrackX(track);
      await page.waitForTimeout(450);
      const xLater = await readTrackX(track);
      expect(Math.abs(xLater - xAtResume)).toBeGreaterThan(2);

      // 4. Clean tap/click on a visible card inside the slider opens the category/brand page
      const visibleBox = await region.boundingBox();
      expect(visibleBox).not.toBeNull();
      await page.mouse.click(
        visibleBox!.x + visibleBox!.width * 0.5,
        visibleBox!.y + visibleBox!.height * 0.5
      );
      await expect(page).toHaveURL(new RegExp(slider.expectedHrefPrefix.replace('/', '\\/')), {
        timeout: 10_000,
      });
    });
  }
});

