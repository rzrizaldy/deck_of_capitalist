import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CALLOUT_EVENTS,
  CALLOUT_SCRIPT,
  PRESERVED_ANTEKASYNC_CLIP,
  PRESERVED_ANTEKASYNC_ID,
  TARGET_CALLOUT_EVENTS,
  calloutClipPath,
  getCallouts,
  isTargetCallout,
  pickCallout,
  type CalloutLocale,
} from '../src/game/callouts';
import type { CompanionId } from '../src/game/types';

class MemoryStorage {
  private data = new Map<string, string>();
  getItem(key: string) { return this.data.get(key) ?? null; }
  setItem(key: string, value: string) { this.data.set(key, String(value)); }
  removeItem(key: string) { this.data.delete(key); }
  clear() { this.data.clear(); }
  key(index: number) { return [...this.data.keys()][index] ?? null; }
  get length() { return this.data.size; }
}

function installStorage(seed: Record<string, string> = {}) {
  const storage = new MemoryStorage();
  Object.entries(seed).forEach(([key, value]) => storage.setItem(key, value));
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });
  return storage;
}

const COMPANIONS: readonly CompanionId[] = ['gemoy', 'soloman'];
const LOCALES: readonly CalloutLocale[] = ['id', 'en'];
const PUBLIC_DIR = resolve(process.cwd(), 'public');

describe('callouts script', () => {
  it('defines two short, number-free lines for every companion, locale, and event', () => {
    for (const companion of COMPANIONS) {
      for (const locale of LOCALES) {
        for (const event of CALLOUT_EVENTS) {
          const lines = CALLOUT_SCRIPT[companion][locale][event];
          expect(lines).toHaveLength(2);
          for (const text of lines) {
            expect(text.trim().length).toBeGreaterThan(0);
            expect(text).toBe(text.trim());
            const words = text.split(/\s+/).filter(Boolean);
            expect(words.length).toBeGreaterThanOrEqual(1);
            expect(words.length).toBeLessThan(7);
            expect(text).not.toMatch(/\d/);
          }
        }
      }
    }
  });

  it('preserves the original antekasync.mp3 line unchanged for gemoy', () => {
    expect(CALLOUT_SCRIPT.gemoy.id.cleared[0]).toBe('Hei, antek-antek asing!');
    expect(calloutClipPath('gemoy', 'id', PRESERVED_ANTEKASYNC_ID)).toBe(PRESERVED_ANTEKASYNC_CLIP);
    const filePath = resolve(PUBLIC_DIR, PRESERVED_ANTEKASYNC_CLIP);
    expect(existsSync(filePath)).toBe(true);
    expect(statSync(filePath).size).toBe(39548);
  });

  it('varies between calls and never repeats the avoided id', () => {
    for (const companion of COMPANIONS) {
      for (const locale of LOCALES) {
        for (const event of CALLOUT_EVENTS) {
          const first = pickCallout(companion, locale, event);
          const second = pickCallout(companion, locale, event, first.id);
          expect(second.id).not.toBe(first.id);
          const third = pickCallout(companion, locale, event);
          expect(third.id).not.toBe(second.id);
        }
      }
    }
  });

  it('classifies target-only events accurately', () => {
    for (const event of CALLOUT_EVENTS) {
      expect(isTargetCallout(`${event}-1`)).toBe(TARGET_CALLOUT_EVENTS.has(event));
    }
  });

  it('has every referenced audio clip on disk and non-empty', () => {
    const missing: string[] = [];
    for (const companion of COMPANIONS) {
      for (const locale of LOCALES) {
        for (const entry of getCallouts(companion, locale)) {
          const filePath = resolve(PUBLIC_DIR, entry.clip);
          if (!existsSync(filePath) || statSync(filePath).size === 0) {
            missing.push(entry.clip);
          }
        }
      }
    }
    expect(missing).toEqual([]);
  });
});

describe('callout playback in audio.ts', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.unstubAllGlobals();
  });

  it('respects voice mode hand, target, and off', async () => {
    installStorage();
    vi.stubGlobal('Audio', vi.fn(() => ({
      currentTime: 0,
      volume: 1,
      ended: true,
      paused: true,
      play: vi.fn().mockResolvedValue(undefined),
      pause: vi.fn(),
    })));

    const audio = await import('../src/game/audio');
    const handLine = { id: 'nice-1', text: 'WIH, CUAN DERAS, BOS!' };
    const targetLine = { id: 'cleared-1', text: 'Hei, antek-antek asing!' };

    expect(audio.getVoiceMode()).toBe('hand');
    expect(audio.playCallout('gemoy', 'id', handLine, false)).toBe(true);
    expect(audio.playCallout('gemoy', 'id', targetLine, false)).toBe(true);

    audio.setVoiceMode('target');
    expect(audio.getVoiceMode()).toBe('target');
    expect(audio.playCallout('gemoy', 'id', handLine, false)).toBe(false);
    expect(audio.playCallout('gemoy', 'id', targetLine, false)).toBe(true);

    audio.setVoiceMode('off');
    expect(audio.playCallout('gemoy', 'id', targetLine, false)).toBe(false);
  });

  it('never overlaps two active voices', async () => {
    installStorage();
    const activePlayer = {
      currentTime: 0,
      volume: 1,
      ended: false,
      paused: false,
      play: vi.fn().mockResolvedValue(undefined),
      pause: vi.fn(),
    };
    vi.stubGlobal('Audio', vi.fn(() => activePlayer));

    const audio = await import('../src/game/audio');
    const lineA = { id: 'start-1', text: 'GEBRAK MEJA, GAS!' };
    const lineB = { id: 'nice-1', text: 'WIH, CUAN DERAS, BOS!' };

    expect(audio.playCallout('gemoy', 'id', lineA, false)).toBe(true);
    expect(audio.playCallout('gemoy', 'id', lineB, false)).toBe(false);

    activePlayer.ended = true;
    expect(audio.playCallout('gemoy', 'id', lineB, false)).toBe(true);
  });

  it('respects mute, zero volume, and hidden document', async () => {
    installStorage();
    const player = {
      currentTime: 0,
      volume: 1,
      ended: true,
      paused: true,
      play: vi.fn().mockResolvedValue(undefined),
      pause: vi.fn(),
    };
    vi.stubGlobal('Audio', vi.fn(() => player));

    const audio = await import('../src/game/audio');
    const line = { id: 'win-1', text: 'MENANG MUTLAK! RAJA PASAR!' };

    expect(audio.playCallout('gemoy', 'id', line, true)).toBe(false);

    audio.syncMute(true);
    expect(audio.playCallout('gemoy', 'id', line, false)).toBe(false);
    audio.syncMute(false);

    audio.setVolume(0);
    expect(audio.playCallout('gemoy', 'id', line, false)).toBe(false);
    audio.setVolume(0.7);

    vi.stubGlobal('document', { hidden: true, addEventListener: vi.fn(), removeEventListener: vi.fn() });
    expect(audio.playCallout('gemoy', 'id', line, false)).toBe(false);
  });

  it('preloads lazily only after unlockAudio and fails silently on missing clips', async () => {
    installStorage();
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 404, arrayBuffer: vi.fn() });
    vi.stubGlobal('fetch', fetchMock);

    const audio = await import('../src/game/audio');
    audio.preloadCallouts('gemoy', 'id');
    expect(fetchMock).not.toHaveBeenCalled();

    expect(() => audio.playCallout('gemoy', 'id', { id: 'missing-9', text: '' }, false)).not.toThrow();
    expect(audio.playCallout('gemoy', 'id', { id: 'missing-9', text: '' }, false)).toBe(false);
  });
});
