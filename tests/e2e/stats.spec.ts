import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const name = JSON.parse(readFileSync('package.json', 'utf8')).name as string;
const site = `https://${name}.allrize.tech/`;

/** Serve this build under its public address, and keep every report on this computer. */
async function publish(page: Page, base: string) {
  await page.route('**/*', route => route.abort());
  await page.route(site + '**', async route => route.fulfill({ response: await route.fetch({ url: route.request().url().replace(site, base) }) }));
  await page.addInitScript(() => {
    const sent: string[] = [];
    Object.assign(window, { sent });
    navigator.sendBeacon = (url, body) => { if (String(url) === 'https://deck-stats.rzrizaldy.workers.dev/e') sent.push(String(body)); return true; };
    localStorage.setItem('doc-locale', 'en');
  });
  return { read: async () => (await page.evaluate(() => (window as unknown as { sent: string[] }).sent)).map(text => JSON.parse(text)) };
}
const playOne = async (page: Page) => {
  await page.waitForTimeout(700); // The deal animation.
  await page.locator('.hand-cards .asset-card').first().click();
  await page.getByRole('button', { name: /^Play hand/i }).click();
};

test('a visit reports hands and score without anything personal', async ({ page, baseURL }) => {
  const reports = await publish(page, new URL('./', baseURL).href);
  await page.goto(site);
  await expect.poll(async () => (await reports.read()).length).toBe(1);
  await page.getByRole('button', { name: /New game/i }).click();
  await page.getByRole('button', { name: /Deal cards/i }).click();
  await playOne(page);
  await page.waitForTimeout(4500); // Let the points finish counting up.
  const shown = Number((await page.getByLabel('Market progress').locator('.progress-figures strong').innerText()).replace(/\D/g, ''));
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  const last = (await reports.read()).at(-1)!;
  expect(last).toMatchObject({ game: name.split('-').pop(), hands: 1, lang: 'en', run: { mode: 'solo', round: 1, hands: 1, outcome: 'playing' } });
  expect((last.run as { score: number }).score).toBe(shown); // A weak card in a hard market can score nothing.
  expect(last.active).toBeGreaterThan(0);
  expect(Object.keys(last).sort()).toEqual(['active', 'game', 'hands', 'installed', 'lang', 'lesson', 'pid', 'run', 'shared', 'sid', 'touch']);
  const first = (await reports.read())[0];
  await page.reload();
  await expect.poll(async () => (await reports.read()).length).toBe(1);
  const again = (await reports.read())[0];
  expect(again.pid).toBe(first.pid);
  expect(again.sid).not.toBe(first.sid);
});

test('statistics can be turned off, and test builds never report', async ({ page, baseURL }) => {
  const reports = await publish(page, new URL('./', baseURL).href);
  await page.goto(site);
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.locator('.stats-choice input').uncheck();
  const before = (await reports.read()).length;
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  expect((await reports.read()).length).toBe(before);
  await page.reload();
  await page.locator('.menu-actions').waitFor();
  expect(await reports.read()).toEqual([]);
  expect(await page.evaluate(() => localStorage.getItem('doc-stats-player'))).toBeNull();
});
