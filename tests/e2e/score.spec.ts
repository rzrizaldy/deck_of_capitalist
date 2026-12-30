import { expect, test } from '@playwright/test';
import { recordMix,saveMix } from './mix';
import { createRun } from '../../src/game/reducer';
import { SAVE_KEY } from '../../src/game/persistence';
import { MARKET_MODIFIERS } from '../../src/game/data';
import { marketTarget } from '../../src/game/engine';

for (const count of [1, 2, 3, 4, 5]) {
  test('each of ' + count + ' cards has one matching audio and visual beat', async ({ page }, info) => {
    const run = createRun('trader', 237);
    run.modifier = MARKET_MODIFIERS.find(m => m.id === 'SIDAK')!;
    run.player.score = marketTarget(1, run.difficulty, run.modifier) - 1;
    const record = !!process.env.DECK_RECORD && count === 5 && info.project.name === 'desktop';
    if(record)await page.addInitScript(recordMix);
    await page.addInitScript(({ key, state }) => {
      localStorage.setItem('doc-locale', 'en');
      localStorage.setItem(key, JSON.stringify({ version:2, state }));
      const start = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function (...args) {
        if (this.buffer && Math.abs(this.buffer.duration - .175) < .004) performance.mark('tick');
        if (this.loop) performance.mark('loop');
        return start.apply(this, args);
      };
    }, { key: SAVE_KEY, state: run });
    await page.goto('./');
    await page.locator('.menu-actions .secondary').click();
    await expect.poll(() => page.evaluate(() => performance.getEntriesByName('loop').length)).toBe(1);
    for (let i = 1; i <= count; i++) await page.keyboard.press(String(i));
    await page.evaluate(() => {
      let shown = 0;
      const observe = new MutationObserver(() => {
        const current = document.querySelectorAll('.tally-card.stamped').length;
        if (current > shown) { performance.mark('stamp'); shown = current; }
      });
      observe.observe(document.body, { subtree:true, attributes:true, childList:true });
    });
    await page.locator('.play-actions .primary').click();
    const result = page.locator('.premium.stage-total');
    await expect(result).toBeVisible();
    const ranks = await page.locator('.tally-card b').allTextContents();
    expect(ranks).toHaveLength(count);
    expect(ranks.every(label => /^(?:[2-9]|10|1|A|K|Q|J)$/.test(label))).toBe(true);
    if (count === 5 && process.env.DECK_STILLS) {
      await page.locator('.game-frame').screenshot({ path: process.env.DECK_STILLS+'/'+info.project.name+'-06-combo.png' });
    }
    await expect(page.locator('.bank-early')).toBeVisible();
    const { ticks, stamps } = await page.evaluate(() => ({
      ticks: performance.getEntriesByName('tick').map(e => e.startTime),
      stamps: performance.getEntriesByName('stamp').map(e => e.startTime),
    }));
    expect(ticks).toHaveLength(count);
    expect(stamps).toHaveLength(count);
    expect(Math.max(...ticks.map((time, i) => Math.abs(stamps[i] - time)))).toBeLessThan(100);
    if(record)await saveMix(page,process.env.DECK_RECORD!);
  });
}
