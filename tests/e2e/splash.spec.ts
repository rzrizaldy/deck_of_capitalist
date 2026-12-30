import { expect, test } from '@playwright/test';
import { gameTitle } from '../../src/game/deal';

const menu = /Mulai main|New game/i;

test('greets once per visit, shuffles on tap and opens the menu', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => {
    const heard: number[] = [];
    Object.assign(window, { heard });
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) { heard.push(this.buffer!.duration); return start.apply(this, args as []); };
  });
  // A slow download must still be heard, joining the shuffle part way.
  await page.route('**/riffle.mp3', async route => { await new Promise(done => setTimeout(done, 700)); await route.continue(); });
  await page.goto('./');
  const splash = page.getByRole('button', { name: `Masuk ke ${gameTitle}` });
  await expect(splash).toBeVisible();
  await expect(splash).toContainText('© 2026 allrize.tech. All rights reserved.');
  await expect(page.getByRole('button', { name: menu })).toHaveCount(0);
  await expect.poll(() => splash.locator('img').evaluateAll(list => (list as HTMLImageElement[]).every(image => image.naturalWidth > 0))).toBe(true);
  const [copy, line] = [await splash.locator('strong').boundingBox(), await splash.locator('small').boundingBox()];
  expect(copy!.y + copy!.height).toBeLessThan(line!.y);
  await splash.click();
  // The riffle is the only recording about two seconds long.
  await expect.poll(() => page.evaluate(() => (window as unknown as { heard: number[] }).heard.some(length => length > 1.9 && length < 2.3))).toBe(true);
  await expect(splash).toHaveCount(0);
  await expect(page.getByRole('button', { name: menu })).toBeVisible();
  await page.getByRole('button', { name: menu }).click();
  await page.reload();
  await expect(page.getByRole('button', { name: menu })).toBeVisible();
  await expect(splash).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('opens from the keyboard, silently when muted, and a second tap skips the shuffle', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('doc-muted', 'true');
    Object.assign(window, { sounds: 0 });
    AudioBufferSourceNode.prototype.start = function () { (window as unknown as { sounds: number }).sounds++; };
  });
  await page.goto('./');
  await page.keyboard.press('Enter');
  await expect(page.locator('.splash.leaving')).toBeVisible();
  await page.waitForTimeout(400);
  await page.keyboard.press('Enter');
  await expect(page.locator('.splash')).toHaveCount(0, { timeout: 700 });
  expect(await page.evaluate(() => (window as unknown as { sounds: number }).sounds)).toBe(0);
});

test('respects reduced motion and English, and waits behind the rotate notice', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => localStorage.setItem('doc-locale', 'en'));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./');
  await expect(page.locator('.turn-prompt button')).toBeVisible();
  await expect(page.locator('.splash')).toBeHidden();
  await page.setViewportSize({ width: 844, height: 390 });
  await page.getByRole('button', { name: `Enter ${gameTitle}` }).click();
  await expect(page.locator('.splash')).toHaveCount(0, { timeout: 1200 });
  await expect(page.getByRole('button', { name: menu })).toBeVisible();
});
