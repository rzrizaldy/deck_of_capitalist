import { expect, test, type Page } from '@playwright/test';
import { createRun,gameReducer } from '../../src/game/reducer';
import { SAVE_KEY } from '../../src/game/persistence';
import { TYCOONS } from '../../src/game/data';
import type { GameState } from '../../src/game/types';

// Check rendered glyph boxes, including labels that were previously ellipsized.
async function clipped(page:Page) {
  return page.evaluate(async()=>{
    await document.fonts.ready;
    const hidden=(value:string)=>['hidden','clip'].includes(value);
    const problems=new Set<string>();
    const root=document.querySelector('.game-frame')!;
    const scanner=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
    while(scanner.nextNode()) {
      const text=scanner.currentNode;
      const label=text.textContent?.trim();
      const parent=text.parentElement;
      if(!parent || !label || getComputedStyle(parent).visibility==='hidden' || parent.closest('textarea')) continue;
      const range=document.createRange();
      range.selectNodeContents(text);
      const rects=[...range.getClientRects()].filter(r=>r.width>1&&r.height>1);
      if(!rects.length)continue;
      let ancestor:HTMLElement|null=parent;
      while(ancestor) {
        const css=getComputedStyle(ancestor);
        if(css.overflowY==='auto'||css.overflowY==='scroll') break;
        const rect=ancestor.getBoundingClientRect();
        if(rects.some(r=>
          (hidden(css.overflowX) && (r.left<rect.left-1.8||r.right>rect.right+1.8)) ||
          (hidden(css.overflowY) && (r.top<rect.top-1.8||r.bottom>rect.bottom+1.8)))) {
          problems.add((ancestor.className||ancestor.tagName)+' / '+label.slice(0,45));
          break;
        }
        ancestor=ancestor.parentElement;
      }
    }
    return [...problems];
  });
}

for(const locale of ['id','en']){
  test('captions and actions stay inside their panels in '+locale,async({page},info)=>{
    test.setTimeout(120000);
    const desktop=info.project.name==='desktop';
    const sizes=desktop?[[1440,702],[1366,768],[1024,768],[900,540]]:[[568,320],[640,360],[740,360],[844,390],[932,430]];
    const issues:Record<string,string[]>={};
    const check=async(screen:string)=>{
      const bad=await clipped(page);
      if(bad.length)issues[screen]=bad;
      if(process.env.DECK_AUDIT && bad.length) await page.locator('.game-frame').screenshot({
        path:process.env.DECK_AUDIT+'/'+locale+'-'+screen+'.png',animations:'disabled',
      });
    };
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.addInitScript(l=>localStorage.setItem('doc-locale',l),locale);
    await page.goto('./');
    const resume=async(state:GameState)=>{
      await page.evaluate(({key,state})=>localStorage.setItem(key,JSON.stringify({version:2,state})),{key:SAVE_KEY,state});
      await page.reload();
      await page.locator('.menu-actions .secondary').click();
    };
    for(const [width,height] of sizes) {
      await page.setViewportSize({width,height});
      await page.reload();
      await check(width+'menu');
      await page.locator('.menu-actions .primary').click();
      await check(width+'intro');
      const run=createRun('trader',width);
      const deck=[...run.player.hand,...run.player.drawPile].sort((a,b)=>b.name.length-a.name.length);
      run.player.hand=deck.slice(0,8);
      run.player.drawPile=deck.slice(8);
      run.player.tycoons=[...TYCOONS].sort((a,b)=>b.name.length-a.name.length).slice(0,5);
      await resume(run);
      await check(width+'table');
      await page.keyboard.press('1');
      await check(width+'selected');
      const next={...run,player:{...run.player,tycoons:[],handsLeft:1,score:2000}};
      const shop=gameReducer({...next,selectedIds:[next.player.hand[0].instanceId]},{type:'PLAYER_PLAY'});
      expect(shop.phase).toBe('shop');
      shop.shop!.tycoons=[...TYCOONS].sort((a,b)=>b.description.length-a.description.length).slice(0,3);
      await resume(shop);
      await check(width+'projects');
      await page.locator('.project-skip').click();
      await check(width+'shop');
    }
    expect(issues).toEqual({});
  });
}
