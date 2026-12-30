import { describe, expect, it } from 'vitest';
import { CARD_TEMPLATES, GROUPS, MARKET_MODIFIERS, TYCOONS } from '../src/game/data';
import { generateShop, makeCard, scoreHand } from '../src/game/engine';
import { DISTRICT_STEPS, districtLevels, PROJECTS, projectById } from '../src/game/projects';
import { createRun, gameReducer } from '../src/game/reducer';
import type { Card, GameState, GroupKey, ProjectId, ScoreBonus, ScoreContext } from '../src/game/types';

const card = (group: GroupKey, rank: number) =>
  makeCard(CARD_TEMPLATES.find(c => c.group === group && c.rank === rank)!, 'test');
const homes = Array.from({ length: 10 }, (_, index) => card('RESIDENTIAL', index + 1));
const lots = (cards: Card[]) => cards.map(({ id }) => ({ id, builds: 1, points: 10 }));
const transit = card('TRANSPORT', 6);
const shop = card('COMMERCIAL', 6);
const allColors = (Object.keys(GROUPS) as GroupKey[]).map(group => card(group, 6));
const flood = MARKET_MODIFIERS.find(m => m.id === 'BANJIR')!;
const fair = MARKET_MODIFIERS.find(m => m.id === 'MUSIM_KAWIN')!;
const neutral = MARKET_MODIFIERS.find(m => m.id === 'REKLAMASI')!;

describe('districts', () => {
  it('counts distinct assets, independent of builds and other colors', () => {
    expect(DISTRICT_STEPS).toEqual([3, 6, 10]);
    expect(districtLevels().RESIDENTIAL).toEqual({ built: 0, level: 0, next: 3, chips: 0 });
    for (let built = 1; built <= homes.length; built++) {
      const city = lots([...homes.slice(0, built), homes[0], shop]);
      city[0].builds = 30;
      const level = [3, 6, 10].filter(n => built >= n).length;
      expect(districtLevels(city).RESIDENTIAL).toEqual({ built, level, next: DISTRICT_STEPS[level] ?? null, chips: 5 * level });
      expect(districtLevels(city).COMMERCIAL.built).toBe(1);
    }
  });

  it('pays per earning card and groups payouts by district', () => {
    const city = lots(homes);
    const cards = [homes[4], homes[5], shop];
    expect(scoreHand(cards, [], { city }).bonuses).toEqual([
      { source: 'district', id: 'RESIDENTIAL', name: GROUPS.RESIDENTIAL.label, chips: 30 },
    ]);
    expect(scoreHand(cards, [], { city, modifier: flood }).bonusChips).toBe(0);
  });

  it('unlocks a new level only after scoring the threshold hand', () => {
    const run = createRun('trader', 123);
    const state = { ...run, modifier: neutral, city: lots(homes.slice(0, 2)),
      player: { ...run.player, hand: homes.slice(2, 6) }, selectedIds: [homes[2].instanceId] };
    const played = gameReducer(state, { type: 'PLAYER_PLAY' });
    expect(played.lastPlayerScore?.bonusChips).toBe(0);
    expect(scoreHand([homes[3]], [], played).bonusChips).toBe(5);
  });
});

describe('project effects', () => {
  const cases: [ProjectId, Card[], Card[], Partial<ScoreBonus>, ScoreContext?][] = [
    ['tod', [homes[0], transit], [homes[0], shop], { mult: 2 }],
    ['kota-15', allColors, allColors.slice(1), { xmult: 1.8 }],
    ['kampung', [homes[0], homes[3]], [homes[4]], { chips: 60 }],
    ['superblok', [homes[0]], [homes[1]], { chips: 24 }, { city: [{ id: homes[0].id, builds: 3, points: 30 }] }],
    ['pasar-malam', [homes[0]], [homes[0]], { xmult: 2 }, { handsLeft: 1 }],
    ['polder', [homes[4], shop], [shop], { chips: 25 }, { modifier: flood }],
    ['cfd', [shop], [shop, transit], { xmult: 1.5 }],
    ['pasar-tumpah', homes.slice(0, 3), homes.slice(0, 4), { mult: 4 }],
    ['rusun', [homes[5], shop, homes[3], card('COMMERCIAL', 4)], [homes[5], shop], { chips: 100 }],
    ['ring-road', homes.slice(0, 5), homes.slice(0, 4), { xmult: 2 }],
    ['sentra', homes.slice(0, 3), [homes[0], homes[1], shop], { mult: 2 }],
    ['kota-baru', [homes[0], shop], [shop], { chips: 35 }, { city: lots([shop]) }],
  ];
  it('covers the entire bilingual catalogue', () => {
    expect(PROJECTS.map(p => p.id)).toEqual(cases.map(([id]) => id));
    expect(new Set(PROJECTS.map(p => p.id)).size).toBe(12);
    expect(projectById('unknown')).toBeUndefined();
    for (const project of PROJECTS) {
      for (const copy of [project, project.en]) {
        expect(copy.name.length).toBeGreaterThan(0);
        expect(copy.description.length).toBeLessThan(70);
        expect(copy.description).not.toMatch(/[-–—]/);
      }
    }
  });

  it.each(cases)('only awards %s for a qualifying play', (id, yes, no, bonus, context) => {
    const options = { ...context, projects: [id] };
    const score = scoreHand(yes, [], options);
    expect(score.bonuses).toEqual([{ source: 'project', id, name: projectById(id)!.name, ...bonus }]);
    expect(score.total).toBeGreaterThan(scoreHand(yes, [], context).total);
    expect(scoreHand(no, [], { ...options, handsLeft: 2 }).bonuses).toBeUndefined();
  });

  it('refunds individual losses without canceling event gains or paying districts on zero chip cards', () => {
    const cards = [homes[4], shop];
    const ctx: ScoreContext = { city: lots(homes.slice(0, 3)), projects: ['polder'] };
    expect(scoreHand(cards, [], { ...ctx, modifier: fair })).toMatchObject({ cardChips: 80, bonusChips: 10 });
    expect(scoreHand(cards, [], { ...ctx, modifier: flood })).toMatchObject({ cardChips: 30, bonusChips: 25 });
    const run = createRun();
    const played = gameReducer({ ...run, ...ctx, modifier: flood, player: { ...run.player, hand: cards },
      selectedIds: cards.map(c => c.instanceId) }, { type: 'PLAYER_PLAY' });
    expect(played.city?.some(l => l.id === homes[4].id)).toBe(true);
  });

  it('matches the last hand preview with each district, project and helper listed once', () => {
    const run = createRun('trader', 2026);
    const cards = [homes[5], transit];
    const tycoons = ['makelar-tanah', 'pak-notaris'].map(id => TYCOONS.find(t => t.id === id)!);
    const state: GameState = { ...run, round: 4, modifier: neutral, city: lots(homes), projects: ['tod', 'pasar-malam'],
      player: { ...run.player, hand: cards, handsLeft: 1, tycoons }, selectedIds: cards.map(c => c.instanceId) };
    const preview = scoreHand(cards, tycoons, state);
    expect(preview.bonuses?.map(b => b.id)).toEqual(['RESIDENTIAL', 'tod', 'pasar-malam', 'makelar-tanah', 'pak-notaris']);
    expect(preview.bonuses?.at(-1)?.xmult).toBeCloseTo(1.5 * 1.39);
    expect(preview.total).toBe(Math.floor((60 + 15) * (2 + 2 + 3) * 2 * 1.39 * 1.5 * 1.39));
    expect(gameReducer(state, { type: 'PLAYER_PLAY' }).lastPlayerScore).toEqual(preview);
  });

  it('leaves project and district bonuses active during inspections', () => {
    const modifier = MARKET_MODIFIERS.find(m => m.id === 'SIDAK')!;
    const score = scoreHand([homes[4]], TYCOONS, { modifier, city: lots(homes), projects: ['pasar-tumpah'] });
    expect(score.bonuses?.map(b => b.source)).toEqual(['district', 'project']);
    expect(score.total).toBe((25 + 15) * (1 + 4));
  });

  it('ignores all city progress in a duel, including on the final play', () => {
    const cards = homes.slice(0, 5);
    const duel = { quick: true, modifier: flood, player: { handsLeft: 1 } };
    expect(scoreHand(cards, [], { ...duel, city: lots(homes), projects: PROJECTS.map(p => p.id) }))
      .toEqual(scoreHand(cards, [], duel));
  });
});

function clearMarket(state: GameState) {
  return gameReducer({ ...state, player: { ...state.player, score: 1_000_000 } }, { type: 'BANK' });
}

describe('project draft', () => {
  it('offers three unowned picks after markets 1, 3 and 5 without spending gameplay randomness', () => {
    let run = createRun('trader', 9876);
    for (let round = 1; round <= 7; round++) {
      const market = clearMarket(run);
      const generated = generateShop(run.player.tycoons, run.rngState);
      expect(market.shop).toEqual(generated.shop);
      expect(market.rngState).toEqual(generated.rngState);
      if (![1, 3, 5].includes(round)) {
        expect(market.projectOffer).toBeUndefined();
        run = gameReducer(market, { type: 'NEXT_ROUND' });
        continue;
      }
      const offer = market.projectOffer!;
      expect(offer).toHaveLength(3);
      expect(new Set(offer).size).toBe(3);
      expect(offer.every(id => !market.projects?.includes(id))).toBe(true);
      expect(clearMarket({ ...run, rngState: 1 }).projectOffer).toEqual(offer);
      expect(gameReducer(market, { type: 'REROLL_SHOP' }).projectOffer).toEqual(offer);
      const invalid = PROJECTS.find(p => !offer.includes(p.id))!.id;
      expect(gameReducer(market, { type: 'CHOOSE_PROJECT', projectId: invalid })).toBe(market);
      const action = { type: 'CHOOSE_PROJECT', projectId: offer[0] } as const;
      expect(gameReducer(run, action)).toBe(run);
      const chosen = gameReducer(market, action);
      expect(chosen.projects).toEqual([...(market.projects ?? []), offer[0]]);
      expect(chosen.projectOffer).toBeUndefined();
      expect(chosen.player.cash).toBe(market.player.cash);
      expect(gameReducer(chosen, action)).toBe(chosen);
      const skipped = gameReducer(market, { type: 'NEXT_ROUND' });
      expect(skipped.projectOffer).toBeUndefined();
      expect(skipped.projects).toEqual(run.projects);
      run = gameReducer(chosen, { type: 'NEXT_ROUND' });
      expect(run.player).toEqual(skipped.player);
      expect(run.modifier).toEqual(skipped.modifier);
    }
    expect(run.projects).toHaveLength(3);
  });

  it('also drafts on normal settlement and varies offers with the seed', () => {
    const offers = new Set<string>();
    for (let seed = 1; seed <= 8; seed++) {
      const state = createRun('trader', seed);
      const shop = gameReducer({ ...state, selectedIds: [state.player.hand[0].instanceId],
        player: { ...state.player, handsLeft: 1, score: 5000 } }, { type: 'PLAYER_PLAY' });
      expect(shop.projectOffer).toEqual(clearMarket(state).projectOffer);
      offers.add(shop.projectOffer!.join());
    }
    expect(offers.size).toBeGreaterThan(1);
  });
});
