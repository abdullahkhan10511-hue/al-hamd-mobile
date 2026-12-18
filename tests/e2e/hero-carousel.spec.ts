import fs from 'node:fs';
import { test, expect } from '@playwright/test';

test.describe('Home 3D Hero Carousel (swipe, side-tap to front, front-tap opens product)', () => {
  test('swipe only rotates, tapping a side item brings it to front, tapping front item opens product', async ({
    page,
  }, testInfo) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });

    const hero = page.locator('section[aria-roledescription="carousel"]').first();
    await expect(hero).toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(800);

    // Save hero viewport screenshot to .tmp/ for visual verification
    fs.mkdirSync('.tmp', { recursive: true });
    const vp = page.viewportSize();
    const isMobile = testInfo.project.name === 'mobile-375' || (vp && vp.width <= 480);
    const heroShot = isMobile ? '.tmp/hero-mobile-375x812.png' : '.tmp/hero-desktop-1440x900.png';
    await page.screenshot({ path: heroShot, fullPage: false });

    // On desktop, also verify 1366x768 fits cleanly on screen with nothing cut off
    if (!isMobile) {
      await page.setViewportSize({ width: 1366, height: 768 });
      await page.waitForTimeout(400);
      await page.screenshot({ path: '.tmp/hero-desktop-1366x768.png', fullPage: false });
      const heroBox = await hero.boundingBox();
      expect(heroBox).not.toBeNull();
      expect(heroBox!.y + heroBox!.height).toBeLessThanOrEqual(768);
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.waitForTimeout(300);
    }

    // Scroll to Wholesale section and save screenshot to .tmp/
    const wholesaleSection = page.locator('[data-wholesale-section]').first();
    await wholesaleSection.scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    const wholesaleShot = isMobile
      ? '.tmp/wholesale-mobile-375x812.png'
      : '.tmp/wholesale-desktop-1440x900.png';
    await wholesaleSection.screenshot({ path: wholesaleShot });

    // Scroll back to top for hero interaction checks
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(200);

    const frontCard = hero.locator('[data-carousel-card][data-is-front="true"]').first();
    await expect(frontCard).toBeVisible();
    const initialIndex = await frontCard.getAttribute('data-card-index');

    // Arrows hidden on mobile (<=640px), visible on desktop
    const prevArrow = hero.locator('button[aria-label="Previous product"]');
    const nextArrow = hero.locator('button[aria-label="Next product"]');
    if (isMobile) {
      await expect(prevArrow).toBeHidden();
      await expect(nextArrow).toBeHidden();
    } else {
      await expect(prevArrow).toBeVisible();
      await expect(nextArrow).toBeVisible();
    }

    // Verify explicit z-index stacking (front 50 > side 40 > outer 30), opaque visible cards, and no translateZ
    const stackingCheck = await hero.evaluate((section) => {
      const cards = Array.from(section.querySelectorAll<HTMLElement>('[data-carousel-card][data-card-visible="true"]'));
      return cards.map((card) => {
        const cs = window.getComputedStyle(card);
        return {
          isFront: card.getAttribute('data-is-front') === 'true',
          zIndex: Number(cs.zIndex || card.style.zIndex || 0),
          opacity: Number(cs.opacity),
          inlineTransform: card.style.transform || '',
        };
      });
    });
    const frontZ = stackingCheck.filter((c) => c.isFront).map((c) => c.zIndex);
    const nonFrontZ = stackingCheck.filter((c) => !c.isFront).map((c) => c.zIndex);
    expect(frontZ).toEqual([50]);
    for (const z of nonFrontZ) {
      expect([30, 40]).toContain(z);
    }
    for (const c of stackingCheck) {
      expect(c.opacity).toBe(1);
      expect(c.inlineTransform).not.toMatch(/translateZ/i);
    }

    // 1. Touch swipe left on hero -> rotates to next item without navigating away
    await hero.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      const y = rect.top + rect.height * 0.55;
      const startX = rect.left + rect.width * 0.78;
      const endX = rect.left + rect.width * 0.22;
      const startTouch = new Touch({
        identifier: 1,
        target: el,
        clientX: startX,
        clientY: y,
        pageX: startX,
        pageY: y,
      });
      const endTouch = new Touch({
        identifier: 1,
        target: el,
        clientX: endX,
        clientY: y,
        pageX: endX,
        pageY: y,
      });
      el.dispatchEvent(
        new TouchEvent('touchstart', {
          bubbles: true,
          cancelable: true,
          touches: [startTouch],
          changedTouches: [startTouch],
        })
      );
      el.dispatchEvent(
        new TouchEvent('touchend', {
          bubbles: true,
          cancelable: true,
          touches: [],
          changedTouches: [endTouch],
        })
      );
    });

    await expect(hero.locator('[data-carousel-card][data-is-front="true"]').first()).not.toHaveAttribute(
      'data-card-index',
      initialIndex || ''
    );
    expect(new URL(page.url()).pathname).toBe('/');
    await page.waitForTimeout(300);

    // 2. Tapping a side item brings it to front without navigating away
    const rightSideCard = hero.locator('[data-carousel-card][data-card-side="right"]').first();
    const targetIndex = await rightSideCard.getAttribute('data-card-index');
    expect(targetIndex).not.toBeNull();

    await rightSideCard.locator('a').first().evaluate((el) => (el as HTMLElement).click());
    await expect(hero.locator('[data-carousel-card][data-is-front="true"]').first()).toHaveAttribute(
      'data-card-index',
      targetIndex!
    );
    expect(new URL(page.url()).pathname).toBe('/');
    await page.waitForTimeout(700);

    // 3. Tapping the front item opens its product page
    const activeFrontLink = hero.locator('[data-carousel-card][data-is-front="true"] a').first();
    await activeFrontLink.click();
    await expect(page).toHaveURL(/\/(product|p)\//, { timeout: 10_000 });
  });
});

