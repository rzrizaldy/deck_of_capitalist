import { recordMix,saveMix,clockStrip } from './mix';
import { expect, test } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { featuredHands } from './featured';
import { gameTitle } from '../../src/game/deal';

// Optional real-time media check for the release. Record a played duel with
// normal animations and no fixture saves, score changes or scripted rewards.
if(process.env.DECK_REEL) {
  const output=process.env.DECK_REEL;
  const size={width:1280,height:740};
  test.use({viewport:size,video:{mode:'on',size}});
  test('record one complete Indonesian challenge and its new landmark',async({page})=>{
    test.setTimeout(75000);
    const start=Date.now();
    const times:Record<string,number>={};
    const mark=(name:string)=>{times[name]=(Date.now()-start)/1000;};
    const hold=(n:number)=>page.waitForTimeout(n); // Intentional holds for the edit.
    await page.addInitScript(recordMix);
    await page.goto('./');
    await page.evaluate(clockStrip);
    const bounds=await page.locator('.game-frame').boundingBox();
    expect(bounds!.y).toBeGreaterThanOrEqual(16);
    times.top=Math.floor(bounds!.y);
    times.height=Math.ceil(bounds!.height/2)*2;
    await page.getByRole('button',{name:'ID',exact:true}).click();
    await page.locator('.challenge-launch').click();
    await page.getByRole('button',{name:/Duel kilat/}).click();
    await page.getByRole('button',{name:/Bagi kartu/}).click();
    await page.locator('.contract-ticket').click();
    await page.getByRole('button',{name:/^Ragam/}).click();
    const cards=page.locator('.hand-cards .asset-card');
    for(const [i,ids] of featuredHands(true).entries()){
      await expect(page.locator('.pattern-shelf button')).toHaveCount(1);
      mark('hand'+i);
      for(const name of ids) {
        await cards.filter({has:page.getByText(name,{exact:true})}).click();
        await hold(82);
      }
      await hold(260);
      await page.locator('.play-actions .primary').click();
      mark('score'+i);
      await expect(page.locator('.score-cascade.stage-total')).toBeVisible();
      await expect(page.locator('.score-cascade')).toHaveCount(0);
    }
    await expect(page.locator('.ending-score strong')).toHaveText(gameTitle.includes('Prosperity')?'7,406':'3,930');
    mark('result');
    await hold(1100);
    await page.getByRole('button',{name:/Kota 3D/}).click();
    await expect(page.locator('.sky-canvas canvas')).toBeVisible();
    mark('city');
    await hold(1450);
    await page.getByRole('button',{name:'Putar kanan'}).click();
    await hold(700);
    await page.locator('.sky-icons').click();
    mark('monas');
    await hold(700);
    await page.getByRole('button',{name:'Ikon berikutnya'}).click();
    mark('bandung');
    await hold(950);
    await page.getByRole('button',{name:'Ikon berikutnya'}).click();
    mark('ampera');
    await hold(2200);
    await page.getByRole('button',{name:'Pasang ikon'}).click();
    await expect(page.locator('.sky-icons')).toBeVisible();
    mark('placed');
    await hold(1700);
    await page.getByRole('button',{name:/^Malam$|^Siang$/}).click();
    await hold(910);
    mark('end');
    times.audio=((await saveMix(page,output+'.audio.webm'))-start)/1000;
    const recording=page.video()!;
    await page.close();
    await recording.saveAs(output+'.webm');
    writeFileSync(output+'.json',JSON.stringify(times,null,2)+'\n');
  });
}
