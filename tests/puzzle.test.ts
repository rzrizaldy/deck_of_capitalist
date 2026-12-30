import { expect, it } from 'vitest';
import { featuredDeal, openingScore } from '../src/game/deal';
import { createRun,gameReducer } from '../src/game/reducer';
import { findPatterns } from './benchmark';

it('has a route above the opening table benchmark by saving or adding kickers',()=>{
  let high=0, route='';
  for (const kind of ['variety','repeat'] as const) {
    for(let mask=0;mask<128;mask++){
      let run=gameReducer(gameReducer(createRun(),{type:'NEW_RUN',...featuredDeal()}),{type:'BEGIN_RUN'});
      run=gameReducer(run,{type:'SIGN',kind});
      const record=[];
      for(let i=0;i<4;i++){
        const played=findPatterns(run.player.hand,run.modifier)[0].cards;
        const extra=run.player.hand.filter(c=>!played.includes(c)).sort((a,b)=>b.chips-a.chips);
        const add=mask & (1<<i) ? extra.slice(Math.floor(mask/16),Math.floor(mask/16)+5-played.length) : [];
        const ids=played.concat(add).map(c=>c.instanceId);
        run=gameReducer(gameReducer(run,{type:'SELECT_PATTERN',ids}),{type:'PLAYER_PLAY'});
        record.push({hand:run.lastPlayerScore?.hand,score:run.lastPlayerScore?.total,add:add.map(c=>c.name)});
      }
      if(run.runScore>high){high=run.runScore;route=JSON.stringify({kind,mask,record});}
    }
  }
  if(process.env.DECK_PROOF) console.log(high,route);
  expect(high).toBeGreaterThan(openingScore);
});
