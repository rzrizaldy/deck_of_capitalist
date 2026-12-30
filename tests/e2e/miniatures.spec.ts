import { expect, test } from '@playwright/test';
import { CARD_TEMPLATES } from '../../src/game/data';
import { SAVE_KEY } from '../../src/game/persistence';
import { dealCode,featuredDeal } from '../../src/game/deal';
import { locations } from '../../src/city/locations';

test('select, inspect a miniature, export and return to the same property',async({page},info)=>{
  const all=process.env.DECK_MINIS;
  test.setTimeout(all?160000:42000);
  const errors:string[]=[];
  page.on('pageerror',err=>errors.push(err.message));
  const small=info.project.name==='landscape-mobile';
  await page.setViewportSize(small?{width:568,height:320}:{width:1150,height:610});
  const lots=CARD_TEMPLATES.map((card,i)=>({id:card.id,points:i*100+100,builds:1}));
  await page.addInitScript(({slot,value})=>{
    localStorage.setItem('doc-locale','id');
    localStorage.setItem(slot,JSON.stringify(value));
  },{slot:SAVE_KEY+'-city',value:{code:dealCode(featuredDeal()),lots}});
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto('./');
  await page.getByRole('button',{name:/Kota 3D/}).click();
  const scene=page.locator('.sky-map');
  const next=scene.getByRole('button',{name:'Aset berikutnya'});
  const model=page.locator('.sky-canvas canvas');
  await expect(model).toBeVisible();
  const original=await model.elementHandle();
  await next.click();
  await expect(scene.locator('h2')).toHaveText(CARD_TEMPLATES[0].name);
  expect(await original!.evaluate(el=>el.isConnected)).toBe(true);
  await scene.getByRole('button',{name:'Lihat dekat'}).click();
  await expect(scene.locator('header')).toContainText('Miniatur');
  if(all && CARD_TEMPLATES.length===50)await scene.getByRole('button',{name:'Siang',exact:true}).click();
  for(let i=0;i<(all?lots.length:4);i++) {
    if(i)await next.click();
    const card=CARD_TEMPLATES[i];
    await expect(scene.locator('h2')).toHaveText(card.name);
    await expect.poll(()=>model.evaluate(el=>(el as HTMLCanvasElement).width)).toBeGreaterThan(300);
    await page.evaluate(()=>new Promise<void>(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
    expect(await scene.locator('aside').evaluate(el=>el.scrollHeight-el.clientHeight),card.name).toBeLessThan(3);
    if(all)await model.screenshot({path:all+'/'+String(i).padStart(2,'0')+'-'+locations[card.name]+'.png'});
    if(process.env.DECK_STILLS && i<2)await scene.screenshot({path:process.env.DECK_STILLS+'/'+info.project.name+'-mini-'+i+'.png'});
  }
  const name=await scene.locator('h2').innerText();
  const download=page.waitForEvent('download');
  await scene.getByRole('button',{name:'Simpan foto'}).click();
  expect((await download).suggestedFilename()).toContain('skyline');
  await page.keyboard.press('Escape');
  await expect(scene.locator('.sky-mini')).toBeVisible();
  await expect(scene.locator('h2')).toHaveText(name);
  await scene.locator('.sky-icons').click();
  await expect(scene.locator('aside')).toBeVisible();
  expect(await scene.locator('aside').evaluate(el=>el.scrollHeight-el.clientHeight)).toBeLessThan(3);
  expect(errors).toEqual([]);
});
