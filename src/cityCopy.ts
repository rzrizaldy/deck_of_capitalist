import type { CityProject, ScoreBreakdown } from './game/types';

type Locale = 'id' | 'en';
const say = (locale: Locale, en: string, id: string) => locale === 'id' ? id : en;

/** One point is worth a million rupiah, so a good run reads like real money. */
export function cityWorth(points: number, locale: Locale) {
  const [value, unit] = points >= 1e6 ? [points / 1e6, say(locale, 'trillion', 'triliun')]
    : points >= 1000 ? [points / 1000, say(locale, 'billion', 'miliar')]
    : [points, say(locale, 'million', 'juta')];
  return `Rp${value.toLocaleString(locale === 'id' ? 'id-ID' : 'en-US', { maximumFractionDigits: value < 100 ? 1 : 0 })} ${unit}`;
}

export function projectCopy(project: CityProject, locale: Locale) {
  return locale === 'id' ? project : { ...project, ...project.en };
}

/** Running totals while bonuses trigger one by one, in the order they were scored. */
export function tallyBonuses(score: ScoreBreakdown, count: number) {
  return (score.bonuses ?? []).slice(0, count).reduce((sum, bonus) => ({
    chips: sum.chips + (bonus.chips ?? 0), mult: sum.mult + (bonus.mult ?? 0), xmult: sum.xmult * (bonus.xmult ?? 1),
  }), { chips: score.cardChips, mult: score.baseMultiplier, xmult: 1 });
}
