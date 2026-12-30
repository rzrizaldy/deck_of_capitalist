import { expect, test } from '@playwright/test';

// The bundled test browser has no H.264 decoder, so playback errors are muted here
// and the end of the lesson is signalled by hand.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => window.addEventListener('error', event => {
    if (event.target instanceof HTMLVideoElement) event.stopImmediatePropagation();
  }, true));
});

test('a first-time player can watch the lesson and go straight into a game', async ({ page }, info) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'ID', exact: true }).click();
  await page.getByRole('button', { name: 'Belajar dulu' }).click();
  const lesson = page.getByRole('dialog', { name: 'Belajar main dalam semenit' });
  await expect(lesson.locator('video')).toHaveAttribute('src', /assets\/tutorial\/id\.mp4$/);
  const box = (await lesson.boundingBox())!, view = page.viewportSize()!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(view.width);
  expect(box.y + box.height).toBeLessThanOrEqual(view.height);
  expect(box.width / box.height).toBeCloseTo(16 / 9, 1);
  if (process.env.DECK_STILLS) await page.screenshot({ path: `${process.env.DECK_STILLS}/${info.project.name}-lesson.png` });
  await lesson.locator('video').dispatchEvent('ended');
  await lesson.getByRole('button', { name: 'Mulai main' }).click();
  await expect(lesson).toHaveCount(0);
  await expect(page.locator('.menu-screen')).toHaveCount(0);
});

test('the lesson sits on top of How to play in the chosen language', async ({ page }, info) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'EN', exact: true }).click();
  if (process.env.DECK_STILLS) await page.screenshot({ path: `${process.env.DECK_STILLS}/${info.project.name}-menu.png` });
  await page.getByRole('button', { name: 'How to play' }).click();
  const guide = page.getByRole('dialog', { name: 'How to play' });
  await expect(guide.locator('.tutorial-card')).toBeInViewport({ ratio: 1 });
  if (process.env.DECK_STILLS) await page.screenshot({ path: `${process.env.DECK_STILLS}/${info.project.name}-guide.png` });
  await guide.getByRole('button', { name: /First time here/ }).click();
  const lesson = page.getByRole('dialog', { name: 'Learn to play in a minute' });
  await expect(lesson.locator('video')).toHaveAttribute('src', /assets\/tutorial\/en\.mp4$/);
  await page.keyboard.press('Escape');
  await expect(lesson).toHaveCount(0);
  await expect(guide).toBeVisible();
});

test('every lesson file ships with the game', async ({ page, request }) => {
  await page.goto('./');
  for (const locale of ['id', 'en']) {
    for (const [kind, type] of [['mp4', 'video/mp4'], ['vtt', 'text/vtt'], ['webp', 'image/webp']]) {
      const file = await request.get(new URL(`./assets/tutorial/${locale}.${kind}`, page.url()).href);
      expect(file.headers()['content-type'], `${locale}.${kind}`).toContain(type);
    }
  }
});
