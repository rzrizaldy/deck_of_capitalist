import { expect, test } from '@playwright/test';
import { createRun, gameReducer } from '../../src/game/reducer';
import { SAVE_KEY } from '../../src/game/persistence';
import { TYCOONS } from '../../src/game/data';

test('all 24 portraits occupy independent slots and leave their labels visible',async({page},info)=>{
  const failed:string[]=[];
  page.on('response',r=>{ if(r.status()>=400) failed.push(r.url()); });
  const run=createRun('trader',237);
  run.player.score=2000;
  run.player.handsLeft=1;
  const shop=gameReducer({...run,selectedIds:[run.player.hand[0].instanceId]}, {type:'PLAYER_PLAY'});
  await page.addInitScript(()=>localStorage.setItem('doc-locale','id'));
  await page.goto('./');
  const capture=async(name:string)=>{
    await page.locator('.hand-cards .asset-card > img').evaluateAll(images => Promise.all(images.map(img=>(img as HTMLImageElement).decode())));
    if(process.env.DECK_STILLS) await page.locator('.game-frame').screenshot({
      path:process.env.DECK_STILLS+'/'+info.project.name+'-'+name+'.png',animations:'disabled',
    });
  };
  const seen=new Set();
  await page.emulateMedia({reducedMotion:'reduce'});
  for(let index=0;index<TYCOONS.length;index+=7){
    run.player.tycoons=TYCOONS.slice(index,index+7);
    await page.evaluate(({key,run})=>localStorage.setItem(key,JSON.stringify({version:2,state:run})),{key:SAVE_KEY,run});
    await page.reload();
    await page.locator('.menu-actions .secondary').click();
    const portraits=page.locator('.tycoon-shelf .crew-portrait');
    await expect(portraits).toHaveCount(run.player.tycoons.length);
    for(const item of await portraits.evaluateAll(nodes=>nodes.map(node=>({
      slot:node.getAttribute('data-portrait'),
      end:node.getBoundingClientRect().bottom, start:node.parentElement!.querySelector('h3')!.getBoundingClientRect().top,
    })))){
      seen.add(item.slot);
      expect(item.end).toBeLessThanOrEqual(item.start+1);
    }
    if(index===0) {
      await capture('14-team');
      await page.locator('.tycoon-inspect').first().click();
      await expect(page.locator('.tycoon-preview')).toBeVisible();
      await capture('15-portrait');
      await page.keyboard.press('Escape');
    }
  }
  expect(seen.size).toBe(24);
  await page.evaluate(({key,shop})=>localStorage.setItem(key,JSON.stringify({version:2,state:shop})),{key:SAVE_KEY,shop});
  await page.reload();
  await page.locator('.menu-actions .secondary').click();
  await expect(page.locator('.shop-grid .tycoon-card .crew-portrait')).toHaveCount(3);
  await capture('16-shop');
  await expect(page.locator('.consumable-offers button').last()).toBeInViewport({ratio:.95});
  expect(failed).toEqual([]);
});
