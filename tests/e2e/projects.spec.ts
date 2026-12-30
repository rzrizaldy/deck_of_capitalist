import { expect, test, type Page } from '@playwright/test';
import { createRun, gameReducer } from '../../src/game/reducer';
import { SAVE_KEY } from '../../src/game/persistence';
import { CARD_TEMPLATES, MARKET_MODIFIERS, TYCOONS } from '../../src/game/data';
import { PROJECTS } from '../../src/game/projects';
import type { GameState } from '../../src/game/types';

const lots = (count: number) => CARD_TEMPLATES.filter((_, i) => i * 7 % CARD_TEMPLATES.length < count)
  .map((card, i) => ({ id: card.id, builds: 1 + i % 4, points: 120 + i * 90 }));

function midRun(): GameState {
  const run = createRun('trader', 237);
  run.modifier = MARKET_MODIFIERS.find(m => m.id === 'MACET')!;
  run.round = 4;
  run.city = lots(24);
  run.projects = PROJECTS.slice(0, 2).map(p => p.id);
  run.player.tycoons = TYCOONS.slice(0, 4);
  return run;
}

async function resume(page: Page, state: GameState, locale = 'id') {
  await page.addInitScript(({ key, state, locale }) => {
    localStorage.setItem('doc-locale', locale);
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ version: 2, state }));
  }, { key: SAVE_KEY, state, locale });
  await page.goto('./');
  await page.locator('.menu-actions .secondary').click();
}

const still = async (page: Page, name: string, project: string) => {
  if (process.env.DECK_STILLS) await page.locator('.game-frame').screenshot({ path: `${process.env.DECK_STILLS}/${project}-${name}.png` });
};

test('districts show their level and every bonus is called out before the total', async ({ page }, info) => {
  const run = midRun();
  await resume(page, run);
  await expect(page.locator('.district.active').first()).toBeVisible();
  await page.waitForTimeout(900);
  await still(page, '17-districts', info.project.name);
  for (const key of ['1', '2', '3', '4', '5']) await page.keyboard.press(key);
  const promised = await page.locator('.score-math b').first().textContent();
  await still(page, '18-preview', info.project.name);
  await page.evaluate(() => {
    const seen = new Set<string>();
    (window as unknown as { seen: Set<string> }).seen = seen;
    new MutationObserver(() => document.querySelectorAll('.bonus-ticket').forEach(el => seen.add(el.textContent!)))
      .observe(document.body, { childList: true, subtree: true });
  });
  await page.locator('.play-actions .primary').click();
  await expect(page.locator('.bonus-ticket').first()).toBeVisible();
  await still(page, '19-bonus', info.project.name);
  await expect(page.locator('.stage-total')).toBeVisible();
  await expect(page.locator('.showcase')).toBeVisible();
  await page.waitForTimeout(900);
  await still(page, '20-after', info.project.name);
  const seen = await page.evaluate(() => (window as unknown as { seen: Set<string> }).seen.size);
  expect(seen).toBeGreaterThan(3);
  await expect(page.locator('.last-hands .score-math b')).toHaveText(promised!);
  await page.locator('.district-bar').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.waitForTimeout(400);
  await still(page, '21-plan', info.project.name);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
});

test('a cleared market offers three projects and the pick survives a reload', async ({ page }, info) => {
  const run = createRun('trader', 237);
  run.city = lots(6);
  run.player.score = 90000;
  run.player.handsLeft = 1;
  const shop = gameReducer({ ...run, selectedIds: [run.player.hand[0].instanceId] }, { type: 'PLAYER_PLAY' });
  expect(shop.projectOffer).toHaveLength(3);
  await resume(page, shop);
  const picker = page.locator('.project-picker');
  await expect(picker.locator('.project-card')).toHaveCount(3);
  await page.waitForTimeout(800);
  await still(page, '22-projects', info.project.name);
  await page.locator('.project-skip').click();
  await expect(picker).toBeHidden();
  await page.locator('.project-return').click();
  await picker.locator('.primary').nth(1).click();
  await expect(picker).toBeHidden();
  await page.reload();
  await page.locator('.menu-actions .secondary').click();
  await expect(page.locator('.project-picker')).toHaveCount(0);
  await page.locator('.shop-footer .primary').click();
  await expect(page.locator('.project-stamps img')).toHaveCount(1);
});

test('quick duels keep the plain table', async ({ page }) => {
  await page.goto('./');
  await page.locator('.challenge-launch').click();
  await page.locator('.challenge-modes .primary').click();
  await page.locator('.intro-actions .primary').click();
  await expect(page.locator('.game-screen')).toBeVisible();
  await expect(page.locator('.district-bar')).toHaveCount(0);
});
