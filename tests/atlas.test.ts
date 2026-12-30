import { expect,it } from 'vitest';
import { areaFor, measuredHeight, type Area } from '../src/city/atlas';
import { buildDistrict, buildIcon, buildNeighborhood } from '../src/city/model';
import { frame, project } from '../src/city/render';
import { icons } from '../src/city/collection';
import { CARD_TEMPLATES, MARKET_MODIFIERS } from '../src/game/data';
import { examplePattern } from '../src/game/patterns';

it('all properties have an inspectable, triangulated Indonesian source area',()=>{
  const scenes=new Set<Area>();
  for(const t of CARD_TEMPLATES) {
    const area=areaFor(t.name);
    expect(area,t.name).toBeDefined();
    expect(area.lat).toBeGreaterThan(-12);
    expect(area.lat).toBeLessThan(7);
    expect(area.lon).toBeGreaterThan(94);
    expect(area.lon).toBeLessThan(142);
    expect(area.buildings.length).toBeGreaterThan(0);
    if(area.feature)expect(area.buildings[0].way).toBe(area.feature);
    scenes.add(area);
  }
  expect(scenes.size).toBeGreaterThan(CARD_TEMPLATES.length*.94);
  for (const area of scenes) {
    expect(area.buildings.every(b=>b.way>0 && b.roof.length>0 && b.roof.length%3===0
      && b.roof.every(k=>k>=0 && k<b.ring.length/2) && (measuredHeight(b)??1)>0)).toBe(true);
    const scene=buildNeighborhood(area);
    expect(scene.faces.every(f=>f.vertices.every(v=>v.every(Number.isFinite))),area.label).toBe(true);
    expect(scene.highest).toBeGreaterThan(0);
  }
});

it('six landmark silhouettes fit in the gallery from every quadrant, even on a short phone',()=>{
  const lot={id:CARD_TEMPLATES[0].id,points:250,builds:1};
  for(const icon of icons) {
    const scene=buildIcon(icon);
    expect(scene.faces.length).toBeGreaterThan(1400);
    expect(scene.faces.length).toBeLessThan(22000);
    const city=buildDistrict([lot],new Set(),icon);
    expect(city.plots[0].points).toBe(lot.points);
    for(const yaw of [0,.45,1.91,3.85,5.68]) {
      const view=frame(scene,{yaw,tilt:.47,zoom:1,focus:0,time:3,night:false,selected:0},411,275);
      expect(scene.faces.every(f=>f.vertices.every(v=>{
        const [x,y]=project(v,view);
        return x>0 && x<411 && y>0 && y<275;
      })),icon.name).toBe(true);
    }
  }
});

it('offers one ordinary pair or modest single, leaving a four of a kind alone',()=>{
  const market=MARKET_MODIFIERS.find(m=>m.id==='SIDAK')!;
  const hand=[1,2,3,3,9,9,9,9].map((rank,i)=>({...CARD_TEMPLATES[i],rank,bonus:0,chips:rank,instanceId:String(i)}));
  const pair=examplePattern(hand,market)!;
  expect(pair.cards.map(c=>c.rank)).toEqual([3,3]);
  const high=hand.map((c,i)=>i===3?{...c,rank:4,chips:4}:c);
  const single=examplePattern(high,market)!;
  expect(single.cards.map(c=>c.rank)).toEqual([3]);
  expect(examplePattern([],market)).toBeNull();
});
