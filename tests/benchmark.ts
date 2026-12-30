import { HANDS } from '../src/game/data';
import { chipsForMarket, identifyHand } from '../src/game/engine';
import type { Card, HandKey, MarketModifier } from '../src/game/types';

// Offline benchmark for tests only. Never surface the solved hand on the table.
const size: Record<HandKey, number> = {
  HIGH_ASSET: 1, PAIR: 2, TWO_PAIRS: 4, THREE_KIND: 3, STRAIGHT: 5,
  FLUSH: 4, FULL_HOUSE: 5, FOUR_KIND: 4, STRAIGHT_FLUSH: 5,
};

export function findPatterns(hand: Card[], modifier: MarketModifier) {
  const patterns = new Map<HandKey, { hand: HandKey; cards: Card[]; chips: number }>();
  const cards: Card[] = [];
  function visit(start: number, chips: number) {
    if (cards.length && chips) {
      const hand = identifyHand(cards);
      if (size[hand] === cards.length && chips > (patterns.get(hand)?.chips ?? 0)) {
        patterns.set(hand, { hand, cards: [...cards], chips });
      }
    }
    if (cards.length === 5) return;
    for (let i = start; i < hand.length; i++) {
      cards.push(hand[i]);
      visit(i + 1, chips + chipsForMarket(hand[i], modifier));
      cards.pop();
    }
  }
  visit(0, 0);
  return [...patterns.values()].sort((a, b) => HANDS[b.hand].multiplier - HANDS[a.hand].multiplier).slice(0, 3);
}
