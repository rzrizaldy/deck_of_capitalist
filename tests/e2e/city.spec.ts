import { expect, test } from '@playwright/test';
import { createRun, gameReducer } from '../../src/game/reducer';
import { SAVE_KEY } from '../../src/game/persistence';
import { MARKET_MODIFIERS } from '../../src/game/data';

for(const software of [false,true]){
  test('build, orbit, inspect, photograph and restore city '+(software?'offline canvas':'automatic graphics'),async({page},info)=>{
    const errors:string[]=[];
    page.on('pageerror',error=>errors.push(error.message));
    let state=createRun('trader',237);
    state.modifier=MARKET_MODIFIERS.find(m=>m.id==='SIDAK')!;
    for(let i=0;i<3;i++){
      state=gameReducer(state,{type:'SELECT_PATTERN',ids:state.player.hand.slice(0,5).map(c=>c.instanceId)});
      state=gameReducer(state,{type:'PLAYER_PLAY'});
    }
    await page.addInitScript(({state,key,software})=>{
      if(software) {
        const get=HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext=function(this:HTMLCanvasElement, ...args:unknown[]){
          return String(args[0]).includes('webgl')?null:Reflect.apply(get,this,args);
        } as typeof get;
      }
      localStorage.setItem(key,JSON.stringify({version:2,state}));
      localStorage.setItem('doc-locale','en');
    },{state,key:SAVE_KEY,software});
    if(software) await page.setViewportSize({width:375,height:812});
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.goto('./');
    if(software) await page.getByRole('button',{name:'Rotate screen'}).click();
    await page.locator('.menu-actions .secondary').click();
    await page.getByRole('button',{name:/3D city/}).click();
    const scene=page.getByRole('dialog',{name:'3D city'});
    await expect(scene).toBeVisible();
    const model=scene.locator('canvas');
    if(software) await expect(model).toHaveAttribute('data-mode','canvas');
    await expect(scene.locator('header')).toContainText(state.player.score.toLocaleString('en-US'));
    await expect(scene.locator('nav span')).toContainText(String(state.city!.length));
    await expect.poll(()=>model.evaluate(el=>(el as HTMLCanvasElement).width)).toBeGreaterThan(320);
    const original=await scene.locator('h2').innerText();
    await scene.getByRole('button',{name:'Previous property'}).click();
    await expect(scene.locator('h2')).not.toHaveText(original);
    const take=async(suffix:string)=>{
      if(process.env.DECK_STILLS && !software) await page.locator('.game-frame').screenshot({
        path:process.env.DECK_STILLS+'/'+info.project.name+'-'+suffix+'.png',
      });
    };
    await take('07-city');
    await scene.getByRole('button',{name:'Rotate right'}).click();
    await scene.getByRole('button',{name:/Daylight|Night/}).click();
    await take('08-skyline');
    await scene.getByRole('button',{name:'Zoom in'}).click();
    await scene.getByRole('button',{name:'Fit city'}).click();
    const download=page.waitForEvent('download');
    await scene.getByRole('button',{name:'Save photo'}).click();
    const photo=await download;
    expect(photo.suggestedFilename()).toContain('skyline.png');
    const bytes=await (await photo.createReadStream()).toArray();
    const data=Buffer.concat(bytes);
    expect(data.readUInt32BE(16)).toBe(1600);
    expect(data.readUInt32BE(20)).toBe(1120);
    expect(data.length).toBeGreaterThan(45000);
    await page.keyboard.press('Escape');
    await expect(scene).toHaveCount(0);
    await expect(page.locator('.hand-cards .asset-card')).toHaveCount(8);
    expect(errors).toEqual([]);
  });
}
