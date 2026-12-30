"""Give a synthetic voice a rally-speech delivery.

Pattern: a long, falling opener; a short breath; an even, hammered middle; then the
last word as the loudest, highest beat with a drop at the end. Only timing, pitch and
level change. The speaker's timbre stays that of the synthetic voice.
"""
from __future__ import annotations

from typing import List, Tuple

import numpy as np
import pyworld as pw

FRAME = 0.005
CENTRE_HZ = 250.0  # shouted register of the character's signature line


def shape_rally(audio: np.ndarray, sr: int, words: List[Tuple[float, float]], breaks: Tuple[int, ...] = (), opener_s: float = 1.0,
                max_s: float = 3.6, centre_hz: float = CENTRE_HZ, rasp: float = 0.0,
                formant: float = 1.0, effort_db: float = 0.0) -> np.ndarray:
    x = np.ascontiguousarray(audio, dtype=np.float64)
    f0, t = pw.harvest(x, sr, f0_floor=90, f0_ceil=600, frame_period=FRAME * 1000)
    f0 = pw.stonemask(x, f0, t, sr)
    sp = pw.cheaptrick(x, f0, t, sr)
    ap = pw.d4c(x, f0, t, sr)
    n = len(f0)
    padded = np.pad(x, (0, int(8 * FRAME * sr)))
    level = np.array([np.sqrt(np.mean(padded[int(i * FRAME * sr):int((i + 4) * FRAME * sr)] ** 2)) for i in range(n)])
    loud = np.where(level > level.max() * 0.07)[0]
    start, end = int(loud[0]), int(loud[-1]) + 1
    spans = [(max(start, int(a / FRAME)), min(end, int(b / FRAME))) for a, b in words]
    spans = [s for s in spans if s[1] - s[0] > 4] or [(start, end)]
    spans[0] = (start, spans[0][1])
    spans[-1] = (spans[-1][0], end)

    # Snap each word edge to the quietest nearby frame, so a pause never cuts a syllable.
    for i in range(len(spans) - 1):
        edge = (spans[i][1] + spans[i + 1][0]) // 2
        lo, hi = max(spans[i][0] + 6, edge - 14), min(spans[i + 1][1] - 6, edge + 14)
        if hi > lo:
            edge = lo + int(np.argmin(np.convolve(level, np.ones(3) / 3, "same")[lo:hi]))
        spans[i], spans[i + 1] = (spans[i][0], edge), (edge, spans[i + 1][1])

    def vowel(a: int, b: int) -> int:
        """Loudest voiced frame of a word, where stretching sounds natural."""
        score = np.convolve(level * (f0 > 0), np.ones(9) / 9, "same")[a:b]
        return a + int(np.argmax(score))

    # Time map: how long each source frame lasts in the result.
    dur = np.ones(n)
    def stretch(span: Tuple[int, int], extra_s: float, cap: float) -> None:
        c = vowel(*span)
        bell = np.exp(-0.5 * ((np.arange(n) - c) / 12.0) ** 2)
        bell[:span[0]] = 0
        bell[span[1]:] = 0
        bell[f0 <= 0] = 0
        if bell.sum() > 1:
            dur[:] += bell * min(cap, extra_s / FRAME / bell.sum())
    first, last = spans[0], spans[-1]
    room = max(0.0, max_s - (end - start) * FRAME)
    stretch(first, min(room * 0.8, max(0.0, opener_s - (first[1] - first[0]) * FRAME)), 4.5)
    if len(spans) > 1:
        stretch(last, min(room * 0.2, 0.16), 1.6)
    clock = np.concatenate([[0], np.cumsum(dur[start:end])])
    src = np.interp(np.arange(int(clock[-1])), clock, np.arange(start, end + 1)).clip(start, end - 1)
    near = np.rint(src).astype(int)

    # Clear gaps: a short one between words, a longer breath where the script has punctuation.
    quiet = level < level.max() * 0.06
    pieces, open_ = [], []
    for i, (a, b) in enumerate(spans):
        part = near[(near >= a) & (near < b)]
        pieces.append(part)
        open_.append(np.ones(len(part)))
        if i < len(spans) - 1:
            want = int((0.26 if i in breaks else 0.09) / FRAME)
            left = b
            while left > a and quiet[left - 1]:
                left -= 1
            right = b
            while right < spans[i + 1][1] and quiet[right]:
                right += 1
            gap = max(0, want - (right - left))
            pieces.append(np.full(gap, b))
            open_.append(np.zeros(gap))
            if gap:
                k = min(4, len(open_[-2]))
                open_[-2][-k:] *= np.linspace(1, 0.1, k)
    near = np.concatenate(pieces)
    opened = np.concatenate(open_)

    # Pitch in semitones around the centre, drawn per word.
    curve = np.zeros(n)
    curve[first[0]:first[1]] = np.linspace(6.0, -2.0, first[1] - first[0])
    for i, (a, b) in enumerate(spans[1:-1]):
        k = b - a  # every word gets its own accent: up on the vowel, down at the end
        curve[a:b] = np.interp(np.arange(k), [0, k * 0.4, k], [0.0, 2.6, -2.4]) + (1.0 if i % 2 else 0)
    if len(spans) > 1:
        k = last[1] - last[0]
        curve[last[0]:last[1]] = np.interp(np.arange(k), [0, k * 0.35, k * 0.6, k], [2.0, 6.5, 4.0, -6.0])
    curve = np.convolve(np.pad(curve, 4, "edge"), np.ones(9) / 9, "valid")
    voiced = f0 > 0
    natural = np.zeros(n)
    natural[voiced] = 12 * np.log2(f0[voiced] / np.median(f0[voiced]))
    pitch = np.where(voiced, centre_hz * 2 ** ((curve + 0.3 * np.clip(natural, -5, 5)) / 12), 0.0)

    gain_db = np.full(n, -1.0)
    gain_db[first[0]:first[1]] = 1.0
    k = last[1] - last[0]
    gain_db[last[0]:last[1]] = np.interp(np.arange(k), [0, k * 0.65, k], [3.0, 3.0, -9.0])  # no hiss on the tail
    gain_db = np.convolve(np.pad(gain_db, 6, "edge"), np.ones(13) / 13, "valid")

    if rasp > 0:
        gain_db = gain_db + np.where(voiced, 0.0, 1.5)  # keep consonants crisp through the rasp
        hz = np.linspace(0, sr / 2, sp.shape[1])
        sp = sp * 10 ** (4.5 * np.exp(-0.5 * ((hz - 3000) / 1100) ** 2) / 10)
    if effort_db > 0:  # a shout carries more energy above the first formant than calm speech
        hz = np.linspace(0, sr / 2, sp.shape[1])
        sp = sp * 10 ** (effort_db * np.clip((hz - 500) / 1500, 0, 1) / 10)
    if formant != 1.0:  # below 1 = a larger, older-sounding throat
        bins = np.arange(sp.shape[1])
        sp = np.exp(np.array([np.interp(bins / formant, bins, row) for row in np.log(sp)]))
        sp = np.ascontiguousarray(sp)
    rng = np.random.default_rng(7)
    if rasp > 0:
        # Breath noise in the upper bands and small cycle-to-cycle pitch wobble.
        hz = np.linspace(0, sr / 2, ap.shape[1])
        ap = np.clip(ap + rasp * 0.45 * np.clip((hz - 700) / 2500, 0, 1), 0, 1)
        pitch = pitch * (1 + rasp * 0.022 * rng.standard_normal(n))

    y = pw.synthesize(np.ascontiguousarray(np.where(opened > 0, pitch[near], 0.0)), np.ascontiguousarray(sp[near]),
                      np.ascontiguousarray(ap[near]), sr, FRAME * 1000)
    gain = 10 ** (np.interp(np.arange(len(y)) / sr / FRAME, np.arange(len(near)), gain_db[near]) / 20)
    y = np.tanh(y * gain / (np.abs(y).max() + 1e-9) * 1.5)
    y = y * np.interp(np.arange(len(y)) / sr / FRAME, np.arange(len(near)), opened)
    if rasp > 0:
        # Vocal-fry style growl: every other glottal cycle is weaker, by a drifting amount.
        steps = np.arange(len(y)) / sr / FRAME
        hz_now = np.interp(steps, np.arange(len(near)), np.where(pitch[near] > 0, pitch[near], centre_hz))
        phase = 2 * np.pi * np.cumsum(hz_now) / sr
        drift = np.interp(steps, np.arange(0, len(near) + 8, 8), rng.uniform(0.55, 1.0, len(near) // 8 + 2)[:len(np.arange(0, len(near) + 8, 8))])
        buzz = np.interp(steps, np.arange(len(near)), voiced[near].astype(float))
        y = y * (1 + rasp * 0.55 * buzz * drift * np.sin(phase / 2)) / (1 + rasp * 0.3)
        y = np.tanh(y * (1 + rasp))
    fade = int(0.05 * sr)
    y[-fade:] *= np.linspace(1, 0, fade)
    return y.astype(np.float32)
