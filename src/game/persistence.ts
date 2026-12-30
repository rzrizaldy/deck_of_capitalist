import { PROJECT_ROUNDS, projectById } from './projects';
import { validLots } from './city';
import { storage } from './storage';
import { CARD_TEMPLATES, GROUPS, HANDS, MARKET_MODIFIERS, CONSUMABLES, TYCOONS } from './data';
import type { GameState, SaveGameV2, ScoreBonus } from './types';

export const SAVE_KEY = 'deck-of-capitalist-save-v2';
export const LEGACY_SAVE_KEY = 'cp_save_data';
export const HIGH_SCORE_KEY = 'deck-of-capitalist-high-score';

const slot = (challenge = false, quick = false) => quick ? SAVE_KEY + '-quick' : challenge ? SAVE_KEY + '-challenge' : SAVE_KEY;

function sanitizeProjects(state: GameState) {
  const { round, projects, projectOffer, lastPlayerScore } = state;
  const earlier = PROJECT_ROUNDS.filter(r => r < round).length;
  const canChoose = state.phase === 'shop' && PROJECT_ROUNDS.some(r => r === round);
  const limit = state.quick ? 0 : earlier + Number(canChoose);
  if (projects !== undefined) {
    state.projects = Array.isArray(projects)
      ? [...new Set(projects.filter(id => projectById(id)))].slice(0, limit) : [];
  }
  if (!canChoose || state.quick || (state.projects?.length ?? 0) > earlier ||
      !Array.isArray(projectOffer) || projectOffer.length !== 3 || new Set(projectOffer).size !== 3 ||
      !projectOffer.every(id => projectById(id) && !state.projects?.includes(id))) {
    delete state.projectOffer;
  }
  if (lastPlayerScore && (!Array.isArray(lastPlayerScore.bonuses) || !lastPlayerScore.bonuses.every(validBonus))) {
    delete lastPlayerScore.bonuses;
  }
}

function validBonus(b: ScoreBonus): boolean {
  return !!b && typeof b.id === 'string' && typeof b.name === 'string' &&
    ((b.source === 'project' && !!projectById(b.id)) ||
      (b.source === 'district' && Object.hasOwn(GROUPS, b.id)) ||
      (b.source === 'tycoon' && TYCOONS.some(t => t.id === b.id))) &&
    (b.chips !== undefined || b.mult !== undefined || b.xmult !== undefined) &&
    [b.chips, b.mult, b.xmult].every(value => value === undefined || (Number.isFinite(value) && value > 0));
}

export function loadSave(challenge = false, quick = false): GameState | null {
  try {
    const raw = storage.getItem(slot(challenge,quick));
    if (!raw) return null;
    const save = JSON.parse(raw) as SaveGameV2;
    if (Boolean(save.state.challenge) !== challenge || !Number.isInteger(save.state.seed) || save.state.seed < 0 || save.state.seed > 0xffffffff || save.version !== 2 || save.state.version !== 2) return null;
    const { state } = save;
    const { player, shop, contract } = state;
    if (Boolean(state.quick) !== quick || (quick && (!challenge || state.round!==1 || state.difficulty!=='trader' ||
      state.phase!=='playing' || player.handsLeft<1 || player.handsLeft>4 || (state.rivalScore??0)>100000))) return null;
    if (!validLots(state.city)) state.city = [];
    if (state.rivalScore !== undefined && (!challenge || !Number.isSafeInteger(state.rivalScore) || state.rivalScore < 0)) return null;
    if (!['shop', 'playing'].includes(state.phase) || (state.phase === 'shop') !== Boolean(shop) ||
        !['casual', 'trader', 'tycoon'].includes(state.difficulty) ||
        !['gemoy', 'soloman'].includes(state.companion) || !MARKET_MODIFIERS.some(m => m.id === state.modifier.id) ||
        !Number.isInteger(state.round) || state.round < 1 || state.round > 8 ||
        ![player.score, player.cash, player.handsLeft, player.discardsLeft, state.runScore, state.rngState].every(Number.isFinite) ||
        !Array.isArray(state.events) || !Array.isArray(player.tycoons) ||
        !Array.isArray(player.consumables) || !player.consumables.every(c => CONSUMABLES.some(item => item.id === c.id)) ||
        (shop && (!shop.acquisition || !Array.isArray(shop.tycoons) || !Array.isArray(shop.consumables))) ||
        (contract && (!['variety', 'repeat'].includes(contract.kind) || !contract.patterns.every(h => Object.hasOwn(HANDS, h))))) return null;
    // Refresh text and artwork from the current catalogue. Reject unknown roster entries.
    const lookup = <T extends { id: string }>(catalogue: T[], entries: T[]) => entries.map(entry => {
      const match = catalogue.find(item => item.id === entry.id);
      if (!match) throw new Error('Unknown catalogue entry');
      return match;
    });
    player.tycoons = lookup(TYCOONS, player.tycoons);
    player.consumables = lookup(CONSUMABLES, player.consumables);
    if (shop) {
      shop.tycoons = lookup(TYCOONS, shop.tycoons);
      shop.consumables = lookup(CONSUMABLES, shop.consumables);
    }
    if (state.modifier.id !== 'GANJIL_GENAP') state.modifier = lookup(MARKET_MODIFIERS, [state.modifier])[0];
    if (state.lastPlayerScore && (!Object.hasOwn(HANDS, state.lastPlayerScore.hand) ||
      !Array.isArray(state.lastPlayerScore.notes) || !Number.isFinite(state.lastPlayerScore.multiplicative))) return null;
    const cards = [...player.hand, ...player.drawPile, ...player.discardPile, ...state.marketExile];
    const seen = new Set<string>();
    for (const card of cards) {
      if (!Object.hasOwn(GROUPS, card.group) || !card.instanceId || !CARD_TEMPLATES.some(c => c.id === card.id)) return null;
      const base = card.instanceId;
      for (let i = 2; seen.has(card.instanceId); i++) card.instanceId = base + '-' + i;
      seen.add(card.instanceId);
    }
    sanitizeProjects(state);
    return state;
  } catch {
    return null;
  }
}

export function saveGame(state: GameState): boolean {
  if (!['playing', 'shop'].includes(state.phase)) return true;
  const save: SaveGameV2 = { version: 2, savedAt: Date.now(), state };
  return storage.setItem(slot(state.challenge,state.quick), JSON.stringify(save));
}

export function clearSave(challenge = false, quick = false): void {
  storage.removeItem(slot(challenge,quick));
}

export function migrateLegacySave(): boolean {
  if (!storage.getItem(LEGACY_SAVE_KEY)) return false;
  storage.removeItem(LEGACY_SAVE_KEY);
  return true;
}

export function recordHighScore(score: number): number {
  const legacy = Number(storage.getItem('cp_highscore') ?? 0);
  const current = Number(storage.getItem(HIGH_SCORE_KEY) ?? 0);
  const next = Math.max(score, legacy || 0, current || 0);
  storage.setItem(HIGH_SCORE_KEY, String(next));
  return next;
}

type QuickBest = { seed: number; scores: number[] };
const podiumKey = HIGH_SCORE_KEY + '-duels';

function podiums(): QuickBest[] {
  try {
    const data = JSON.parse(storage.getItem(podiumKey) ?? '[]');
    return Array.isArray(data) ? data.slice(0,16).filter(item =>
      Number.isSafeInteger(item?.seed) && Array.isArray(item.scores) &&
      item.scores.length <= 3 && item.scores.every((n:number)=>Number.isSafeInteger(n) && n>=0)) : [];
  } catch { return []; }
}

export function topDuels(seed:number, score?:number) {
  const list=podiums();
  const best=list.find(item=>item.seed===seed)?.scores ?? [];
  return [...new Set(score===undefined ? best : [score,...best])].sort((a,b)=>b-a).slice(0,3);
}

export function recordDuel(seed:number,score:number) {
  const scores=topDuels(seed,score);
  const others=podiums().filter(item=>item.seed!==seed);
  storage.setItem(podiumKey,JSON.stringify([{seed,scores},...others].slice(0,16)));
}
