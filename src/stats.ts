import { isImmersive } from './fullscreen';
import { gameTitle } from './game/deal';
import { storage } from './game/storage';
import type { GameAction, GameState } from './game/types';

/**
 * Anonymous play statistics: a random number per browser, never a name. Only the published
 * game reports, and players can turn it off in Settings. The receiver lives in the
 * Deck of Prosperity repo, under analytics/.
 */
const URL = 'https://deck-stats.rzrizaldy.workers.dev/e';
const OFF_KEY = 'doc-stats';
const PLAYER_KEY = 'doc-stats-player';
const IDLE = 60_000;
const NEW_VISIT = 30 * 60_000;

const published = () => /^(deck-of-(prosperity|capitalist)\.allrize\.tech|[\w-]+\.itch\.zone)$/.test(location.hostname);
const refused = () => (navigator as { globalPrivacyControl?: boolean }).globalPrivacyControl === true || navigator.doNotTrack === '1';
export const statsOn = () => storage.getItem(OFF_KEY) !== 'off' && !refused();
export const setStats = (on: boolean) => { storage.setItem(OFF_KEY, on ? 'on' : 'off'); if (!on) storage.removeItem(PLAYER_KEY); };

const mode = (state: Pick<GameState, 'quick' | 'challenge'>) => state.quick ? 'duel' : state.challenge ? 'challenge' : 'solo';
const runKey = (state: GameState) => `doc-stats-run-${mode(state)}`;
/** A saved run keeps its number, so continuing it tomorrow is still one run. */
const readRun = (state: GameState) => {
  const [seed, rid, hands] = (storage.getItem(runKey(state)) ?? '').split('|');
  return rid && Number(seed) === state.seed ? { rid, hands: Number(hands) || 0 } : null;
};

const fresh = () => ({ sid: crypto.randomUUID(), active: 0, hands: 0, lesson: false, shared: false });
let visit: ReturnType<typeof fresh> | null = null;
let run: Record<string, unknown> | undefined;
let touched = 0, counted = 0, sent = '';

function count(now = Date.now()) {
  // Time only runs while the page is open and somebody used it in the last minute.
  if (visit && counted) visit.active += Math.max(0, Math.min(now, touched + IDLE) - counted) / 1000;
  counted = document.hidden ? 0 : now;
}

function send() {
  if (!visit || !statsOn() || !published()) return;
  count();
  let pid = storage.getItem(PLAYER_KEY);
  if (!pid) storage.setItem(PLAYER_KEY, pid = crypto.randomUUID());
  let ref = '';
  try { ref = new globalThis.URL(document.referrer).hostname; } catch { /* Opened directly. */ }
  const body = JSON.stringify({ ...visit, active: Math.round(visit.active), pid, game: gameTitle.split(' ').pop()!.toLowerCase(),
    installed: isImmersive() && !document.fullscreenElement, touch: matchMedia('(pointer:coarse)').matches,
    lang: document.documentElement.lang, ref: ref && ref !== location.hostname ? ref : undefined, run });
  if (body === sent) return;
  sent = body;
  navigator.sendBeacon?.(URL, body);
}

export function startStats() {
  if (!published() || !crypto.randomUUID) return;
  visit = fresh();
  touched = counted = Date.now();
  const touch = () => {
    const now = Date.now();
    if (now - touched > NEW_VISIT) { send(); visit = fresh(); run = undefined; counted = now; } else count(now);
    touched = now;
  };
  for (const type of ['pointerdown', 'keydown']) window.addEventListener(type, touch, { passive: true });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { send(); counted = 0; } else touch(); });
  window.addEventListener('pagehide', send);
  window.setInterval(() => { if (!document.hidden && Date.now() - touched < IDLE) send(); }, 45_000);
  send();
}

export const noteLesson = () => { if (visit) visit.lesson = true; };
export const noteShare = () => { if (visit) visit.shared = true; };

/** Called with every move, together with the table it was made on. */
export function noteAction(action: GameAction, state: GameState) {
  if (!visit || action.type !== 'PLAYER_PLAY' || state.phase !== 'playing' || !state.selectedIds.length) return;
  visit.hands++;
  const current = readRun(state) ?? { rid: crypto.randomUUID(), hands: 0 };
  storage.setItem(runKey(state), `${state.seed}|${current.rid}|${current.hands + 1}`);
}

/** Called after every change on the table. */
export function noteState(state: GameState) {
  if (!visit || state.phase === 'menu' || state.phase === 'intro') return;
  const current = readRun(state);
  if (!current?.hands) return;
  const over = state.phase === 'victory' || state.phase === 'gameover';
  run = { ...current, mode: mode(state), difficulty: state.difficulty, companion: state.companion, round: state.round,
    score: Math.round(over ? state.runScore : state.runScore + (state.phase === 'playing' ? state.player.score : 0)),
    outcome: over ? state.phase === 'victory' ? 'won' : 'lost' : 'playing' };
  if (over) { storage.removeItem(runKey(state)); send(); }
}
