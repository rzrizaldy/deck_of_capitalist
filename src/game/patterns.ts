import { chipsForMarket } from './engine';
import type { Card, MarketModifier } from './types';

type Example = { hand: 'PAIR' | 'HIGH_ASSET'; cards: Card[] };

// A nudge, never a solver. Use a modest natural pair, leaving high cards,
// triples, and all bigger combinations for the player to discover.
export function examplePattern(hand: Card[], modifier: MarketModifier): Example | null {
  const value = (c: Card) => chipsForMarket(c, modifier);
  const earning = hand.filter(c => value(c) > 0).sort((a,b) => value(a)-value(b));
  if (!earning.length) return null;
  const middle = earning[Math.floor((earning.length - 1) * .4)];
  const limit = value(earning[Math.floor((earning.length - 1) * .65)]);
  const pairs = [...new Set(earning.map(c => c.rank))]
    .map(rank => hand.filter(c => c.rank === rank))
    .filter(cards => cards.length === 2 && cards.every(c => value(c) > 0 && value(c) <= limit));
  const distance = (cards: Card[]) => Math.abs(value(cards[0]) + value(cards[1]) - 2 * value(middle));
  const pair = pairs.sort((a,b) => distance(a) - distance(b))[0];
  return pair ? { hand: 'PAIR', cards: pair } : { hand: 'HIGH_ASSET', cards: [middle] };
}
