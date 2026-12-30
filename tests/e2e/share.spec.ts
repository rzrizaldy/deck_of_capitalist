import { expect, test, type Page } from '@playwright/test';
import { CARD_TEMPLATES } from '../../src/game/data';
import { SAVE_KEY } from '../../src/game/persistence';
import { createRun, gameReducer } from '../../src/game/reducer';

// One card away from the end of a run, with a city already on the table.
async function finish(page: Page, lots: number, locale: 'id' | 'en') {
  let state = gameReducer(createRun('trader', 237), { type: 'BEGIN_RUN' });
  state = { ...state, round: 8, runScore: 0, city: CARD_TEMPLATES.slice(0, lots).map((card, i) => ({ id: card.id, builds: 1 + i % 3, points: 300 + i * 41 })),
    player: { ...state.player, score: 1_000_000, handsLeft: 1 } };
  await page.addInitScript(({ state, key, locale }) => {
    localStorage.setItem(key, JSON.stringify({ version: 2, state }));
    localStorage.setItem('doc-locale', locale);
  }, { state, key: SAVE_KEY, locale });
  await page.goto('./');
  await page.locator('.menu-actions .secondary').click();
  await page.keyboard.press('1');
  await page.locator('.play-actions .primary').click();
  await page.getByRole('button', { name: locale === 'id' ? 'Bagikan skor' : 'Share score' }).click();
  return page.getByRole('dialog', { name: locale === 'id' ? 'Bagikan skor' : 'Share score' });
}

test('the city card switches between feed and story sizes', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  const share = await finish(page, 30, 'en');
  const image = share.locator('img');
  await expect(image).toHaveJSProperty('naturalHeight', 1350);
  await share.getByRole('button', { name: 'Story' }).click();
  await expect(image).toHaveJSProperty('naturalWidth', 1080);
  await expect(image).toHaveJSProperty('naturalHeight', 1920);
  const file = page.waitForEvent('download');
  await share.getByRole('link', { name: 'Save image' }).click();
  expect((await file).suggestedFilename()).toMatch(/-story\.png$/);
  // Every control fits on a phone held sideways.
  const frame = (await share.boundingBox())!;
  for (const control of await share.locator('button, a, textarea').all()) {
    const box = (await control.boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(frame.y + frame.height + 1);
    expect(box.x + box.width).toBeLessThanOrEqual(frame.x + frame.width + 1);
  }
  await page.keyboard.press('Escape');
  await expect(share).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('native sharing sends the picture and cancelling stays quiet', async ({ page }) => {
  await page.addInitScript(() => {
    const sent: { name: string; type: string; text?: string }[] = [];
    Object.assign(window, { sent });
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
    Object.defineProperty(navigator, 'share', { configurable: true, value: async (data: ShareData) => {
      sent.push({ name: data.files![0].name, type: data.files![0].type, text: data.text });
      throw new DOMException('cancelled', 'AbortError');
    } });
  });
  const share = await finish(page, 6, 'en');
  await share.getByRole('button', { name: 'Send to a friend' }).click();
  const sent = await page.evaluate(() => (window as unknown as { sent: { name: string; type: string; text: string }[] }).sent);
  expect(sent).toHaveLength(1);
  expect(sent[0].type).toBe('image/png');
  expect(sent[0].text).toContain('#deal=');
  await expect(share.getByRole('button', { name: 'Copy message' })).toBeVisible();
});

test('WhatsApp opens only when tapped and carries the invite', async ({ page }) => {
  await page.addInitScript(() => {
    const opened: string[] = [];
    Object.assign(window, { opened });
    window.open = url => { opened.push(String(url)); return null; };
  });
  const opened = () => page.evaluate(() => (window as unknown as { opened: string[] }).opened);
  const share = await finish(page, 6, 'id');
  await expect(share.locator('img')).toBeVisible();
  expect(await opened()).toEqual([]);
  await share.getByRole('button', { name: 'WhatsApp' }).click();
  const [url] = await opened();
  expect(url).toMatch(/^https:\/\/wa\.me\/\?text=/);
  expect(new URL(url).searchParams.get('text')).toBe(await share.getByRole('textbox').inputValue());
});

test('a blocked clipboard selects the message for copying', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { configurable: true,
    value: { writeText: async () => { throw new Error('blocked'); } } }));
  const share = await finish(page, 6, 'en');
  await share.getByRole('button', { name: 'Copy message' }).click();
  await expect(share.getByText('The message is selected.', { exact: false })).toBeVisible();
  await expect(share.getByRole('textbox')).toBeFocused();
});
