import { describe, it, expect } from 'vitest';
import { createRun, gameReducer } from '../src/game/reducer';
import { allCards, advanceContract, scoreHand, identifyHand, marketTarget } from '../src/game/engine';
import { CONSUMABLES, MARKET_MODIFIERS } from '../src/game/data';
import { examplePattern } from '../src/game/patterns';
import type { GameState } from '../src/game/types';

function start() {
  const run = createRun('trader', 9372);
  return { ...run, modifier: MARKET_MODIFIERS.find(m => m.id === 'SIDAK')! };
}
function single(state: GameState) {
  return gameReducer({ ...state, selectedIds: [state.player.hand[0].instanceId] }, { type: 'PLAYER_PLAY' });
}
function bank() {
  const run = start();
  return gameReducer({ ...run, player: { ...run.player, cash: 50, score: 10000 } }, { type: 'BANK' });
}

describe('market decisions', () => {
  it('spends one discard before the first play and settles repeat once at the preview price', () => {
    const signed = gameReducer(start(), { type: 'SIGN', kind: 'repeat' });
    expect(signed.player.discardsLeft).toBe(2);
    expect(gameReducer(signed, { type: 'SIGN', kind: 'variety' })).toBe(signed);
    const first = single(signed);
    const preview = scoreHand([first.player.hand[0]], [], first);
    const second = single(first);
    expect(preview.contractBonus).toBe(1.5);
    expect(second.lastPlayerScore).toEqual(preview);
    expect(second.contract?.complete).toBe(true);
    expect(single(second).lastPlayerScore?.contractBonus).toBeUndefined();
    const late = single(start());
    expect(gameReducer(late, { type: 'SIGN', kind: 'repeat' })).toBe(late);
  });
  it('resets a repeat on a zero hand, ignores duplicate variety patterns and pays exactly once', () => {
    expect(advanceContract({ kind:'repeat', patterns:['PAIR'], complete:false }, 'PAIR', 0)?.patterns).toEqual([]);
    const contract = advanceContract({ kind:'variety', patterns:['PAIR','FLUSH'], complete:false }, 'PAIR', 1)!;
    expect(contract.patterns).toHaveLength(2);
    const first = single({ ...start(), contract });
    expect(first.lastPlayerScore?.contractBonus).toBe(1.25);
    expect(first.player.cash).toBe(6);
    expect(single(first).player.cash).toBe(6);
  });
  it('allows early settlement only on a cleared nonfinal market and pays after interest', () => {
    const run = start();
    expect(gameReducer(run, { type:'BANK' })).toBe(run);
    const cleared = { ...run, player: { ...run.player, score: marketTarget(1, run.difficulty, run.modifier), handsLeft: 2 } };
    const settled = gameReducer(cleared, { type:'BANK' });
    expect(settled.player.cash).toBe(11);
    expect(settled.runScore).toBe(cleared.player.score);
    expect(gameReducer(settled, { type:'BANK' })).toBe(settled);
    expect(gameReducer(settled, { type:'NEXT_ROUND' }).banked).toBeUndefined();
    const final = { ...cleared, round: 8, player: { ...cleared.player, score: 100000 } };
    expect(gameReducer(final, { type:'BANK' })).toBe(final);
  });
  it('keeps purchases unique and preserves service limits after rerolling', () => {
    const first = gameReducer(bank(), { type:'BUY_ACQUISITION' });
    const second = gameReducer(first, { type:'BUY_ACQUISITION' });
    const all = allCards(second.player);
    expect(new Set(all.map(c => c.instanceId)).size).toBe(all.length);
    const renovated = gameReducer(second, { type:'RENOVATE', cardId: all[0].instanceId });
    const sold = gameReducer(renovated, { type:'LIQUIDATE', cardId: all[1].instanceId });
    const rolled = gameReducer(sold, { type:'REROLL_SHOP' });
    expect(rolled.shop).toMatchObject({ renovations:1, liquidated:true, rerollCost:3 });
  });
  it('consumes only one stacked item and never removes the last playable cards', () => {
    const run = start();
    const extra = CONSUMABLES.find(c => c.id === 'UANG_PELICIN')!;
    const stacked = { ...run, player: { ...run.player, consumables:[extra,extra] } };
    expect(gameReducer(stacked, { type:'USE_CONSUMABLE', consumableId:extra.id }).player.consumables).toEqual([extra]);
    const tool = CONSUMABLES.find(c => c.id === 'SITA')!;
    const low = { ...run, selectedIds:run.player.hand.slice(0,3).map(c=>c.instanceId),
      player:{ ...run.player, drawPile:[], consumables:[tool] } };
    expect(gameReducer(low, { type:'USE_CONSUMABLE', consumableId:tool.id })).toBe(low);
  });
  it('only suggests legal scoring patterns and keeps choices editable across seeds', () => {
    for (let seed = 1; seed <= 120; seed++) {
      const run = createRun('trader', seed);
      const pattern = examplePattern(run.player.hand, run.modifier);
      if (pattern) {
        expect(['PAIR','HIGH_ASSET']).toContain(pattern.hand);
        expect(pattern.cards.length).toBeLessThanOrEqual(2);
        const ids = pattern.cards.map(c => c.instanceId);
        expect(identifyHand(pattern.cards)).toBe(pattern.hand);
        expect(scoreHand(pattern.cards, [], run).total).toBeGreaterThan(0);
        expect(gameReducer(run, {type:'SELECT_PATTERN',ids}).selectedIds).toEqual(ids);
      }
      expect(gameReducer(run, {type:'SELECT_PATTERN',ids:['missing']})).toBe(run);
    }
  });
});
