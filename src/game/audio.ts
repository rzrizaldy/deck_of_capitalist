import { storage } from './storage';
import { publicAsset } from '../publicAsset';
import type { CompanionId } from './types';
import {
  calloutClipPath,
  getCallouts,
  isTargetCallout,
  PRESERVED_ANTEKASYNC_CLIP,
  type Callout,
  type CalloutLocale,
} from './callouts';

export type SoundName =
  | 'draw' | 'select' | 'deselect' | 'discard' | 'shuffle' | 'play'
  | 'chips' | 'multiplier' | 'score' | 'purchase' | 'victory' | 'defeat';

export const VOLUME_KEY = 'doc-volume';
export const MUTED_KEY = 'doc-muted';
export const BGM_KEY = 'doc-bgm';

interface Voice {
  notes: number[];
  wave: OscillatorType;
  /** Seconds between successive notes. */
  step: number;
  /** Seconds each note rings for. */
  hold: number;
  gain: number;
}

const VOICES: Record<SoundName, Voice> = {
  draw: { notes: [300, 420], wave: 'triangle', step: 0.06, hold: 0.12, gain: 0.05 },
  select: { notes: [520], wave: 'triangle', step: 0.07, hold: 0.1, gain: 0.05 },
  deselect: { notes: [400], wave: 'triangle', step: 0.07, hold: 0.08, gain: 0.035 },
  discard: { notes: [250, 180], wave: 'square', step: 0.06, hold: 0.11, gain: 0.045 },
  shuffle: { notes: [220, 300, 260, 340], wave: 'triangle', step: 0.045, hold: 0.07, gain: 0.04 },
  play: { notes: [340], wave: 'triangle', step: 0.07, hold: 0.13, gain: 0.055 },
  chips: { notes: [390, 470], wave: 'triangle', step: 0.07, hold: 0.12, gain: 0.055 },
  multiplier: { notes: [560, 690], wave: 'triangle', step: 0.07, hold: 0.12, gain: 0.055 },
  score: { notes: [349, 523, 698], wave: 'triangle', step: .0625, hold: .19, gain: .075 },
  purchase: { notes: [520, 780], wave: 'triangle', step: 0.07, hold: 0.13, gain: 0.055 },
  victory: { notes: [440, 554, 660, 880], wave: 'triangle', step: 0.1, hold: 0.24, gain: 0.06 },
  defeat: { notes: [330, 277, 220], wave: 'sawtooth', step: 0.13, hold: 0.28, gain: 0.055 },
};

function readNumber(key: string, fallback: number): number {
  const stored = storage.getItem(key);
  if (stored === null) return fallback;
  const raw = Number(stored);
  return Number.isFinite(raw) && raw >= 0 && raw <= 1 ? raw : fallback;
}

function readFlag(key: string, fallback: boolean): boolean {
  const raw = storage.getItem(key);
  return raw === null ? fallback : raw === 'true';
}

let volume = readNumber(VOLUME_KEY, 0.7);
let bgmEnabled = readFlag(BGM_KEY, true);

const COMPANION_SFX = { gemoy: 'antekasync.mp3', soloman: 'soloman.mp3' } as const;
const companionPlayers: Partial<Record<CompanionId, HTMLAudioElement>> = {};
const VOICE_KEY = 'deck-of-capitalist-voice';
export type VoiceMode = 'hand' | 'target' | 'off';
let speech: AudioBufferSourceNode | undefined;
let calloutPlayer: HTMLAudioElement | undefined;
let voiceEnds = 0;
let voicePending = false;
let voiceToken = 0;
const voiceBuffers = new Map<string, AudioBuffer>();
const voiceMissing = new Set<string>();
const voiceInflight = new Map<string, Promise<AudioBuffer | null>>();
const preloadedPairs = new Set<string>();
let queuedPreload: { companion: CompanionId; locale: CalloutLocale } | null = null;

function voiceMode(): VoiceMode {
  const stored = storage.getItem(VOICE_KEY);
  return stored === 'target' || stored === 'off' ? stored : 'hand';
}
let voiceSetting = voiceMode();
export function setVoiceMode(mode: VoiceMode): VoiceMode {
  voiceSetting = mode;
  storage.setItem(VOICE_KEY, mode);
  if (mode === 'off') stopCallout();
  return mode;
}
export function getVoiceMode(): VoiceMode { return voiceSetting; }

/* ---------------------------------------------------------------- context */

let context: AudioContext | null = null;
let master: GainNode | null = null;
let unlocked = false;

function ensureContext(): AudioContext | null {
  if (typeof AudioContext === 'undefined') return null;
  if (!context) {
    try { context = new AudioContext({ latencyHint: 'interactive' }); } catch { return null; }
    context.onstatechange = syncMusic;
    master = context.createGain();
    master.gain.value = silent ? 0 : volume;
    master.connect(context.destination);
  }
  return context;
}

/**
 * Browsers refuse to start an AudioContext outside a user gesture. Call this
 * from any click/keydown handler; it is cheap and idempotent.
 */
export function unlockAudio(): void {
  const ctx = ensureContext();
  if (!ctx) return;
  if (ctx.state !== 'running') void ctx.resume().then(syncMusic).catch(() => undefined);
  if (buffers.size < Object.keys(samples).length) void preload(ctx);
  unlocked = true;
  if (queuedPreload) {
    const next = queuedPreload;
    queuedPreload = null;
    preloadCallouts(next.companion, next.locale);
  }
}

export function isAudioUnlocked(): boolean {
  return unlocked;
}

/* -------------------------------------------------------------- settings */

export function getVolume(): number {
  return volume;
}

export function setVolume(next: number): number {
  volume = Math.min(1, Math.max(0, Number.isFinite(next) ? next : 0));
  storage.setItem(VOLUME_KEY, String(volume));
  setLevel();
  if (volume <= 0) { fadeMusic(); stopCallout(); } else syncMusic();
  return volume;
}

export function isBgmEnabled(): boolean {
  return bgmEnabled;
}

export function setBgmEnabled(next: boolean): boolean {
  bgmEnabled = next;
  storage.setItem(BGM_KEY, String(next));
  if (!next) fadeMusic(); else syncMusic();
  return bgmEnabled;
}

/* ----------------------------------------------------------------- sounds */

export function playSound(name: SoundName, muted: boolean): void {
  if (muted || silent || volume <= 0 || (typeof document !== 'undefined' && document.hidden)) return;
  const ctx = ensureContext();
  if (!ctx || ctx.state !== 'running' || !master) return;
  const bus = master;
  foley(ctx, bus, name);
  if (name === 'play' || name === 'purchase') duck(.2);
  if (name === 'multiplier') hit('thunk', .41, .88);
  if (name === 'purchase') hit('coins', .47, 1.32);
  const voice = VOICES[name];
  const now = ctx.currentTime;
  voice.notes.forEach((frequency, index) => {
    const at = now + index * voice.step;
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.type = voice.wave;
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(voice.gain, at + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + voice.hold);
    oscillator.connect(gain).connect(bus);
    oscillator.start(at);
    oscillator.stop(at + voice.hold + 0.02);
    oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
  });
}

function isVoicePlaying(): boolean {
  if (speech || voicePending) return true;
  if (calloutPlayer && !calloutPlayer.ended && calloutPlayer.paused === false) return true;
  if (Object.values(companionPlayers).some(p => p && !p.ended && p.paused === false)) return true;
  return false;
}

function playVoiceBuffer(ctx: AudioContext, bus: GainNode, clip: AudioBuffer): boolean {
  const source = ctx.createBufferSource();
  source.buffer = clip;
  speech = source;
  source.connect(bus);
  voiceEnds = ctx.currentTime + clip.duration;
  duck(clip.duration);
  source.onended = () => {
    source.disconnect();
    if (speech === source) { speech = undefined; voiceEnds = 0; }
  };
  source.start();
  return true;
}

function loadVoiceClip(ctx: AudioContext, clipPath: string): Promise<AudioBuffer | null> {
  if (clipPath === PRESERVED_ANTEKASYNC_CLIP) {
    const preserved = buffers.get('gemoy');
    if (preserved) return Promise.resolve(preserved);
  }
  const cached = voiceBuffers.get(clipPath);
  if (cached) return Promise.resolve(cached);
  if (voiceMissing.has(clipPath) || typeof fetch === 'undefined') return Promise.resolve(null);
  const existing = voiceInflight.get(clipPath);
  if (existing) return existing;

  const task = (async () => {
    try {
      const response = await fetch(publicAsset(clipPath));
      if (!response.ok) {
        voiceMissing.add(clipPath);
        return null;
      }
      const decoded = await ctx.decodeAudioData(await response.arrayBuffer());
      voiceBuffers.set(clipPath, decoded);
      return decoded;
    } catch {
      voiceMissing.add(clipPath);
      return null;
    } finally {
      voiceInflight.delete(clipPath);
    }
  })();

  voiceInflight.set(clipPath, task);
  return task;
}

/** Lazily fetch and decode callouts for the active companion & locale after unlock. */
export function preloadCallouts(companion: CompanionId, locale: CalloutLocale): void {
  if (!unlocked || !context) {
    queuedPreload = { companion, locale };
    return;
  }
  const pairKey = `${companion}:${locale}`;
  if (preloadedPairs.has(pairKey)) return;
  preloadedPairs.add(pairKey);
  const ctx = context;
  const entries = getCallouts(companion, locale);
  void Promise.allSettled(entries.map((entry) => loadVoiceClip(ctx, entry.clip)));
}

/** Speak a companion callout, respecting voice mode, mute, volume, visibility, and non-overlap. */
export function playCallout(
  companion: CompanionId,
  locale: CalloutLocale,
  callout: Callout,
  muted: boolean,
): boolean {
  if (!audible(muted)) return false;
  if (voiceSetting === 'off') return false;
  if (voiceSetting === 'target' && !isTargetCallout(callout.id)) return false;
  if (isVoicePlaying()) return false;

  const clipPath = calloutClipPath(companion, locale, callout.id);
  if (voiceMissing.has(clipPath)) return false;

  if (context && context.state === 'running' && master) {
    const cached = clipPath === PRESERVED_ANTEKASYNC_CLIP
      ? (voiceBuffers.get(clipPath) ?? buffers.get('gemoy'))
      : voiceBuffers.get(clipPath);
    if (cached) return playVoiceBuffer(context, master, cached);

    const ctx = context;
    const bus = master;
    const token = ++voiceToken;
    const startedAtMs = Date.now();
    voicePending = true;
    void loadVoiceClip(ctx, clipPath).then((clip) => {
      voicePending = false;
      if (!clip || token !== voiceToken) return;
      if (Date.now() - startedAtMs > 600) return;
      if (!audible(muted) || voiceSetting === 'off') return;
      if (voiceSetting === 'target' && !isTargetCallout(callout.id)) return;
      if (ctx.state !== 'running' || isVoicePlaying()) return;
      playVoiceBuffer(ctx, bus, clip);
    });
    return true;
  }

  if (typeof Audio === 'undefined') return false;
  const player = new Audio(publicAsset(clipPath));
  calloutPlayer = player;
  player.currentTime = 0;
  player.volume = Math.min(1, volume * 0.9);
  const est = clipPath === PRESERVED_ANTEKASYNC_CLIP ? 3.17 : 1.8;
  voiceEnds = (context?.currentTime ?? 0) + est;
  duck(est);
  player.onended = () => {
    if (calloutPlayer === player) {
      calloutPlayer = undefined;
      voiceEnds = 0;
    }
  };
  player.onerror = () => {
    voiceMissing.add(clipPath);
    if (calloutPlayer === player) {
      calloutPlayer = undefined;
      voiceEnds = 0;
    }
  };
  const playPromise = player.play?.();
  if (playPromise && typeof playPromise.catch === 'function') {
    void playPromise.catch(() => {
      if (calloutPlayer === player) {
        calloutPlayer = undefined;
        voiceEnds = 0;
      }
    });
  }
  return true;
}

let entrance: Promise<ArrayBuffer | null> | undefined;
/** Fetch the opening shuffle ahead of the tap, which is the first moment sound is allowed. */
export function prepareEntrance() {
  entrance ??= fetch(publicAsset('assets/audio/riffle.mp3')).then(file => file.ok ? file.arrayBuffer() : null).catch(() => null);
}
export function playEntrance(muted: boolean) {
  unlockAudio();
  const ctx = context;
  if (!audible(muted) || !ctx) return;
  prepareEntrance();
  const asked = performance.now();
  void Promise.all([entrance, ctx.resume()]).then(([file]) => file && ctx.decodeAudioData(file.slice(0))).then(buffer => {
    if (!buffer || !master) return;
    // On a slow connection the cards are already moving: join them where they are.
    const late = (performance.now() - asked) / 1000;
    if (late > 1.4) return;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(master);
    source.onended = () => source.disconnect();
    source.start(0, late > .12 ? late : 0);
  }).catch(() => undefined);
}

/** One full line per play. Rapid plays never interrupt or layer a line. */
export function playCompanionSfx(companion: CompanionId, muted: boolean, trigger: 'hand' | 'target' | 'preview' = 'hand'): boolean {
  if (!audible(muted) || voiceSetting === 'off' || (voiceSetting === 'target' && trigger === 'hand')) return false;
  if (trigger !== 'preview' && isVoicePlaying()) return false;
  stopCallout();
  const clip = buffers.get(companion);
  // Use the same unlocked clock, volume and recorder as the chips and score.
  if (context && context.state === 'running' && clip && master) {
    return playVoiceBuffer(context, master, clip);
  }
  // A first tap on a companion may arrive before its Web Audio decode.
  if (typeof Audio === 'undefined') return false;
  const player = companionPlayers[companion] ?? new Audio(publicAsset('assets/audio/' + COMPANION_SFX[companion]));
  companionPlayers[companion] = player;
  player.currentTime = 0;
  player.volume = Math.min(1, volume * 0.9);
  voiceEnds = (context?.currentTime ?? 0) + (companion === 'gemoy' ? 3.17 : 4.48);
  duck(3.17);
  void player.play().catch(() => undefined);
  return true;
}

const samples = { snap: 'snap.wav', slide: 'slide.wav', deal: 'deal.wav',
  clack: 'clack.wav', thunk: 'thunk.wav', coins: 'coins.wav',
  music: 'malam.mp3', lounge: 'midnight.mp3',
  ...COMPANION_SFX,
};
type Sample = keyof typeof samples;
const buffers = new Map<Sample, AudioBuffer>();
let loading = false;
let music: AudioBufferSourceNode | undefined;
let musicBus: GainNode | undefined;
let wanted = false;
let theme: 'music' | 'lounge' = 'music';
let startedAt = 0;
const position = { music: 0, lounge: 0 };
const mix = () => theme === 'music' ? .57 : .49;
let silent = readFlag(MUTED_KEY, false);

async function preload(ctx: AudioContext) {
  if (loading) return;
  loading = true;
  await Promise.allSettled((Object.keys(samples) as Sample[]).map(async name => {
    if (buffers.has(name)) return;
    const file = await fetch(publicAsset('assets/audio/' + samples[name]));
    if (!file.ok) return;
    buffers.set(name, await ctx.decodeAudioData(await file.arrayBuffer()));
    if (name === theme) syncMusic();
  }));
  loading = false;
}

function syncMusic() {
  const ctx = context;
  const track = buffers.get(theme);
  if (!ctx || !master || !track || ctx.state !== 'running' || !wanted || !bgmEnabled || silent || !volume || music) return;
  const bus = ctx.createGain();
  musicBus = bus;
  bus.connect(master);
  bus.gain.setValueAtTime(0, ctx.currentTime);
  const speaking = voiceEnds > ctx.currentTime;
  bus.gain.linearRampToValueAtTime(mix() * (speaking ? .32 : 1), ctx.currentTime + .16);
  if (speaking) bus.gain.setTargetAtTime(mix(), Math.max(voiceEnds, ctx.currentTime + .17), .12);
  music = ctx.createBufferSource();
  music.buffer = track;
  music.loop = true;
  music.connect(bus);
  const offset = position[theme] % track.duration;
  startedAt = ctx.currentTime - offset;
  music.start(ctx.currentTime, offset);
}

function fadeMusic() {
  if (!context || !music || !musicBus) return;
  const track = music;
  const bus = musicBus;
  music = musicBus = undefined;
  const now = context.currentTime;
  position[theme] = Math.max(0, now - startedAt);
  bus.gain.cancelScheduledValues(now);
  bus.gain.setTargetAtTime(0, now, .045);
  track.stop(now + .25);
  track.onended = () => { track.disconnect(); bus.disconnect(); };
}

export function startBgm(muted: boolean, lounge = false) {
  const next = lounge ? 'lounge' : 'music';
  if (theme !== next) { fadeMusic(); theme = next; }
  wanted = !muted;
  if (wanted) syncMusic(); else fadeMusic();
}

export function stopBgm(finishLine = false) {
  wanted = false;
  fadeMusic();
  if (!finishLine) stopCallout();
}

export function isBgmPlaying() { return Boolean(music); }

function stopCallout() {
  voiceToken += 1;
  voicePending = false;
  if (speech) {
    try { speech.stop(); } catch { /* already stopped */ }
    speech = undefined;
  }
  if (voiceEnds && context && musicBus) {
    musicBus.gain.cancelScheduledValues(context.currentTime);
    musicBus.gain.setTargetAtTime(mix(), context.currentTime, .09);
  }
  voiceEnds = 0;
  if (calloutPlayer) {
    calloutPlayer.pause?.();
    calloutPlayer = undefined;
  }
  for (const player of Object.values(companionPlayers)) player?.pause?.();
}

function updateCallout(level: number) {
  if (calloutPlayer) calloutPlayer.volume = Math.min(1, level * .9);
  for (const player of Object.values(companionPlayers)) if (player) player.volume = level * .9;
}

function setLevel() {
  const level = silent || (typeof document !== 'undefined' && document.hidden) ? 0 : volume;
  if (master && context) master.gain.setTargetAtTime(level, context.currentTime, .008);
  updateCallout(level);
}

export function syncMute(muted: boolean) {
  silent = muted;
  setLevel();
  if (muted) { fadeMusic(); stopCallout(); } else syncMusic();
}

export function watchVisibility() {
  const change = () => {
    setLevel();
    if (document.hidden) {
      stopCallout();
      void context?.suspend().catch(() => undefined);
    } else if (unlocked) unlockAudio();
  };
  document.addEventListener('visibilitychange', change);
  return () => document.removeEventListener('visibilitychange', change);
}

function foley(ctx: AudioContext, bus: GainNode, name: SoundName) {
  const key = name === 'draw' || name === 'shuffle' ? 'slide'
    : name === 'discard' || name === 'deselect' ? 'deal'
    : name === 'play' || name === 'purchase' || name === 'select' ? 'snap' : null;
  if (!key) return;
  const buffer = buffers.get(key);
  if (!buffer) return;
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.playbackRate.value = name === 'select' ? 1.24 : name === 'discard' ? .84 : 1;
  const gain = ctx.createGain();
  gain.gain.value = key === 'snap' ? (name === 'select' ? .21 : .57) : 1.6;
  source.connect(gain).connect(bus);
  source.onended = () => { source.disconnect(); gain.disconnect(); };
  source.start();
}

// Both action recordings run at 120 BPM. Snap the end of the throw to
// the next sixteenth, leaving the initial input response instantaneous.
export function scoreDelayMs(): number {
  if (!context || !music || theme !== 'music') return 250;
  const elapsed = (context.currentTime - startedAt) * 1000;
  return Math.ceil((elapsed + 196 + 30) / 125) * 125 - elapsed - 30;
}

function hit(key: 'clack' | 'thunk' | 'coins', level: number, rate: number) {
  const ctx = context;
  const sample = buffers.get(key);
  if (!ctx || !master || !sample || ctx.state !== 'running') return;
  const source = ctx.createBufferSource();
  const gain = ctx.createGain();
  gain.gain.value = level;
  source.playbackRate.value = rate;
  source.buffer = sample;
  source.connect(gain).connect(master);
  source.onended = () => { source.disconnect(); gain.disconnect(); };
  source.start();
}

function strike(hz: number, end: number, level: number, seconds: number) {
  const ctx = context;
  if (!ctx || !master || ctx.state !== 'running') return;
  const at = ctx.currentTime;
  const tone = ctx.createOscillator();
  const amp = ctx.createGain();
  tone.frequency.setValueAtTime(hz, at);
  tone.frequency.exponentialRampToValueAtTime(end, at + seconds * .65);
  amp.gain.setValueAtTime(.0001, at);
  amp.gain.exponentialRampToValueAtTime(level, at + .004);
  amp.gain.exponentialRampToValueAtTime(.0001, at + seconds);
  tone.connect(amp).connect(master);
  tone.start(at);
  tone.stop(at + seconds + .005);
  tone.onended = () => { tone.disconnect(); amp.disconnect(); };
}

function audible(muted: boolean) {
  return !muted && !silent && volume > 0 && (typeof document === 'undefined' || !document.hidden);
}

export function chipTick(index: number, blocked: boolean, muted: boolean) {
  if (!audible(muted)) return;
  hit('clack', blocked ? .17 : .31, blocked ? .68 : .9 + .14 * index);
  if (blocked) return;
  const pitch = 349.23 * [1, 1.2, 1.5, 2, 2.4][index];
  strike(pitch * 1.05, pitch, .095, .19);
  strike(pitch * 3.02, pitch * 3, .023, .1);
}

export function settleSound(muted: boolean, premium: boolean, empty: boolean) {
  if (!audible(muted)) return;
  strike(premium ? 184 : 132, 54, premium ? .21 : .12, premium ? .31 : .16);
  if (empty) { hit('thunk', .25, .7); return; }
  playSound('score', false);
  if (premium) {
    duck(.28);
    hit('coins', .83, 1);
  }
}

function duck(seconds: number) {
  if (!musicBus || !context) return;
  const now = context.currentTime;
  const gain = musicBus.gain;
  gain.cancelScheduledValues(now);
  gain.setTargetAtTime(mix() * (voiceEnds > now ? .32 : .71), now, .023);
  gain.setTargetAtTime(mix(), Math.max(voiceEnds, now + seconds), .09);
}

/* ---------------------------------------------------------------- haptics */

let reducedMotion: MediaQueryList | null = null;

export function prefersReducedMotion(): boolean {
  if (typeof matchMedia === 'undefined') return false;
  if (!reducedMotion) reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  return reducedMotion.matches;
}

/**
 * Haptics are motion, so honour prefers-reduced-motion. Audio keeps its own
 * mute/volume control and is deliberately not gated on it.
 */
export function pulseHaptic(pattern: number | number[]): void {
  if (prefersReducedMotion()) return;
  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) navigator.vibrate(pattern);
}
