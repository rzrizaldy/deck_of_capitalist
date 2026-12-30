import { expect, it } from 'vitest';
import { buildDistrict } from '../src/city/model';
import { buildLots, validLots } from '../src/game/city';
import { CARD_TEMPLATES, MARKET_MODIFIERS } from '../src/game/data';
import { createRun, gameReducer } from '../src/game/reducer';

it('only earning cards build, then each repeat adds value to the same lot', () => {
  const market = MARKET_MODIFIERS.find(m=>m.id==='BANJIR')!;
  const cards = ['RESIDENTIAL','COMMERCIAL','COMMERCIAL'].map((group,i)=>({
    ...CARD_TEMPLATES.find(t=>t.group===group && t.rank===i+1)!, instanceId:String(i), bonus:0,
  }));
  const first=buildLots([],cards,market,1001);
  expect(first).toEqual([{id:cards[1].id,builds:1,points:400},{id:cards[2].id,builds:1,points:601}]);
  const twice=buildLots(first,cards,market,205);
  expect(twice.reduce((n,plot)=>n+plot.points,0)).toBe(1206);
  expect(twice[0].builds).toBe(2);
  expect(first[0].builds).toBe(1);
  expect(validLots(twice)).toBeTruthy();
  expect(validLots(twice.concat(first))).toBe(false);
  expect(validLots([{id:'missing', builds:1,points:1}])).toBe(false);
  expect(validLots([{...first[0],points:Infinity}])).toBe(false);
  expect(buildLots(twice,cards,market,0)).toBe(twice);
});

it('keeps the city through reloads and round settlement, never rescores earlier cards', () => {
  for(let seed=0;seed<18;seed++) {
    let run=createRun('trader',seed);
    for(let n=1;n<=4;n++) {
      const chosen = run.player.hand.slice(0,n+1).map(c=>c.instanceId);
      run=gameReducer(gameReducer(run,{type:'SELECT_PATTERN', ids:chosen}),{type:'PLAYER_PLAY'});
      expect(run.city?.reduce((sum,p)=>sum+p.points,0)).toBe(run.player.score);
      expect(gameReducer(run,{type:'LOAD',state:run}).city).toEqual(run.city);
    }
    if(run.phase==='shop') expect(gameReducer(run,{type:'NEXT_ROUND'}).city).toEqual(run.city);
  }
});

it('fits every deed into a unique plot and keeps earlier streets fixed',()=>{
  const city=CARD_TEMPLATES.map((card,i)=>({id:card.id,builds:i%5+1,points:i*50+100}));
  const scene=buildDistrict(city,new Set());
  const first=buildDistrict(city.slice(0,6),new Set());
  expect(scene.plots.slice(0,6)).toEqual(first.plots);
  expect(new Set(scene.plots.map(p=>p.x+','+p.z)).size).toBe(city.length);
  expect(scene.faces.every(f=>f.vertices.every(p=>p.every(Number.isFinite)))).toBe(true);
  expect(scene.faces.length).toBeLessThan(25000);
});
