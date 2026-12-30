import { it,expect } from 'vitest';
import { readInvite,dealCode,duelCode,featuredDeal,openingScore,readDeal } from '../src/game/deal';
import { createRun, gameReducer } from '../src/game/reducer';
import { findPatterns } from './benchmark';
import { gameTarget,scoreHand } from '../src/game/engine';
import type { GameState } from '../src/game/types';

function runDuel(rivalScore?:number) {
  const intro=gameReducer(createRun(),{type:'NEW_RUN',...featuredDeal(),rivalScore});
  let state=gameReducer(intro,{type:'BEGIN_RUN'});
  const history: GameState[]=[];
  expect(state.quick && state.challenge).toBe(true);
  expect(state.player.handsLeft).toBe(4);
  state=gameReducer(state,{type:'SIGN',kind:'variety'});
  for(let i=0;i<4;i++) {
    const pattern=findPatterns(state.player.hand,state.modifier)[0];
    expect(pattern).toBeDefined();
    const score=scoreHand(pattern.cards,[],state);
    const chosen=gameReducer(state,{type:'SELECT_PATTERN',ids:pattern.cards.map(c=>c.instanceId)});
    state=gameReducer(chosen,{type:'PLAYER_PLAY'});
    history.push(state);
    expect(state.lastPlayerScore?.total).toBe(score.total);
    if(i<3) {
      expect(state.phase).toBe('playing');
      expect(gameReducer(state,{type:'BANK'})).toBe(state);
    }
  }
  return {history,state};
}

it('replays the featured deal and score identically, including a tied duel',()=>{
  const {history,state}=runDuel();
  expect(state.player.handsLeft).toBe(0);
  expect(state.runScore).toBe(openingScore);
  expect(state.phase).toBe(state.runScore>=gameTarget(state)?'victory':'gameover');
  expect(state.shop).toBeNull();
  expect(state.runScore).toBe(state.player.score);
  expect(state.city?.reduce((s,lot)=>s+lot.points,0)).toBe(state.runScore);
  const tied=runDuel(state.runScore);
  expect(tied.state.runScore).toBe(state.runScore);
  expect(tied.history.map(step=>step.lastPlayedCards)).toEqual(history.map(step=>step.lastPlayedCards));
  expect(gameTarget(tied.state)).toBe(state.runScore+1);
  expect(runDuel(state.runScore-1).state.phase).toBe('victory');
  expect(runDuel(state.runScore+1).state.phase).toBe('gameover');
  if(process.env.DECK_PROOF) console.log(JSON.stringify({
    deal:dealCode(state), code:duelCode(state,state.runScore), points:state.runScore, assets:state.city?.length,
    plays:history.map(h=>[h.lastPlayerScore?.hand,h.lastPlayerScore?.total,h.lastPlayerScore?.contractBonus]),
  }));
});

it('accepts a whole message, rejects ambiguous codes and never changes mode on a replay',()=>{
  const deal=featuredDeal();
  const code=duelCode(deal,1642);
  expect(readDeal(dealCode(deal))).toEqual(deal);
  expect(readInvite('A game · 4 hands\nCan you beat 1642?\nChallenges → '+code+'\nhttps://example.invalid/#deal='+code)).toEqual({...deal,rivalScore:1642});
  expect(readInvite('https://example.invalid/#deal='+code)).toEqual({...deal,rivalScore:1642});
  expect(readInvite(code+' '+dealCode({...deal,seed:242}))).toBeNull();
  expect(readInvite('A'.repeat(1030)+code)).toBeNull();
});
