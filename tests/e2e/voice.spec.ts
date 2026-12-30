import { expect, test, type Page } from '@playwright/test';
import { createRun } from '../../src/game/reducer';
import { SAVE_KEY } from '../../src/game/persistence';
import { MARKET_MODIFIERS } from '../../src/game/data';
import { recordMix, saveMix } from './mix';

interface VoiceMark {
  startTime: number;
  detail: { url?: string; duration?: number } | null;
}

async function track(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem('doc-locale', 'en');
    const arrayUrls = new WeakMap<ArrayBuffer, string>();
    const bufferUrls = new WeakMap<AudioBuffer, string>();

    const origFetch = window.fetch.bind(window);
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const res = await origFetch(input, init);
      const origArrayBuffer = res.arrayBuffer.bind(res);
      res.arrayBuffer = async () => {
        const buf = await origArrayBuffer();
        arrayUrls.set(buf, url);
        return buf;
      };
      return res;
    };

    const origDecode = AudioContext.prototype.decodeAudioData;
    AudioContext.prototype.decodeAudioData = function (
      audioData: ArrayBuffer,
      successCallback?: DecodeSuccessCallback | null,
      errorCallback?: DecodeErrorCallback | null,
    ) {
      const url = arrayUrls.get(audioData);
      const wrappedSuccess: DecodeSuccessCallback | undefined = successCallback
        ? (decoded) => {
          if (url) bufferUrls.set(decoded, url);
          successCallback(decoded);
        }
        : undefined;
      const promise = origDecode.call(this, audioData, wrappedSuccess, errorCallback);
      if (promise && typeof promise.then === 'function') {
        return promise.then((decoded) => {
          if (url) bufferUrls.set(decoded, url);
          return decoded;
        });
      }
      return promise;
    };

    let activeVoices = 0;
    const isVoice = (url: string | undefined, len: number) => {
      if (url && /assets\/audio\/(voice\/|antekasync\.mp3|soloman\.mp3)/.test(url)) return true;
      return Math.abs(len - 3.17) < 0.04 || Math.abs(len - 4.48) < 0.04;
    };

    const original = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      const len = this.buffer?.duration ?? 0;
      if (this.loop) performance.mark('music-ready');
      const url = this.buffer ? bufferUrls.get(this.buffer) : undefined;
      if (!this.loop && isVoice(url, len)) {
        if (activeVoices > 0) performance.mark('voice-overlap', { detail: { url, duration: len } });
        activeVoices += 1;
        performance.mark('voice-start', { detail: { url, duration: len } });
        this.addEventListener('ended', () => {
          activeVoices = Math.max(0, activeVoices - 1);
          performance.mark('voice-end', { detail: { url, duration: len } });
        });
      }
      return original.apply(this, args);
    };
  });
}

const marks = (page: Page, name: string): Promise<VoiceMark[]> =>
  page.evaluate((n) =>
    performance.getEntriesByName(n).map((e) => ({
      startTime: e.startTime,
      detail: (e as PerformanceMark).detail ?? null,
    })), name);

async function play(page: Page) {
  await page.locator('.hand-cards .asset-card').first().click();
  await page.locator('.play-actions .primary').click();
}

test('AntekAsync speaks on the first hand, never overlaps and finishes over the results', async ({ page }, info) => {
  const record = process.env.DECK_SPEECH && info.project.name === 'desktop';
  if (record) await page.addInitScript(recordMix);
  await track(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./');
  await page.locator('.challenge-launch').click();
  await page.getByRole('button', { name: /Quick duel/ }).click();
  await page.getByRole('button', { name: 'Deal cards' }).click();
  await expect.poll(async () => (await marks(page, 'music-ready')).length).toBeGreaterThan(0);
  // Dealing cards may trigger a 'start' callout, then rapid plays trigger further events;
  // voices must never overlap and every started voice must finish cleanly over the results.
  for (let i = 0; i < 4; i++) await play(page);
  await expect(page.locator('.ending')).toBeVisible();
  await expect.poll(async () => {
    const started = await marks(page, 'voice-start');
    const ended = await marks(page, 'voice-end');
    return started.length > 0 && ended.length === started.length;
  }, { timeout: 10_000 }).toBe(true);
  expect(await marks(page, 'voice-overlap')).toHaveLength(0);
  const started = await marks(page, 'voice-start');
  const ended = await marks(page, 'voice-end');
  const expectedMs = Math.max(250, (started[0].detail?.duration ?? 0.5) * 1000 * 0.85);
  expect(ended[0].startTime - started[0].startTime).toBeGreaterThan(expectedMs);
  if (record) await saveMix(page, process.env.DECK_SPEECH!);
});

test('the last hand can trigger a complete target-only line even in an instant win', async ({ page }) => {
  await track(page);
  const state = { ...createRun('trader', 237), challenge: true, quick: true, rivalScore: 1 };
  state.modifier = MARKET_MODIFIERS.find((m) => m.id === 'SIDAK')!;
  state.player.handsLeft = 1;
  await page.addInitScript(({ key, state }) => {
    localStorage.setItem(key, JSON.stringify({ version: 2, state }));
    localStorage.setItem('deck-of-capitalist-voice', 'target');
  }, { key: SAVE_KEY + '-quick', state });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./');
  await page.locator('.challenge-launch').click();
  await page.getByRole('button', { name: /Resume duel/ }).click();
  await expect.poll(async () => (await marks(page, 'music-ready')).length).toBeGreaterThan(0);
  await play(page);
  await expect(page.locator('.ending')).toBeVisible();
  await expect.poll(async () => {
    const started = await marks(page, 'voice-start');
    const ended = await marks(page, 'voice-end');
    return started.length > 0 && ended.length === started.length;
  }, { timeout: 10_000 }).toBe(true);
  expect(await marks(page, 'voice-overlap')).toHaveLength(0);
  const started = await marks(page, 'voice-start');
  const ended = await marks(page, 'voice-end');
  const expectedMs = Math.max(250, (started[0].detail?.duration ?? 0.5) * 1000 * 0.85);
  expect(ended[0].startTime - started[0].startTime).toBeGreaterThan(expectedMs);
});

test('voice preference persists independently of music and mute', async ({ page }) => {
  await track(page);
  await page.goto('./');
  await page.getByRole('button', { name: 'Settings' }).click();
  const voice = page.getByRole('combobox', { name: 'Companion voice' });
  await expect(voice).toHaveValue('hand');
  await voice.selectOption('off');
  await page.reload();
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(voice).toHaveValue('off');
  await expect(page.getByRole('button', { name: 'Turn background music off' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /AntekAsync/ }).click();
  await page.locator('.challenge-launch').click();
  await page.getByRole('button', { name: /Quick duel/ }).click();
  await page.getByRole('button', { name: 'Deal cards' }).click();
  await play(page);
  await expect(page.locator('.played-cards .asset-card')).toHaveCount(1);
  expect(await marks(page, 'voice-start')).toHaveLength(0);
});
