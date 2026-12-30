import { describe, expect, it } from 'vitest';
import { MARKET_DIFFICULTY, MARKET_TARGETS, marketTarget, MAX_TYCOONS, priceFor, scoreHand } from '../src/game/engine';
import { PROJECTS } from '../src/game/projects';
import { createRun, gameReducer } from '../src/game/reducer';
import type { Card, Difficulty, GameState, ProjectId } from '../src/game/types';

/**
 * Headless balance harness.
 *
 * Plays deterministic greedy-best-hand runs and reports how often each market
 * is cleared at every difficulty. This is the evidence used to tune
 * MARKET_TARGETS: if a specific round shows a wall, it shows up here as a
 * collapse in the per-round clear rate.
 */

const RUNS = 120;
const MAX_SELECTION = 5;

/** Every non-empty subset of up to five cards, as index lists. */
function subsets(size: number): number[][] {
  const output: number[][] = [];
  const walk = (start: number, current: number[]) => {
    if (current.length > 0) output.push([...current]);
    if (current.length === MAX_SELECTION) return;
    for (let index = start; index < size; index += 1) {
      current.push(index);
      walk(index + 1, current);
      current.pop();
    }
  };
  walk(0, []);
  return output;
}

const SUBSETS_BY_SIZE = new Map<number, number[][]>();
function subsetsFor(size: number): number[][] {
  let cached = SUBSETS_BY_SIZE.get(size);
  if (!cached) { cached = subsets(size); SUBSETS_BY_SIZE.set(size, cached); }
  return cached;
}

function bestPlay(state: GameState): { cards: Card[]; total: number } {
  const { hand, tycoons } = state.player;
  let best: { cards: Card[]; total: number } = { cards: [], total: -1 };
  for (const indices of subsetsFor(hand.length)) {
    const cards = indices.map((index) => hand[index]);
    const total = scoreHand(cards, tycoons, state).total;
    if (total > best.total) best = { cards, total };
  }
  return best;
}

function select(state: GameState, cards: Card[]): GameState {
  return cards.reduce((current, card) => gameReducer(current, { type: 'TOGGLE_CARD', cardId: card.instanceId }), state);
}

/** Cards the best play does not use, worst first — the natural discard set. */
function deadWeight(hand: Card[], keep: Card[]): Card[] {
  const kept = new Set(keep.map((card) => card.instanceId));
  return hand
    .filter((card) => !kept.has(card.instanceId))
    .sort((a, b) => (a.chips + a.bonus) - (b.chips + b.bonus))
    .slice(0, MAX_SELECTION);
}

/**
 * `skilled` uses discards and buys helpers; `naive` never discards and never
 * shops, which brackets the range of play the targets have to survive.
 */
type Policy = 'skilled' | 'naive' | 'repeat' | 'variety' | 'bank';

function playRound(state: GameState, policy: Policy): GameState {
  let current = policy === 'repeat' || policy === 'variety'
    ? gameReducer(state, { type:'SIGN', kind:policy }) : state;
  while (current.phase === 'playing' && current.player.handsLeft > 0) {
    const target = marketTarget(current.round, current.difficulty, current.modifier);
    const needed = Math.max(0, target - current.player.score);
    if (policy === 'bank' && !needed && current.round < MARKET_TARGETS.length) {
      return gameReducer(current, { type:'BANK' });
    }
    const pace = needed / current.player.handsLeft;
    let best = bestPlay(current);

    // Redraw while the best available hand is well short of the pace we need.
    while (policy !== 'naive' && current.player.discardsLeft > 0 && best.total < pace * 0.85) {
      const junk = deadWeight(current.player.hand, best.cards);
      if (!junk.length) break;
      const after = gameReducer(select(current, junk), { type: 'PLAYER_DISCARD' });
      if (after === current) break;
      current = after;
      best = bestPlay(current);
    }

    current = gameReducer(select(current, best.cards), { type: 'PLAYER_PLAY' });
  }
  return current;
}

/** Spend down: cheapest useful Tycoon first, then renovate the best deed. */
function shopTurn(state: GameState, policy: Policy, preferred?: ProjectId): GameState {
  let current = state;
  if (policy === 'naive') return gameReducer(current, { type: 'NEXT_ROUND' });
  if (current.projectOffer?.length) {
    // Favor flexible multipliers, then specialize in replays as the map fills.
    const priority: ProjectId[] = [
      ...(preferred ? [preferred] : []), 'tod', 'sentra', 'pasar-malam',
      (current.city?.length ?? 0) >= 30 ? 'superblok' : 'kota-baru',
      'cfd', 'kota-15', 'rusun', 'ring-road', 'kampung', 'pasar-tumpah', 'superblok', 'polder', 'kota-baru',
    ];
    const projectId = priority.find(id => current.projectOffer?.includes(id))!;
    current = gameReducer(current, { type: 'CHOOSE_PROJECT', projectId });
  }
  const offers = [...(current.shop?.tycoons ?? [])].sort((a, b) => a.cost - b.cost);
  for (const tycoon of offers) {
    if (current.player.tycoons.length >= MAX_TYCOONS) break;
    if (current.player.cash < priceFor(current.player, tycoon.cost)) continue;
    current = gameReducer(current, { type: 'BUY_TYCOON', tycoonId: tycoon.id });
  }
  const richest = [...current.player.hand, ...current.player.drawPile, ...current.player.discardPile]
    .sort((a, b) => (b.chips + b.bonus) - (a.chips + a.bonus))[0];
  if (richest && current.player.cash >= priceFor(current.player, 4)) {
    current = gameReducer(current, { type: 'RENOVATE', cardId: richest.instanceId });
  }
  return gameReducer(current, { type: 'NEXT_ROUND' });
}

interface RunOutcome { reached: number; won: boolean }

function simulate(difficulty: Difficulty, seed: number, policy: Policy, preferred?: ProjectId): RunOutcome {
  let state = createRun(difficulty, seed);
  for (let guard = 0; guard < 32; guard += 1) {
    if (state.phase === 'playing') { state = playRound(state, policy); continue; }
    if (state.phase === 'shop') { state = shopTurn(state, policy, preferred); continue; }
    break;
  }
  return { reached: state.phase === 'victory' ? MARKET_TARGETS.length : state.round - 1, won: state.phase === 'victory' };
}

interface Report { difficulty: Difficulty; policy: Policy; clearedPerRound: number[]; winRate: number }

function report(difficulty: Difficulty, policy: Policy, preferred?: ProjectId, runs = RUNS): Report {
  const clearedPerRound = new Array(MARKET_TARGETS.length).fill(0);
  let wins = 0;
  for (let seed = 1; seed <= runs; seed += 1) {
    const outcome = simulate(difficulty, seed * 7919, policy, preferred);
    for (let round = 0; round < outcome.reached; round += 1) clearedPerRound[round] += 1;
    if (outcome.won) wins += 1;
  }
  return { difficulty, policy, clearedPerRound: clearedPerRound.map((count) => count / runs), winRate: wins / runs };
}

const DIFFICULTIES: Difficulty[] = ['casual', 'trader', 'tycoon'];

describe('market target balance', () => {
  const skilled = DIFFICULTIES.map((difficulty) => report(difficulty, 'skilled'));
  const naive = DIFFICULTIES.map((difficulty) => report(difficulty, 'naive'));

  it('reports clear rates per difficulty and policy', () => {
    const line = (result: Report) => {
      const perRound = result.clearedPerRound.map((rate, index) => `M${index + 1} ${(rate * 100).toFixed(0).padStart(3)}%`).join(' ');
      return `  ${MARKET_DIFFICULTY[result.difficulty].label.padEnd(11)} win ${(result.winRate * 100).toFixed(0).padStart(3)}%  ${perRound}`;
    };
    console.log([
      `\nbest-hand simulation, ${RUNS} deterministic seeds per difficulty`,
      'skilled (discards, projects and Tycoons):',
      ...skilled.map(line),
      'naive (never discards, never shops):',
      ...naive.map(line),
      '',
    ].join('\n'));
    expect(skilled).toHaveLength(3);
  }, 120_000);

  it('keeps the intended skill-and-stakes bands', () => {
    const [street, market, highStakes] = skilled;
    const [, naiveMarket] = naive;
    expect(street.winRate, 'Street skilled win rate').toBeGreaterThanOrEqual(0.75);
    expect(street.winRate, 'Street skilled win rate').toBeLessThanOrEqual(0.88);
    expect(market.winRate, 'Market skilled win rate').toBeGreaterThanOrEqual(0.55);
    expect(market.winRate, 'Market skilled win rate').toBeLessThanOrEqual(0.68);
    expect(highStakes.winRate, 'High Stakes skilled win rate').toBeGreaterThanOrEqual(0.18);
    expect(highStakes.winRate, 'High Stakes skilled win rate').toBeLessThanOrEqual(0.30);
    expect(naiveMarket.winRate, 'Market naive win rate').toBeLessThan(0.15);
  }, 120_000);

  it('rewards discards and Tycoon hires over naive play', () => {
    DIFFICULTIES.forEach((_, index) => {
      expect(skilled[index].winRate).toBeGreaterThanOrEqual(naive[index].winRate);
    });
  }, 120_000);

  it('gets no easier as difficulty rises', () => {
    [skilled, naive].forEach(([casual, trader, tycoon]) => {
      expect(casual.winRate).toBeGreaterThanOrEqual(trader.winRate);
      expect(trader.winRate).toBeGreaterThanOrEqual(tycoon.winRate);
    });
  }, 120_000);

  it('has no single round that walls the run off', () => {
    skilled.forEach((result) => {
      result.clearedPerRound.forEach((rate, index) => {
        const previous = index ? result.clearedPerRound[index - 1] : 1;
        expect(rate / previous, `${result.difficulty} market ${index + 1} survival`).toBeGreaterThan(0.65);
      });
    });
  }, 120_000);
});

// Greedy play with no forward search. Compare optional decisions with the same
// shuffles, hand evaluation, purchase order and discard policy as the baseline.
it('keeps optional strategies viable without guaranteeing a Market win', () => {
  for (const strategy of ['repeat', 'variety', 'bank'] as const) {
    const rate = report('trader', strategy, undefined, process.env.DECK_PROJECT_SWEEP ? RUNS : 24).winRate;
    console.log(strategy, Math.round(rate * 100) + '%');
    expect(rate).toBeGreaterThan(0.25);
    expect(rate).toBeLessThan(0.95);
  }
}, 120_000);

// DECK_PROJECT_SWEEP=1 npx vitest run tests/balance.test.ts
if (process.env.DECK_PROJECT_SWEEP) {
  it('checks each first choice against the mean on identical Market seeds', () => {
    const rates = PROJECTS.map(({ id }) => ({ id, rate: report('trader', 'skilled', id).winRate }));
    const mean = rates.reduce((sum, p) => sum + p.rate, 0) / rates.length;
    console.table(rates);
    console.log('Mean', mean);
    for (const { id, rate } of rates) expect(rate - mean, id).toBeLessThanOrEqual(0.12);
  }, 120_000);
}
