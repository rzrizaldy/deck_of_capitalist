import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { CARD_TEMPLATES } from '../../src/game/data';
import { SAVE_KEY } from '../../src/game/persistence';
import { dealCode, featuredDeal } from '../../src/game/deal';

async function still(page:Page, info:TestInfo, name:string) {
  const map=page.locator('.sky-map');
  await expect.poll(()=>map.locator('canvas').evaluate(el=>(el as HTMLCanvasElement).width)).toBeGreaterThan(320);
  await page.evaluate(()=>new Promise<void>(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
  if(process.env.DECK_STILLS) await map.screenshot({
    path:process.env.DECK_STILLS+'/'+info.project.name+'-'+name+'.png',animations:'disabled',
  });
  expect(await map.locator('aside').evaluate(el=>el.scrollHeight-el.clientHeight)).toBeLessThan(3);
}

test('a newcomer can turn every landmark, but cannot equip unearned rewards',async({page},info)=>{
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto('./');
  await page.getByRole('button',{name:'ID',exact:true}).click();
  await page.getByRole('button',{name:/Kota 3D/}).click();
  await expect(page.locator('.sky-map h2')).toHaveText('Monas');
  await expect(page.locator('.sky-map header')).toContainText('1 / 6');
  for(const [i,name] of ['Monas','Gedung Sate','Jembatan Ampera','Lawang Sewu','Stadion GBK','Borobudur'].entries()) {
    if(i)await page.getByRole('button',{name:'Ikon berikutnya'}).click();
    await expect(page.locator('.sky-map h2')).toHaveText(name);
    if(i)await expect(page.locator('.sky-download')).toBeDisabled();
    await still(page,info,'landmark-'+i);
  }
  await page.keyboard.press('Escape');
  await expect(page.locator('.sky-map')).toHaveCount(0);
});

test('one reference per deed, visible credits, transferable data and persistent skyline',async({page},info)=>{
  const errors:string[]=[];
  page.on('pageerror',error=>errors.push(error.message));
  const names=(CARD_TEMPLATES.length===52?
    ['Warung Tegal','Pasar Terapung','Kafe Kota Tua','Malioboro','Braga Bandung','Pasar Atas Bukittinggi','Kampung Naga','Whoosh','Kuningan','Stasiun Gambir','Institut Teknologi Bandung','Pasar Beringharjo','Universitas Indonesia']:
    ['Kampung Pesisir','Warung Tenda','Kios Pasar','Kafe Kemang','Menteng','Pelabuhan Tanjung Priok','Whoosh Rail','Kuningan Tower','Sudirman Exchange','Stasiun KRL','MRT Jakarta','Ruko Depok','Komplek Cibubur']);
  const lots=names.map((name,i)=>{
    const card=CARD_TEMPLATES.find(c=>c.name===name)!;
    return {id:card.id,points:20*(i+1),builds:i%3+1};
  });
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.addInitScript(({key,record})=>{
    localStorage.setItem('doc-locale','en');
    localStorage.setItem(key,JSON.stringify(record));
  },{key:SAVE_KEY+'-city',record:{code:dealCode(featuredDeal()),lots}});
  await page.goto('./');
  await page.getByRole('button',{name:/3D city/}).click();
  const scene=page.locator('.sky-map');
  await still(page,info,'table-collection');
  await scene.locator('.sky-icons').click();
  await expect(scene.locator('header')).toContainText('4 / 6');
  await scene.getByRole('button',{name:'Next landmark'}).click();
  await scene.getByRole('button',{name:'Place landmark'}).click();
  await expect(scene.locator('header')).toContainText('1,820');
  await scene.getByRole('button',{name:'Explore map'}).click();
  await still(page,info,'atlas-0');
  await scene.locator('.sky-source').click();
  await expect(page.locator('.sky-credits')).toContainText('ODbL');
  const download=page.waitForEvent('download');
  await page.getByRole('button',{name:'Download map data'}).click();
  const raw=JSON.parse(Buffer.concat(await (await (await download).createReadStream()).toArray()).toString());
  expect(raw.places.gambir.feature).toBe(28702844);
  await page.keyboard.press('Escape');
  await expect(page.locator('.sky-credits')).toHaveCount(0);
  for(let i=1;i<=4;i++) {
    await scene.getByRole('button',{name:'Previous property'}).click();
    await expect(scene.locator('h2')).toHaveText(names[names.length-i-1]);
    await still(page,info,'atlas-'+i);
  }
  await scene.getByRole('button',{name:'My city'}).click();
  await scene.locator('.sky-icons').click();
  await expect(scene.locator('h2')).toHaveText('Gedung Sate');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.reload();
  await page.getByRole('button',{name:/3D city/}).click();
  await scene.locator('.sky-icons').click();
  await expect(scene.locator('h2')).toHaveText('Gedung Sate');
  expect(errors).toEqual([]);
});
