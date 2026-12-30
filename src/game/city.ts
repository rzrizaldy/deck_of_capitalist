import { CARD_TEMPLATES } from './data';
import { chipsForMarket } from './engine';
import type { Card, Lot, MarketModifier } from './types';

/** A city's lots are ordered by first construction. No random draws or changes to the deck. */
export function buildLots(existing: Lot[] = [], cards: Card[], market: MarketModifier, total: number, recoverLosses = false): Lot[] {
  if (total <= 0 || !cards.length) return existing;
  const weights = cards.map(card => {
    const chips = chipsForMarket(card, market);
    return recoverLosses ? Math.max(chips, card.chips + card.bonus) : chips;
  });
  const chips = weights.reduce((n, w) => n + w, 0);
  const result = existing.slice();
  let value = 0;
  let paid = 0;
  // Cumulative rounding apportions the exact played score, including helpers.
  // A hand funded entirely by a flat helper is shared equally.
  cards.forEach((card, index) => {
    if (chips && !weights[index]) return;
    value += chips ? weights[index] : 1;
    const cumulative = Math.round(total * value / (chips || cards.length));
    const points = cumulative - paid;
    paid = cumulative;
    if (!points) return;
    const at = result.findIndex(lot => lot.id === card.id);
    const prior = result[at];
    result[at < 0 ? result.length : at] = {
      id: card.id, builds: (prior?.builds ?? 0) + 1, points: (prior?.points ?? 0) + points,
    };
  });
  return result;
}

export function validLots(lots: Lot[] | undefined) {
  return lots === undefined || (Array.isArray(lots) && lots.length <= CARD_TEMPLATES.length &&
    new Set(lots.map(lot => lot.id)).size === lots.length && lots.every(lot =>
      CARD_TEMPLATES.some(t => t.id === lot.id) && Number.isSafeInteger(lot.points) && lot.points > 0 &&
      Number.isSafeInteger(lot.builds) && lot.builds > 0 && lot.builds <= 512));
}
