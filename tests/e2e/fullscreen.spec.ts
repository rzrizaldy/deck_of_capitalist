import { expect, test } from '@playwright/test';

test.use({ hasTouch: true, isMobile: true, viewport: { width: 844, height: 390 } });

test('a phone turned by hand goes full screen on the first tap, and leaving is respected', async ({ page }) => {
  await page.addInitScript(() => {
    const calls: string[] = [];
    Object.assign(window, { calls });
    Object.defineProperty(ScreenOrientation.prototype, 'lock', { value: async (mode: string) => { calls.push(mode); } });
  });
  await page.goto('./');
  const full = () => page.evaluate(() => Boolean(document.fullscreenElement));
  expect(await full()).toBe(false);
  await page.getByRole('button', { name: 'EN', exact: true }).tap();
  await expect.poll(full).toBe(true);
  await expect.poll(() => page.evaluate(() => (window as unknown as { calls: string[] }).calls)).toEqual(['landscape']);
  await page.evaluate(() => document.exitFullscreen());
  await expect.poll(full).toBe(false);
  await page.getByRole('button', { name: 'ID', exact: true }).tap();
  await expect(page.locator('html')).toBeVisible();
  await page.waitForTimeout(300);
  expect(await full()).toBe(false);
});

test('turning the screen from portrait asks for full screen too', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./');
  await page.locator('.turn-prompt button').tap();
  await expect.poll(() => page.evaluate(() => Boolean(document.fullscreenElement))).toBe(true);
});

test.describe('iPhone without page full screen', () => {
  test.use({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1' });
  test('points to the home screen shortcut, which opens without browser bars', async ({ page, request }) => {
    await page.addInitScript(() => Object.defineProperty(document, 'fullscreenEnabled', { value: false }));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('./');
    await expect(page.locator('.turn-prompt small')).toContainText(/Layar Utama|Home Screen/);
    const href = await page.locator('link[rel=manifest]').evaluate(link => (link as HTMLLinkElement).href);
    const manifest = await (await request.get(href)).json();
    expect(manifest).toMatchObject({ display: 'fullscreen', orientation: 'landscape' });
    for (const icon of manifest.icons) {
      expect((await request.get(new URL(icon.src, href).href)).headers()['content-type']).toContain('image/png');
    }
  });
});
