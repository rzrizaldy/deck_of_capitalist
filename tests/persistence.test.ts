import { beforeEach, describe, expect, it } from 'vitest';
import { clearSave, LEGACY_SAVE_KEY, loadSave, migrateLegacySave, saveGame, SAVE_KEY } from '../src/game/persistence';
import { createRun, gameReducer } from '../src/game/reducer';

class MemoryStorage {
  private data = new Map<string, string>();
  getItem(key: string) { return this.data.get(key) ?? null; }
  setItem(key: string, value: string) { this.data.set(key, value); }
  removeItem(key: string) { this.data.delete(key); }
  clear() { this.data.clear(); }
  key(index: number) { return [...this.data.keys()][index] ?? null; }
  get length() { return this.data.size; }
}

describe('versioned local persistence', () => {
  beforeEach(() => { Object.defineProperty(globalThis, 'localStorage', { value: new MemoryStorage(), configurable: true }); });

  it('preserves the draft, the free pick and the last score on reload', () => {
    const run = createRun('trader', 827);
    const draft = gameReducer({ ...run, player: { ...run.player, score: 10000 } }, { type: 'BANK' });
    saveGame(draft);
    expect(loadSave()).toEqual(draft);
    const chosen = gameReducer(loadSave()!, { type: 'CHOOSE_PROJECT', projectId: draft.projectOffer![1] });
    saveGame(chosen);
    expect(loadSave()).toEqual(chosen);
    expect(loadSave()?.projectOffer).toBeUndefined();
    const next = gameReducer(chosen, { type: 'NEXT_ROUND' });
    const play = gameReducer({ ...next, projects: ['pasar-tumpah'], selectedIds: [next.player.hand[0].instanceId] },
      { type: 'PLAYER_PLAY' });
    saveGame(play);
    expect(loadSave()?.lastPlayerScore?.bonuses).toEqual(play.lastPlayerScore?.bonuses);
    expect(loadSave()?.projects).toEqual(['pasar-tumpah']);
  });

  it('removes malformed, duplicate or unavailable picks without losing an existing run', () => {
    const run = { ...createRun('trader', 42), round: 3 };
    const shop = gameReducer({ ...run, player: { ...run.player, score: 1_000_000 } }, { type: 'BANK' });
    for (const projectOffer of ['bad', [null], ['tod', 'sentra', 'rusun'], ['cfd', 'cfd', 'rusun'], ['cfd', 'sentra', 'fake']]) {
      localStorage.setItem(SAVE_KEY, JSON.stringify({ version: 2, state: {
        ...shop, projects: [null, 'tod', 'tod', 'fake'], projectOffer,
      } }));
      const loaded = loadSave();
      expect(loaded?.projects).toEqual(['tod']);
      expect(loaded?.projectOffer).toBeUndefined();
    }
    localStorage.setItem(SAVE_KEY, JSON.stringify({ version: 2, state: {
      ...run, projects: 'tod', projectOffer: ['tod', 'sentra', 'cfd'],
      lastPlayerScore: { hand: 'PAIR', notes: [], multiplicative: 1, bonuses: [null] },
    } }));
    const loaded = loadSave();
    expect(loaded?.projects).toEqual([]);
    expect(loaded?.projectOffer).toBeUndefined();
    expect(loaded?.lastPlayerScore?.bonuses).toBeUndefined();
    saveGame({ ...run, projects: ['tod', 'sentra', 'cfd'] });
    expect(loadSave()?.projects).toEqual(['tod']);
  });

  it('strips projects and offers from duel saves', () => {
    saveGame({ ...createRun('trader', 43), challenge: true, quick: true,
      projects: ['polder'], projectOffer: ['tod', 'sentra', 'cfd'] });
    const duel = loadSave(true, true);
    expect(duel?.projects).toEqual([]);
    expect(duel?.projectOffer).toBeUndefined();
  });

  it('round-trips a v2 run without project fields', () => {
    const run = createRun('tycoon', 8080);
    saveGame(run);
    expect(localStorage.getItem(SAVE_KEY)).toContain('"version":2');
    expect(loadSave()).toEqual(run);
    clearSave();
    expect(loadSave()).toBeNull();
  });

  it('retires an incompatible prototype save', () => {
    localStorage.setItem(LEGACY_SAVE_KEY, '{}');
    expect(migrateLegacySave()).toBe(true);
    expect(localStorage.getItem(LEGACY_SAVE_KEY)).toBeNull();
  });
});

it('keeps a retitled deed and a contract across reloads', () => {
  Object.defineProperty(globalThis, 'localStorage', { value: new MemoryStorage(), configurable: true });
  const run = createRun('trader', 123);
  const deed = run.player.hand[0];
  deed.group = deed.group === 'RESIDENTIAL' ? 'COMMERCIAL' : 'RESIDENTIAL';
  run.contract = { kind: 'variety', patterns: ['PAIR'], complete: false };
  saveGame(run);
  expect(loadSave()).toEqual(run);
});

it('rejects malformed saves and survives blocked browser storage', () => {
  Object.defineProperty(globalThis, 'localStorage', { value: new MemoryStorage(), configurable: true });
  localStorage.setItem(SAVE_KEY, JSON.stringify({ version: 2, state: { ...createRun(), phase:'shop', shop:null } }));
  expect(loadSave()).toBeNull();
  Object.defineProperty(globalThis, 'localStorage', { get() { throw new Error('blocked'); }, configurable: true });
  try {
    expect(loadSave()).toBeNull();
    expect(saveGame(createRun())).toBe(false);
  } finally {
    Object.defineProperty(globalThis, 'localStorage', { value: new MemoryStorage(), configurable: true });
  }
});
