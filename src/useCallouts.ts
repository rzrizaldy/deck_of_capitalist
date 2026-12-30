import { useEffect, useRef, useState } from 'react';
import { playCallout, playCompanionSfx, preloadCallouts } from './game/audio';
import { pickCallout, type CalloutEvent } from './game/callouts';
import { gameTarget } from './game/engine';
import { districtLevels } from './game/projects';
import type { GameState, GroupKey } from './game/types';

/** What just happened, judged only from two consecutive game states. */
export function calloutFor(before: GameState, after: GameState): CalloutEvent | null {
  if (before.phase === 'menu' || after.phase === 'menu') return null;
  if (after.phase !== before.phase) {
    if (after.phase === 'victory') return 'win';
    if (after.phase === 'gameover') return 'lose';
    if (after.phase === 'playing') return 'start';
    if (after.phase === 'shop') return before.player.score < gameTarget(before) ? 'cleared' : 'shop';
    return null;
  }
  if ((after.projects?.length ?? 0) > (before.projects?.length ?? 0)) return 'project';
  const score = after.lastPlayerScore;
  if (after.phase !== 'playing' || !score || score === before.lastPlayerScore) return null;
  const target = gameTarget(after);
  if (!score.total) return 'zero';
  if (before.player.score < target && after.player.score >= target) return 'cleared';
  if (score.contractBonus) return 'contract';
  if (!after.quick) {
    const old = districtLevels(before.city), now = districtLevels(after.city);
    if ((Object.keys(now) as GroupKey[]).some(group => now[group].level > old[group].level)) return 'district';
  }
  const gap = target - after.player.score;
  if (gap > 0 && gap <= target * .12) return 'close';
  if (gap > 0 && after.player.handsLeft === 1) return 'last';
  return score.baseMultiplier >= 6 ? 'big' : 'nice';
}

/** Picks one line per event. The bubble and the voice always use the same text. */
export function useCallouts(state: GameState, locale: 'id' | 'en') {
  const previous = useRef(state);
  const spoken = useRef<string>();
  const [line, setLine] = useState<{ text: string; key: number } | null>(null);
  const { companion, phase } = state;
  useEffect(() => {
    if (phase === 'intro' || phase === 'playing') preloadCallouts(companion, locale);
  }, [companion, locale, phase]);
  useEffect(() => {
    const before = previous.current;
    if (before === state) return;
    previous.current = state;
    if (state.phase === 'menu') { setLine(null); return; }
    const event = calloutFor(before, state);
    if (!event) return;
    // The signature line opens every run, in both languages.
    if (state.companion === 'gemoy' && !before.city?.length && state.lastPlayerScore && !before.lastPlayerScore) {
      playCompanionSfx('gemoy', state.muted, state.player.score >= gameTarget(state) || state.phase !== 'playing' ? 'target' : 'hand');
      setLine({ text: 'Hei, antek-antek asing!', key: Date.now() });
      return;
    }
    const callout = pickCallout(state.companion, locale, event, spoken.current);
    spoken.current = callout.id;
    playCallout(state.companion, locale, callout, state.muted);
    setLine({ text: callout.text, key: Date.now() });
  }, [state, locale]);
  useEffect(() => {
    if (!line) return;
    const timer = window.setTimeout(() => setLine(null), 4200);
    return () => window.clearTimeout(timer);
  }, [line]);
  return line?.text ?? null;
}
