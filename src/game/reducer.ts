import { offerProjects } from './projects';
import { buildLots } from './city';
import {
  advanceContract, gameTarget, allCards, awardRound, chooseMarketModifier, createPlayer, deckSize, discardCards, emptyState, generateShop,
  makeCard, playCards, prepareMarket, priceFor, replaceCard, marketTarget, MAX_ROUNDS, MAX_TYCOONS, MIN_DECK_SIZE,
} from './engine';
import { storage } from './storage';
import { GROUPS, MARKET_MODIFIERS } from './data';
import type { GameAction, GameEvent, GameState } from './types';

function event(state: GameState, actor: GameEvent['actor'], message: string): GameEvent[] {
  const next = [...state.events, { id: `${state.round}-${state.events.length}-${state.rngState}`, actor, message }];
  return next.slice(-8);
}

export function createRun(
  difficulty: GameState['difficulty'] = 'trader',
  seed = Date.now() >>> 0,
  muted = false,
  companion: GameState['companion'] = 'gemoy',
): GameState {
  const player = createPlayer('player', seed);
  const market = chooseMarketModifier(player.rngState);
  const prepared = prepareMarket(player.side, market.rngState, market.modifier);
  return {
    version: 2,
    phase: 'playing',
    difficulty,
    companion,
    round: 1,
    seed,
    rngState: prepared.rngState,
    player: prepared.side,
    modifier: market.modifier,
    marketExile: prepared.exiled,
    selectedIds: [],
    shop: null,
    events: [{ id: 'opening', actor: 'system', message: `${market.modifier.name}: ${market.modifier.summary} Kejar ${marketTarget(1, difficulty, market.modifier).toLocaleString()} dalam empat tangan.` }],
    lastPlayerScore: null,
    lastPlayedCards: [],
    muted,
    runScore: 0, city: [],
    reshuffles: 0,
  };
}

const RESHUFFLE_NOTE = 'Buangan diacak balik ke dek.';

function uniqueId(state: GameState, base: string) {
  const ids = new Set([...allCards(state.player), ...state.marketExile].map(card => card.instanceId));
  let id = base;
  for (let i = 2; ids.has(id); i++) id = base + '-' + i;
  return id;
}

function completeRound(state: GameState, playerScore: GameState['lastPlayerScore']): GameState {
  const runScore = state.runScore + state.player.score;
  const target = gameTarget(state);
  if (state.quick) {
    return { ...state, phase: runScore >= target ? 'victory' : 'gameover',
      runScore, lastPlayerScore: playerScore, selectedIds: [] };
  }
  if (state.player.score < target) {
    return {
      ...state, phase: 'gameover', runScore, lastPlayerScore: playerScore,
      selectedIds: [],
      events: event(state, 'system', `Gagal tembus: ${state.player.score.toLocaleString()} / ${target.toLocaleString()}.`),
    };
  }
  if (state.round >= MAX_ROUNDS) {
    return {
      ...state, phase: 'victory', runScore, lastPlayerScore: playerScore,
      selectedIds: [],
      events: event(state, 'system', 'Pasar terakhir tembus. Jakarta nurut.'),
    };
  }
  const player = awardRound(state.player);
  const generated = generateShop(player.tycoons, state.rngState);
  return {
    ...state, phase: 'shop', player, shop: generated.shop, rngState: generated.rngState,
    projectOffer: offerProjects(state.seed, state.round, state.projects),
    runScore, selectedIds: [], lastPlayerScore: playerScore,
    events: event(state, 'system', 'Target tembus. Pasar Malam kebuka.'),
  };
}

export function gameReducer(state: GameState, action: GameAction): GameState {
  switch (action.type) {
    case 'NEW_RUN':
      if (action.quick) return { ...createRun('trader',action.seed,state.muted,action.companion),
        challenge:true, quick:true, rivalScore:action.rivalScore, phase:'intro' };
      return { ...createRun(action.difficulty, action.seed, state.muted, action.companion), challenge: action.challenge, rivalScore: action.rivalScore, phase: 'intro' };
    case 'BEGIN_RUN':
      return state.phase === 'intro' ? { ...state, phase: 'playing' } : state;
    case 'LOAD':
      return {
        ...action.state,
        muted: state.muted,
        difficulty: action.state.difficulty ?? 'trader',
        companion: action.state.companion ?? 'gemoy',
        modifier: action.state.modifier ?? emptyState().modifier,
        marketExile: action.state.marketExile ?? [],
        player: { ...action.state.player, consumables: action.state.player.consumables ?? [] },
        shop: action.state.shop ? { ...action.state.shop, consumables: action.state.shop.consumables ?? [] } : null,
        selectedIds: [],
        lastPlayedCards: action.state.lastPlayedCards ?? [],
        reshuffles: action.state.reshuffles ?? 0,
      };
    case 'GO_MENU':
      return { ...state, phase: 'menu', selectedIds: [] };
    case 'SET_MUTED':
      return { ...state, muted: action.muted };
    case 'SELECT_PATTERN':
      if (state.phase !== 'playing' || action.ids.length > 5 || new Set(action.ids).size !== action.ids.length ||
          !action.ids.every(id => state.player.hand.some(card => card.instanceId === id))) return state;
      return { ...state, selectedIds: [...action.ids] };
    case 'TOGGLE_CARD': {
      if (state.phase !== 'playing') return state;
      if (!state.player.hand.some(card => card.instanceId === action.cardId)) return state;
      const exists = state.selectedIds.includes(action.cardId);
      if (!exists && state.selectedIds.length >= 5) return state;
      return { ...state, selectedIds: exists ? state.selectedIds.filter((id) => id !== action.cardId) : [...state.selectedIds, action.cardId] };
    }
    case 'PLAYER_DISCARD': {
      if (state.phase !== 'playing' || state.selectedIds.length === 0 || state.player.discardsLeft < 1) return state;
      try {
        const result = discardCards(state.player, state.selectedIds, state.rngState);
        const message = `Buang ${state.selectedIds.length} aset.`;
        return {
          ...state, player: result.side, rngState: result.rngState, selectedIds: [],
          reshuffles: state.reshuffles + (result.reshuffled ? 1 : 0),
          events: event(state, 'player', result.reshuffled ? `${message} ${RESHUFFLE_NOTE}` : message),
        };
      } catch { return state; }
    }
    case 'SIGN': {
      if (state.phase !== 'playing' || state.contract || state.lastPlayerScore || state.player.discardsLeft < 1) return state;
      return { ...state, contract: { kind: action.kind, patterns: [], complete: false },
        player: { ...state.player, discardsLeft: state.player.discardsLeft - 1 } };
    }
    case 'BANK': {
      if (state.phase !== 'playing' || state.quick || state.round >= MAX_ROUNDS ||
        state.player.score < marketTarget(state.round, state.difficulty, state.modifier)) return state;
      const settled = completeRound(state, state.lastPlayerScore);
      // Pay after interest, so the advertised payout is exact.
      return { ...settled, banked: state.player.handsLeft,
        player: { ...settled.player, cash: settled.player.cash + state.player.handsLeft, handsLeft: 0 } };
    }
    case 'PLAYER_PLAY': {
      if (state.phase !== 'playing' || state.selectedIds.length === 0 || state.player.handsLeft < 1) return state;
      try {
        const playerResult = playCards(state.player, state.selectedIds, state.rngState, state);
        const message = `Ngehit ${playerResult.score.total.toLocaleString()} lewat ${playerResult.score.handName}.`;
        const played = state.player.hand.filter(card => state.selectedIds.includes(card.instanceId));
        const interim: GameState = {
          ...state,
          contract: advanceContract(state.contract, playerResult.score.hand, playerResult.score.total),
          player: !state.quick && playerResult.score.contractBonus && state.contract?.kind === 'variety'
            ? { ...playerResult.side, cash: playerResult.side.cash + 2 } : playerResult.side,
          rngState: playerResult.rngState,
          selectedIds: [],
          lastPlayerScore: playerResult.score,
          lastPlayedCards: played,
          city: buildLots(state.city, played, state.modifier, playerResult.score.total,
            !state.quick && state.projects?.includes('polder')),
          reshuffles: state.reshuffles + (playerResult.reshuffled ? 1 : 0),
          events: event(state, 'player', playerResult.reshuffled ? `${message} ${RESHUFFLE_NOTE}` : message),
        };
        if (playerResult.side.handsLeft === 0) return completeRound(interim, playerResult.score);
        return interim;
      } catch { return state; }
    }
    case 'CHOOSE_PROJECT': {
      if (state.phase !== 'shop' || !state.shop || state.quick || !state.projectOffer?.includes(action.projectId) ||
          state.projects?.includes(action.projectId)) return state;
      return { ...state, projects: [...(state.projects ?? []), action.projectId], projectOffer: undefined };
    }
    case 'BUY_TYCOON': {
      if (state.phase !== 'shop' || !state.shop || state.player.tycoons.length >= MAX_TYCOONS) return state;
      const tycoon = state.shop.tycoons.find((item) => item.id === action.tycoonId);
      if (!tycoon || state.player.tycoons.some((item) => item.id === tycoon.id)) return state;
      const price = priceFor(state.player, tycoon.cost);
      if (state.player.cash < price) return state;
      return {
        ...state,
        player: { ...state.player, cash: state.player.cash - price, tycoons: [...state.player.tycoons, tycoon] },
        events: event(state, 'player', `Rekrut ${tycoon.name} — $${price}.`),
      };
    }
    case 'BUY_CONSUMABLE': {
      if (state.phase !== 'shop' || !state.shop || state.player.consumables.length >= 2) return state;
      const consumable = state.shop.consumables.find((item) => item.id === action.consumableId);
      if (!consumable) return state;
      const price = priceFor(state.player, consumable.cost);
      if (state.player.cash < price) return state;
      return {
        ...state,
        player: { ...state.player, cash: state.player.cash - price, consumables: [...state.player.consumables, consumable] },
        shop: { ...state.shop, consumables: state.shop.consumables.filter((item) => item.id !== consumable.id) },
        events: event(state, 'player', `Beli ${consumable.name} — $${price}.`),
      };
    }
    case 'USE_CONSUMABLE': {
      if (state.phase !== 'playing') return state;
      const consumable = state.player.consumables.find((item) => item.id === action.consumableId);
      if (!consumable) return state;
      const selected = state.player.hand.filter((card) => state.selectedIds.includes(card.instanceId));
      const consume = (player: GameState['player'], message: string, extra: Partial<GameState> = {}): GameState => ({
        ...state, ...extra,
        player: { ...player, consumables: player.consumables.filter((_, index) => index !== state.player.consumables.indexOf(consumable)) },
        events: event(state, 'player', message),
      });
      if (consumable.id === 'SERTIFIKAT') {
        if (selected.length !== 1) return state;
        const card = selected[0];
        const keys = Object.keys(GROUPS) as Array<keyof typeof GROUPS>;
        const group = keys[(keys.indexOf(card.group) + 1) % keys.length];
        return consume(replaceCard(state.player, card.instanceId, (item) => ({ ...item, group })), `${card.name} kini tercatat sebagai ${GROUPS[group].label}.`, { selectedIds: [] });
      }
      if (consumable.id === 'NOTARIS') {
        if (selected.length !== 1) return state;
        const card = selected[0];
        const copy = { ...card, instanceId: uniqueId(state, `${card.id}-notaris-${state.round}-${state.rngState}`) };
        return consume({ ...state.player, discardPile: [...state.player.discardPile, copy] }, `Notaris menyalin ${card.name} ke dekmu.`, { selectedIds: [] });
      }
      if (consumable.id === 'PUNGLI') {
        const eligible = MARKET_MODIFIERS.filter((item) => item.id !== 'REKLAMASI' && item.id !== state.modifier.id);
        const index = state.rngState % eligible.length;
        const modifier = eligible[index];
        return consume({ ...state.player, drawPile: [...state.marketExile, ...state.player.drawPile] }, `Pungli ganti event jadi ${modifier.name}.`, { modifier, marketExile: [], rngState: (state.rngState * 1664525 + 1013904223) >>> 0 });
      }
      if (consumable.id === 'UANG_PELICIN') {
        return consume({ ...state.player, handsLeft: state.player.handsLeft + 1 }, 'Uang Pelicin beli satu tangan ekstra buat pasar ini.');
      }
      if (selected.length !== 3 || deckSize(state.player) + state.marketExile.length - 3 < MIN_DECK_SIZE) return state;
      const selectedIds = new Set(selected.map((card) => card.instanceId));
      const player = { ...state.player, hand: state.player.hand.filter((card) => !selectedIds.has(card.instanceId)) };
      return consume(player, 'Sita memusnahkan tiga aset. Dekmu kini lebih ramping.', { selectedIds: [] });
    }
    case 'BUY_ACQUISITION': {
      if (state.phase !== 'shop' || !state.shop) return state;
      const price = priceFor(state.player, 4 + Math.floor(state.shop.acquisition.chips / 15));
      if (state.player.cash < price) return state;
      // Contracts arrive already improved, so adding one is a deliberate power
      // spike rather than a strictly worse, deck-diluting vanilla draw.
      const offer = makeCard(state.shop.acquisition, `player-market-${state.round}-${state.rngState}`);
      const card = { ...offer, instanceId: uniqueId(state, offer.instanceId), bonus: 8 };
      return {
        ...state,
        player: { ...state.player, cash: state.player.cash - price, discardPile: [...state.player.discardPile, card] },
        events: event(state, 'player', `Akuisisi ${card.name} (+8 chip) — $${price}.`),
      };
    }
    case 'RENOVATE': {
      if (state.phase !== 'shop' || !state.shop) return state;
      const price = priceFor(state.player, 4 * (1 + state.shop.renovations));
      if (state.player.cash < price) return state;
      const target = allCards(state.player).find((card) => card.instanceId === action.cardId);
      if (!target) return state;
      const gain = 5 + Math.floor(target.bonus / 5);
      return {
        ...state,
        player: { ...replaceCard(state.player, action.cardId, (card) => ({ ...card, bonus: card.bonus + gain })), cash: state.player.cash - price },
        shop: { ...state.shop, renovations: state.shop.renovations + 1 },
        events: event(state, 'player', `Renov rampung: +${gain} chip permanen — $${price}.`),
      };
    }
    case 'LIQUIDATE': {
      if (state.phase !== 'shop' || !state.shop || state.shop.liquidated || deckSize(state.player) <= MIN_DECK_SIZE) return state;
      const before = deckSize(state.player);
      const changed = replaceCard(state.player, action.cardId, () => null);
      if (deckSize(changed) === before) return state;
      return {
        ...state,
        player: { ...changed, cash: changed.cash + 1 },
        shop: { ...state.shop, liquidated: true },
        events: event(state, 'player', 'Likuidasi satu aset, dapat $1.'),
      };
    }
    case 'REROLL_SHOP': {
      if (state.phase !== 'shop' || !state.shop || state.player.cash < state.shop.rerollCost) return state;
      const paidPlayer = { ...state.player, cash: state.player.cash - state.shop.rerollCost };
      const generated = generateShop(paidPlayer.tycoons, state.rngState);
      return {
        ...state, player: paidPlayer, shop: { ...generated.shop, liquidated: state.shop.liquidated, renovations: state.shop.renovations, rerollCost: state.shop.rerollCost + 1 },
        rngState: generated.rngState, events: event(state, 'player', 'Stall diacak ulang.'),
      };
    }
    case 'NEXT_ROUND': {
      if (state.phase !== 'shop' || !state.shop) return state;
      const market = chooseMarketModifier(state.rngState);
      const playerReset = prepareMarket(state.player, market.rngState, market.modifier, state.marketExile);
      return {
        ...state, projectOffer: undefined, contract: undefined, banked: undefined, phase: 'playing', round: state.round + 1, player: playerReset.side,
        rngState: playerReset.rngState, modifier: market.modifier, marketExile: playerReset.exiled,
        shop: null, selectedIds: [], lastPlayerScore: null, lastPlayedCards: [],
        events: [{ id: `round-${state.round + 1}`, actor: 'system', message: `${market.modifier.name}: ${market.modifier.summary} Kejar ${marketTarget(state.round + 1, state.difficulty, market.modifier).toLocaleString()}.` }],
      };
    }
    default:
      return state;
  }
}

export const initialState = emptyState(storage.getItem('doc-muted') === 'true');
