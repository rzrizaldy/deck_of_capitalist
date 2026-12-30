import { test, expect } from '@playwright/test';
import { createRun } from '../../src/game/reducer';
import { SAVE_KEY } from '../../src/game/persistence';
import { MARKET_MODIFIERS } from '../../src/game/data';
import { marketTarget } from '../../src/game/engine';

test('market contract, input lock, sound, reload, early close and next round', async ({ page }) => {
  const failed: string[] = [];
  page.on('pageerror', e => failed.push(e.message));
  page.on('response', r => { if (r.status() >= 400) failed.push(r.url()); });
  const run = createRun('trader', 237);
  run.modifier = MARKET_MODIFIERS.find(m => m.id === 'SIDAK')!;
  run.player.score = marketTarget(1, run.difficulty, run.modifier) - 1;
  await page.addInitScript(({ key, state }) => {
    localStorage.setItem('doc-locale', 'en');
    if (!sessionStorage.getItem('seeded')) {
      localStorage.setItem(key, JSON.stringify({ version:2, state }));
      sessionStorage.setItem('seeded', 'yes');
    }
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      performance.mark(this.loop ? 'bgm' : 'sample');
      return start.apply(this, args);
    };
  }, { key: SAVE_KEY, state: run });
  await page.goto('./');
  const resume = page.getByRole('button', {name:/Continue round 1/i});
  await resume.click();
  await page.locator('.deck-count').click();
  await expect(page.getByRole('table')).toBeVisible();
  await page.keyboard.press('2');
  await page.keyboard.press('Escape');
  await expect(page.locator('.hand-cards .selected')).toHaveCount(0);
  await page.locator('.contract-ticket').click();
  await page.getByRole('button', {name:/^Repeat/}).click();
  await expect.poll(() => page.evaluate(() => performance.getEntriesByName('bgm').length)).toBe(1);
  await page.reload();
  await resume.click();
  await expect(page.locator('.contract-ticket')).toContainText('Repeat');
  await expect(page.locator('.pattern-shelf button')).toHaveCount(1);
  await page.locator('.pattern-shelf button').click();
  await expect(page.locator('.play-actions .primary')).toBeEnabled();
  await page.locator('.pattern-shelf button').first().click();
  await page.keyboard.press('1');
  await expect(page.locator('.hand-cards .selected')).toHaveCount(1);
  const points = await page.locator('.play-zone > .score-formula .score-math b').innerText();
  await page.locator('.play-actions .primary').click();
  await page.keyboard.press('2');
  await page.keyboard.press('d');
  await expect(page.locator('.score-cascade')).toBeVisible();
  await expect(page.locator('.bank-early')).toContainText('+$3');
  const state = await page.evaluate(key => JSON.parse(localStorage.getItem(key)!).state, SAVE_KEY);
  expect(state.lastPlayedCards).toHaveLength(1);
  expect(state.lastPlayerScore.total).toBe(Number(points.replace(/\D/g,'')));
  expect(state.player.discardsLeft).toBe(2);
  await expect.poll(() => page.evaluate(() => performance.getEntriesByName('sample').length)).toBeGreaterThan(0);
  await page.locator('.bank-early').click();
  await expect(page.locator('.shop-heading')).toContainText('Early close');
  await page.locator('.project-skip').click();
  await page.locator('.shop-footer .primary').click();
  await expect(page.locator('.contract-ticket')).toContainText('Choose');
  await expect.poll(() => page.locator('.hand-cards img').evaluateAll(imgs =>
    imgs.filter(img => (img as HTMLImageElement).naturalWidth > 0).length)).toBe(8);
  expect(failed).toEqual([]);
});

test('blocked storage and reduced motion still allow a full hand', async ({ page }) => {
  await page.emulateMedia({ reducedMotion:'reduce' });
  await page.addInitScript(() => Object.defineProperty(window, 'localStorage', {
    get() { throw new DOMException('Private mode', 'SecurityError'); },
  }));
  await page.goto('./');
  await page.locator('.menu-actions .primary').click();
  await page.locator('.intro-panel .primary').click();
  await expect(page.getByRole('alert')).toBeVisible();
  await page.keyboard.press('1');
  await page.locator('.play-actions .primary').click();
  await expect(page.locator('.played-cards .asset-card')).toHaveCount(1);
  await page.getByRole('button', {name:/Return to menu|Kembali ke menu/}).click();
  await expect(page.locator('.menu-actions .secondary')).toBeVisible();
});
