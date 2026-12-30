import type { Difficulty } from './types';

export const gameTitle = 'Deck of Capitalist';
const edition = 'C1';
const levels = ['casual','trader','tycoon'] as const;
export type Deal = { seed: number; difficulty: Difficulty; quick?: boolean; rivalScore?: number };

export function dealCode({ seed, difficulty, quick }: Deal) {
  return edition + (quick ? 'Q' : levels.indexOf(difficulty) + 1) + '-' + seed.toString(36).toUpperCase();
}

export function duelCode(deal: Deal, points: number) {
  return dealCode(deal) + '-' + points.toString(36).toUpperCase();
}

export function readDeal(code: string): Deal | null {
  const [prefix, seedPart, target, ...extra] = code.trim().toUpperCase().split('-');
  if (extra.length || !seedPart || prefix.length !== 3) return null;
  const value = prefix + '-' + seedPart;
  if (!value.startsWith(edition) || !/^[1-3Q]-[0-9A-Z]{1,7}$/.test(value.slice(2))) return null;
  const seed = parseInt(value.slice(4), 36);
  if (seed > 0xffffffff) return null;
  const deal: Deal = value[2] === 'Q' ? { seed, difficulty:'trader', quick:true }
    : { seed, difficulty: levels[Number(value[2]) - 1] };
  if (target === undefined) return deal;
  if (!/^[0-9A-Z]{1,11}$/.test(target)) return null;
  const rivalScore = parseInt(target, 36);
  return Number.isSafeInteger(rivalScore) && (!deal.quick || rivalScore <= 100000) ? { ...deal, rivalScore } : null;
}

// Everyone sees the same deck from midnight in Jakarta, independent of device zone.
export function dailyDeal(now = Date.now()): Deal {
  const day = Math.floor((now + 7 * 3600000) / 86400000);
  return { seed: Math.imul(day, 0x9e3779b1) >>> 0, difficulty: 'trader' };
}

// A featured table is stable across days so old launch invitations still work.
export const openingScore = 2812;
export function featuredDeal(): Deal {
  return {seed:237, difficulty:'trader', quick:true};
}

// Accept the game's own message or link. Never navigate to pasted URLs.
// If two different deals were pasted together, ask the player to choose one.
export function readInvite(input:string): Deal | null {
  if (input.length>1024) return null;
  const raw=readDeal(input);
  if (raw) return raw;
  const words=input.toUpperCase().split(/[\s=,?!→]+/).filter(token=>token.startsWith(edition));
  const codes=[...new Set(words.filter(word=>readDeal(word)))];
  return codes.length===1 ? readDeal(codes[0]) : null;
}
