import { test, expect } from '@playwright/test';
import { createRun } from '../../src/game/reducer';
import { SAVE_KEY } from '../../src/game/persistence';
import { writeFileSync } from 'node:fs';

// Opt in via scripts/make-tutorial.sh. Only change the order of a legal opening deck.
if (process.env.DECK_TUTORIAL) {
  test.use({ viewport: { width: 1152, height: 648 }, deviceScaleFactor: 2 });
  for (const lang of ['id','en']) test('Soloman tutorial '+lang,async ({page})=>{
    test.setTimeout(150000);
    let seed=1;
    let state=createRun('trader',seed,true,'soloman');
    while(state.modifier.id!=='SIDAK') state=createRun('trader',++seed,true,'soloman');
    const p=state.player;
    const deck=[...p.hand,...p.drawPile];
    const take=(id:string)=>{
      const i=deck.findIndex(c=>c.id===id);
      if(i<0) throw Error(id);
      return deck.splice(i,1)[0];
    };
    p.hand=['residential-8','commercial-8','industrial-3','industrial-4','industrial-5','industrial-6','utility-1','transport-2'].map(take);
    const draws=['residential-10','commercial-10','utility-3','utility-6','transport-4','transport-6','utility-10','transport-10'].map(take);
    p.drawPile=deck.concat(draws.reverse());
    await page.addInitScript(({key,state,lang})=>{
      localStorage.setItem('doc-locale',lang);
      localStorage.setItem(key,JSON.stringify({version:2,state}));
    },{key:SAVE_KEY,state,lang});
    const base='tmp/tutorial/'+lang+'-';
    const snap=async(name:string,delay=350)=>{
      await page.mouse.move(1,1);
      await page.waitForTimeout(delay);
      await page.screenshot({path:base+name+'.png'});
      const boxes=await page.evaluate(()=>Object.fromEntries(['.market-target','.player-resource','.hand-cards .asset-card','.play-actions button','.score-cascade','.district','.bank-early','.shop-grid button','.shop-footer .primary','.score-formula','.sky-canvas'].map(s=>[s,Array.from(document.querySelectorAll(s),e=>{
        const {x,y,width,height}=e.getBoundingClientRect();
        return [x,y,width,height].map(Math.round);
      })])));
      writeFileSync(base+name+'.json',JSON.stringify(boxes));
    };
    const cards=page.locator('.hand-cards .asset-card');
    const select=async(...indices:number[])=>{for(const i of indices)await cards.nth(i).click();};
    const play=async(name:string,total:string)=>{
      const now=await page.evaluate(()=>Date.now());
      await page.clock.pauseAt(new Date(now+2000));
      await page.locator('.play-actions .primary').dispatchEvent('click');
      for(let t=0;t<18 && !await page.locator('.stage-total').count();t++) await page.clock.runFor(90);
      await page.locator('.stage-total').waitFor({timeout:3500});
      await page.clock.runFor(290);
      await expect(page.locator('.score-cascade.stage-total')).toContainText(total);
      await snap(name,300);
      await page.clock.resume();
      await expect(page.locator('.score-cascade')).toHaveCount(0);
    };
    await page.clock.install();
    await page.goto('./');
    await page.locator('.menu-actions .secondary').click();
    await expect(cards).toHaveCount(8);
    await snap('start',1200);
    await select(0);await snap('one');
    await select(1);await snap('pair');
    await play('score','160');
    await snap('new');
    for(let i=2;i<=5;i++){await select(i);await snap('purple'+i);}
    await play('flush','630');
    await snap('after',1300);
    await select(2,5);await snap('bad');
    await page.locator('.play-actions .secondary').click();
    await snap('swap',800);
    await page.locator('.sky-launch').click();
    await page.locator('.sky-canvas canvas').waitFor();
    await snap('city',1800);
    await page.getByRole('button',{name:/^(Kembali|Back)$/}).click();
    await select(0,1,4,7);await snap('tens');
    await play('profit','2,400');
    await snap('won',2300);
    await page.locator('.bank-early').click();
    await page.locator('.project-row button').first().click();
    await expect(page.locator('.project-picker')).toHaveCount(0);
    await snap('shop',700);
    await page.locator('.shop-grid button:enabled').first().click();
    await snap('hire',650);
    await page.locator('.shop-footer .primary').click();
    await expect(cards).toHaveCount(8);
    await snap('next',1000);
  });
}
