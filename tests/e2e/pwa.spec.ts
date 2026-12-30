import { expect, test } from '@playwright/test';

test.use({ serviceWorkers: 'allow' });

test('the game still opens and deals without a connection', async ({ page, context }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => localStorage.setItem('doc-locale', 'en'));
  await page.goto('./');
  test.skip(await page.locator('script[src*="@vite"]').count() > 0, 'The offline worker is only in the built game');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.locator('.menu-actions .primary').waitFor();
  await expect.poll(() => page.evaluate(async () => (await (await caches.open('deck-1')).keys()).filter(r => /\.(js|css)$/.test(new URL(r.url).pathname)).length)).toBeGreaterThan(1);
  expect(await page.evaluate(async () => {
    const cache = await caches.open('deck-1');
    const types = await Promise.all((await cache.keys()).filter(r => r.url.includes('/assets/')).map(async r => (await cache.match(r))!.headers.get('content-type')));
    return types.filter(type => type?.includes('text/html')).length;
  })).toBe(0);
  await context.setOffline(true);
  await page.reload();
  await page.getByRole('button', { name: /New game/i }).click();
  await page.getByRole('button', { name: /Deal cards/i }).click();
  await expect(page.locator('.hand-cards .asset-card')).toHaveCount(8);
  expect(errors).toEqual([]);
});

test('install button uses the browser prompt where there is one', async ({ page }) => {
  await page.goto('./');
  await page.evaluate(() => {
    const offer = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
      prompt: async () => { document.title = 'asked'; }, userChoice: Promise.resolve({ outcome: 'accepted' }) });
    window.dispatchEvent(offer);
  });
  const button = page.locator('.install-button');
  await button.click();
  await expect(page).toHaveTitle('asked');
  await expect(button).toHaveCount(0);
});

test.describe('iPhone', () => {
  test.use({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1', viewport: { width: 667, height: 375 } });
  test('install button explains the Share menu and everything fits', async ({ page }) => {
    await page.goto('./');
    const button = page.locator('.install-button');
    await expect(button).toBeInViewport({ ratio: 1 });
    if (process.env.DECK_STILLS) await page.waitForTimeout(1500);
    if (process.env.DECK_STILLS) await page.screenshot({ path: `${process.env.DECK_STILLS}/install-menu.png` });
    await button.click();
    const steps = page.locator('.install-steps li');
    await expect(steps).toHaveCount(3);
    for (let i = 0; i < 3; i++) await expect(steps.nth(i)).toBeInViewport({ ratio: 1 });
    await expect(page.locator('.install-steps img')).toHaveJSProperty('naturalWidth', 192);
    if (process.env.DECK_STILLS) await page.waitForTimeout(1500);
    if (process.env.DECK_STILLS) await page.screenshot({ path: `${process.env.DECK_STILLS}/install-steps.png` });
  });
});
