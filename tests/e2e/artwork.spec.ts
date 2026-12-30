import { expect, test, type Page } from '@playwright/test';
import { dealCode } from '../../src/game/deal';

async function noOverlay(page: Page, selector: string) {
  const cards = page.locator(selector);
  await expect(cards.first()).toBeVisible();
  const problems = await cards.evaluateAll(items => items.filter(card => {
    const img = card.querySelector('img')!;
    const art = img.getBoundingClientRect();
    return getComputedStyle(img).objectFit !== 'contain' || art.width <= 0 || art.height <= 0 ||
      [...card.querySelectorAll<HTMLElement>('.card-name,.card-stripe,.card-rank,.live-chips,.upgrade,.preview-details,.preview-rank')].some(el => {
        const label = el.getBoundingClientRect();
        return label.width && label.height &&
          Math.min(art.right, label.right) - Math.max(art.left, label.left) > 1 &&
          Math.min(art.bottom, label.bottom) - Math.max(art.top, label.top) > 1;
      });
  }).map(card => card.getAttribute('aria-label')));
  expect(problems).toEqual([]);
}

test('artwork remains intact with captions in separate cells', async ({ page }, info) => {
  const capture = async (name: string) => {
    if (process.env.DECK_STILLS) {
      await page.locator('.game-frame').screenshot({ path: process.env.DECK_STILLS+'/'+info.project.name+'-'+name+'.png', animations:'disabled' });
    }
  };
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./');
  await page.getByRole('button', {name:'ID', exact:true}).click();
  await capture('01-menu');
  await page.getByRole('button',{name:'Kartu',exact:true}).click();
  await noOverlay(page,'.collection-stack .asset-card');
  await capture('02-gallery');
  await page.locator('.collection-stack .asset-card').first().click();
  await noOverlay(page,'.card-preview');
  const art = await page.locator('.card-preview img').boundingBox();
  const caption = await page.locator('.preview-details').boundingBox();
  expect(art!.x + art!.width).toBeLessThanOrEqual(caption!.x + 1);
  await capture('03-art');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  const code = dealCode({seed:237, difficulty:'trader'});
  await page.goto('./#deal='+code);
  await page.getByRole('button',{name:/Mainkan/}).click();
  await page.getByRole('button',{name:/Bagi kartu/}).click();
  await page.locator('.pattern-shelf button').first().click();
  const face = await page.locator('.companion-rail img').boundingBox();
  const bubble = await page.locator('.companion-bubble').boundingBox();
  expect(face!.y).toBeGreaterThanOrEqual(bubble!.y + bubble!.height - 1);
  await capture('04-play');
  await noOverlay(page,'.hand-cards .asset-card');
  await page.locator('.contract-ticket').click();
  await expect(page.locator('.contract-options')).toBeVisible();
  await capture('05-contract');
});
