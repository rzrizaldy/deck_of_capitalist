import { featuredHands } from './featured';
import { expect, test } from '@playwright/test';
import { dealCode, duelCode, featuredDeal, openingScore } from '../../src/game/deal';
import { SAVE_KEY } from '../../src/game/persistence';

test('two people can share one table, tie the benchmark, then beat it without changing the deck',async({page},info)=>{
  const mobile=info.project.name==='landscape-mobile';
  const deal=featuredDeal();
  const score=duelCode(deal,openingScore);
  await page.addInitScript(()=>localStorage.setItem('doc-locale','en'));
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto('./');
  const capture=async(name:string)=>{
    if(process.env.DECK_STILLS) await page.locator('.game-frame').screenshot({
      path:process.env.DECK_STILLS+'/'+info.project.name+'-'+name+'.png',animations:'disabled',
    });
  };
  const launch=page.locator('.challenge-launch');
  await launch.click();
  await capture('09-challenges');
  await page.getByRole('button',{name:/Quick duel/}).click();
  await expect(page.locator('.intro-panel')).toContainText(dealCode(deal));
  await page.getByRole('button',{name:'Deal cards'}).click();
  const cards=page.locator('.hand-cards .asset-card');
  const initial=await cards.allInnerTexts();
  const play=async(withExtras:boolean)=>{
    await page.locator('.contract-ticket').click();
    await page.getByRole('button',{name:/^Variety/}).click();
    // Play by hand. The table only teaches one basic example.
    const hands=featuredHands(withExtras);
    for(let i=0;i<4;i++) {
      await expect(page.locator('.pattern-shelf button')).toHaveCount(1);
      for(const name of hands[i]) await cards.filter({has:page.getByText(name,{exact:true})}).click();
      if(!withExtras && i===1) await capture('10-play');
      await page.locator('.play-actions .primary').click();
      if(i!==3) {
        await expect(page.locator('.hand-cards .selected')).toHaveCount(0);
        await expect(page.locator('.bank-early')).toHaveCount(0);
      }
    }
    await expect(page.locator('.ending-score')).toBeVisible();
  };
  await play(false);
  await expect(page.locator('.ending-score strong')).toHaveText(openingScore.toLocaleString('en-US'));
  await capture('11-result');
  await page.getByRole('button',{name:'Share score'}).click();
  const message=await page.getByRole('textbox').inputValue();
  expect(message).toContain(score);
  expect(message).toContain('4 hands');
  await expect(page.locator('.share img')).toHaveJSProperty('naturalWidth',1080);
  await capture('12-share');
  await page.keyboard.press('Escape');
  if(mobile) {
    await page.getByRole('button',{name:'Back to menu'}).click();
    await launch.click();
    await page.getByRole('textbox').fill(message);
    await page.getByRole('button',{name:/Play code/}).click();
  } else await page.getByRole('button',{name:'Pass the phone'}).click();
  await page.getByRole('button',{name:'Deal cards'}).click();
  expect(await cards.allInnerTexts()).toEqual(initial);
  const restored=await page.evaluate(k=>JSON.parse(localStorage.getItem(k)!).state,SAVE_KEY+'-quick');
  expect(restored.rivalScore).toBe(openingScore);
  await play(true);
  await expect(page.locator('.ending h1')).toHaveText('You win!');
  await expect(page.locator('.duel-podium b')).toHaveCount(2);
  await expect(page.locator('.ending-score strong')).toHaveText(score.startsWith('P')?'7,406':'3,930');
  await page.getByRole('button',{name:/3D city/}).click();
  await expect(page.locator('.sky-map header')).toContainText(score.startsWith('P')?'7,406':'3,930');
  await expect.poll(()=>page.locator('.sky-canvas canvas').evaluate(el=>(el as HTMLCanvasElement).width)).toBeGreaterThan(320);
  await capture('13-duel-city');
  expect(await page.evaluate(k=>localStorage.getItem(k),SAVE_KEY+'-quick')).toBeNull();
});
