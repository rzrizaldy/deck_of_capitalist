#!/usr/bin/env python3
"""Render companion voice callouts from src/game/callouts.ts with a pluggable TTS backend.

Usage:
  tmp/voice-venv/bin/python scripts/render-voice.py [--repo PATH] [--backend omnivoice|voxcpm2|say]
                                                    [--companions abah,azah] [--locales id,en]
                                                    [--ids start-1,nice-2] [--force] [--verify-only]

Backends:
  omnivoice  - mlx-community/OmniVoice (Apache 2.0, 600+ langs incl. native Indonesian & English,
               Apple Silicon MLX, synthetic Voice Design + optional synthetic character anchors)
  voxcpm2    - mlx-community/VoxCPM2-8bit (Apache 2.0, 30 langs incl. Indonesian & English, MLX)
  files      - finished takes made elsewhere, read from --source-dir/<companion>/<id>.wav
  say        - macOS built-in `say` (placeholder fallback only; Damayanti id_ID is robotic)
"""

from __future__ import annotations

import argparse
import difflib
import json
import os
import re
import subprocess
import sys
import tempfile
import time
import zlib
from abc import ABC, abstractmethod
from dataclasses import dataclass
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import numpy as np
import soundfile as sf


@dataclass
class LineSpec:
    companion: str
    locale: str
    event: str
    variant: int
    id: str
    text: str
    clip_rel: str
    preserved: bool = False


# ---------------------------------------------------------------------------
# Parse src/game/callouts.ts directly (single source of truth)
# ---------------------------------------------------------------------------

def parse_callouts_ts(repo_dir: Path) -> List[LineSpec]:
    ts_path = repo_dir / "src" / "game" / "callouts.ts"
    if not ts_path.exists():
        raise FileNotFoundError(f"Missing {ts_path}")

    # Use node to evaluate the exported CALLOUT_SCRIPT and clip mapping cleanly,
    # falling back to regex extraction if node is unavailable.
    node_script = r"""
const fs = require('fs');
const src = fs.readFileSync(process.argv[1], 'utf8');
const match = src.match(/export const CALLOUT_SCRIPT[^=]*=\s*(\{[\s\S]*?\n\});/);
if (!match) { process.exit(2); }
const preservedId = (src.match(/export const PRESERVED_ANTEKASYNC_ID\s*=\s*'([^']+)'/) || [])[1] || null;
const preservedClip = (src.match(/export const PRESERVED_ANTEKASYNC_CLIP\s*=\s*'([^']+)'/) || [])[1] || null;
const bank = Function('return (' + match[1] + ');')();
console.log(JSON.stringify({ bank, preservedId, preservedClip }));
"""
    proc = subprocess.run(
        ["node", "-e", node_script, str(ts_path)],
        capture_output=True,
        text=True,
        check=True,
    )
    payload = json.loads(proc.stdout)
    bank = payload["bank"]
    preserved_id = payload.get("preservedId")
    preserved_clip = payload.get("preservedClip")

    specs: List[LineSpec] = []
    for companion, locales in bank.items():
        for locale, events in locales.items():
            for event, variants in events.items():
                for idx, text in enumerate(variants, start=1):
                    line_id = f"{event}-{idx}"
                    is_preserved = (
                        companion == "gemoy"
                        and locale == "id"
                        and preserved_id is not None
                        and line_id == preserved_id
                    )
                    clip_rel = (
                        preserved_clip
                        if is_preserved and preserved_clip
                        else f"assets/audio/voice/{companion}/{locale}/{line_id}.mp3"
                    )
                    specs.append(
                        LineSpec(
                            companion=companion,
                            locale=locale,
                            event=event,
                            variant=idx,
                            id=line_id,
                            text=text,
                            clip_rel=clip_rel,
                            preserved=is_preserved,
                        )
                    )
    return specs


# ---------------------------------------------------------------------------
# Character Voice Personas (100% synthetic; never clones any real person)
# ---------------------------------------------------------------------------

VOICE_DESIGN_PROMPTS: Dict[str, Dict[str, str]] = {
    "abah": {
        "id": "male, elderly, low pitch",
        "en": "male, elderly, moderate pitch",
    },
    "azah": {
        "id": "female, young adult, high pitch",
        "en": "female, young adult, high pitch, american accent",
    },
    "gemoy": {
        "id": "male, young adult, low pitch",
        "en": "male, young adult, moderate pitch",
    },
    "soloman": {
        "id": "male, middle-aged, very low pitch",
        "en": "male, middle-aged, low pitch, british accent",
    },
}

# Synthetic anchor sentences (used to lock consistent synthetic speaker timbre per character)
ANCHOR_TEXTS: Dict[str, Dict[str, str]] = {
    "abah": {
        "id": "Wah, kopinya masih hangat nih, Nak. Ayo kita main santai tapi mantap hari ini!",
        "en": "Well now, the coffee is still nice and hot, kiddo. Let us play a good round today!",
    },
    "azah": {
        "id": "Ayo cepat, hitungannya sudah pas banget! Siap-siap lihat skor kita meledak tinggi!",
        "en": "Come on, the numbers line up! Get ready to watch this score shoot right up!",
    },
    "gemoy": {
        "id": "Ayo semua! Gebrak meja sekarang! Pasar malam ini resmi milik kita! Gas terus!",
        "en": "Listen up! Slam the table right now! This entire market belongs to us!",
    },
    "soloman": {
        "id": "Tenang saja. Biarkan mereka ribut dulu, kita cukup hitung hasilnya dengan rapi.",
        "en": "Do stay composed. Let them make a fuss while we quietly collect the returns.",
    },
}


# AntekAsync speaks every line with the delivery of his signature shout: a long opener, a
# breath, then a hammered finish. The speaker stays synthetic; antekasync.mp3 is never used
# as a voice reference.
RALLY_COMPANIONS = {"gemoy"}
RALLY_PROMPT = "male, elderly, high pitch"
RALLY_TEXT = "Heeei, kalian semua! Pasar ini, kota ini, tanah ini, semuanya, milik, kita!"
RALLY_MAX_S = 3.6
RALLY_TEMPO = 1.10  # a little quicker, with the gaps between words kept in proportion
RALLY_STYLE = {"centre_hz": 212.0, "rasp": 1.0, "formant": 0.90, "effort_db": 5.0}  # old, hoarse and shouting


@dataclass
class Character:
    """How one companion speaks: a synthetic reference take plus light pace and melody shaping."""
    anchor: str
    text: str
    tempo: float  # below 1 = slower
    lilt: float  # how wide the pitch swings; 1 = as spoken
    max_s: float
    language: str
    instruct: str
    seed: int
    seconds: float


CHARACTERS: Dict[Tuple[str, str], Character] = {
    # Thick Javanese accent: the reference take is spoken in Javanese. Slow, never sleepy.
    ("soloman", "id"): Character(
        "soloman_medok", "Monggo, pinarak rumiyin. Kula badhe ngetang arta niki alon-alon mawon, nggih. Mboten sah kesusu.",
        0.93, 1.15, 3.6, "jv", "male, middle-aged, very low pitch", 12, 7.2),
    # A learned elder: calm, exact and warm.
    ("abah", "id"): Character(
        "abah_cendekia", "Mari kita amati bersama. Kalau polanya sudah terbaca, hitungannya jadi mudah. Begitulah cara kita belajar.",
        0.96, 1.0, 3.6, "id", "male, elderly, low pitch", 21, 6.8),
    # Coquettish: sing-song and a touch drawn out.
    ("azah", "id"): Character(
        "azah_kemayu", "Ih, kamu ini, ya. Sini, dong, temani aku sebentar. Aduh, manis sekali kartumu itu, Sayang.",
        0.95, 1.3, 3.4, "id", "female, young adult, high pitch", 31, 6.8),
}


def widen_melody(audio: np.ndarray, sr: int, lilt: float) -> np.ndarray:
    """Scale pitch movement around the speaker's own middle note; timing and timbre stay."""
    import pyworld as pw

    x = np.ascontiguousarray(audio, dtype=np.float64)
    f0, t = pw.harvest(x, sr, f0_floor=70, f0_ceil=700)
    f0 = pw.stonemask(x, f0, t, sr)
    voiced = f0 > 0
    if lilt == 1.0 or not voiced.any():
        return audio
    mid = np.median(f0[voiced])
    shaped = np.where(voiced, mid * (np.maximum(f0, 1.0) / mid) ** lilt, 0.0)
    y = pw.synthesize(np.ascontiguousarray(shaped), pw.cheaptrick(x, f0, t, sr), pw.d4c(x, f0, t, sr), sr)
    return y.astype(np.float32)


def word_spans(text: str, heard: List[Tuple[str, float, float]]) -> List[Tuple[float, float]]:
    """Time each scripted word by matching letters against what the recogniser heard."""
    clean = lambda v: re.sub(r"[^a-z0-9]", "", v.lower())
    chars, times = "", []
    for word, a, b in heard:
        w = clean(word)
        chars += w
        times += [(a + (b - a) * i / len(w), a + (b - a) * (i + 1) / len(w)) for i in range(len(w))]
    words = [clean(w) for w in text.split() if clean(w)]
    script = "".join(words)
    if not chars or not script:
        return []
    xs, ys = [0.0], [times[0][0]]
    for block in difflib.SequenceMatcher(None, script, chars, autojunk=False).get_matching_blocks():
        for k in range(block.size):
            xs.append(block.a + k + 0.5)
            ys.append(sum(times[block.b + k]) / 2)
    xs.append(float(len(script)))
    ys.append(times[-1][1])
    edges = np.interp(np.cumsum([0] + [len(w) for w in words]), xs, ys)
    return [(float(a), float(b)) for a, b in zip(edges[:-1], edges[1:])]


# ---------------------------------------------------------------------------
# Pluggable Backend Interface
# ---------------------------------------------------------------------------

class VoiceBackend(ABC):
    name: str = "base"

    @abstractmethod
    def license_info(self) -> Dict[str, str]:
        ...

    @abstractmethod
    def synthesize(self, spec: LineSpec, out_wav: Path, attempt: int = 0) -> None:
        ...


class OmniVoiceBackend(VoiceBackend):
    name = "omnivoice"

    def __init__(self, model_id: str = "mlx-community/OmniVoice", use_anchors: bool = True, anchor_dir: Optional[Path] = None):
        from mlx_audio.tts import load
        self.model_id = model_id
        self.model = load(model_id)
        self.sample_rate = getattr(self.model, "sample_rate", 24000)
        self.use_anchors = use_anchors
        self.anchor_dir = anchor_dir or Path(tempfile.gettempdir()) / "omnivoice-anchors"
        self.anchor_dir.mkdir(parents=True, exist_ok=True)
        self._anchors: Dict[Tuple[str, str], Tuple[Path, str, object]] = {}

    def license_info(self) -> Dict[str, str]:
        return {
            "backend": self.name,
            "model": self.model_id,
            "upstream": "k2-fsa/OmniVoice",
            "model_license": "Apache-2.0",
            "runtime_license": "MIT (mlx-audio)",
            "voice_license": "Synthetic voices generated via text-prompted Voice Design (no real-person cloning)",
        }

    def _get_anchor(self, companion: str, locale: str) -> Tuple[Path, str, object]:
        rally = companion in RALLY_COMPANIONS
        if rally:
            locale = "rally"
        character = CHARACTERS.get((companion, locale))
        key = (companion, locale)
        if key in self._anchors:
            return self._anchors[key]
        wav_path = self.anchor_dir / f"anchor_{character.anchor if character else companion + '_' + locale}.wav"
        ref_text = RALLY_TEXT if rally else character.text if character else ANCHOR_TEXTS[companion][locale]
        if not wav_path.exists():
            import mlx.core as mx
            if rally:
                take = dict(language="id", instruct=RALLY_PROMPT, num_steps=24, guidance_scale=2.5, duration_s=6.0)
                mx.random.seed(50)
            elif character:
                take = dict(language=character.language, instruct=character.instruct, num_steps=24,
                            guidance_scale=2.2, duration_s=character.seconds)
                mx.random.seed(character.seed)
            else:
                take = dict(language=locale, instruct=VOICE_DESIGN_PROMPTS[companion][locale], num_steps=32,
                            guidance_scale=2.0)
            res = list(self.model.generate(text=ref_text, **take))
            audio = np.array(res[0].audio, dtype=np.float32)
            sr = getattr(res[0], "sample_rate", None) or self.sample_rate
            sf.write(str(wav_path), audio, sr)
        ref_tokens = None
        tok = getattr(self.model, "audio_tokenizer", None) or getattr(self.model, "tokenizer", None)
        if tok is not None:
            try:
                from mlx_audio.tts.models.omnivoice.utils import create_voice_clone_prompt
                ref_tokens = create_voice_clone_prompt(str(wav_path), tokenizer=tok, ref_text=ref_text)
            except Exception:
                ref_tokens = None
        self._anchors[key] = (wav_path, ref_text, ref_tokens)
        return wav_path, ref_text, ref_tokens

    def synthesize(self, spec: LineSpec, out_wav: Path, attempt: int = 0) -> None:
        import mlx.core as mx

        mx.random.seed(1000 + zlib.crc32(f"{spec.companion}/{spec.locale}/{spec.id}".encode()) % 100000 + attempt * 137)
        instruct = VOICE_DESIGN_PROMPTS[spec.companion][spec.locale]

        # Normalize ALL-CAPS text slightly for cleaner TTS pronunciation while keeping exclamation energy
        spoken_text = spec.text
        if spoken_text.isupper():
            spoken_text = spoken_text.capitalize()
            spoken_text = re.sub(r"([.!?]\s+)([a-z])", lambda m: m.group(1) + m.group(2).upper(), spoken_text)
            spoken_text = re.sub(r"\bi\b", "I", spoken_text)

        kwargs = {
            "text": spoken_text,
            "language": spec.locale,
            "num_steps": 24 if attempt == 0 else 32,
            "guidance_scale": 2.0 + 0.15 * min(attempt, 2),
        }
        if self.use_anchors:
            ref_wav, ref_text, ref_tokens = self._get_anchor(spec.companion, spec.locale)
            if ref_tokens is not None:
                kwargs["ref_tokens"] = ref_tokens
            else:
                kwargs["ref_audio"] = str(ref_wav)
            kwargs["ref_text"] = ref_text
            if spec.companion in RALLY_COMPANIONS:
                # Unhurried, so every syllable can land.
                letters = len(re.sub(r"\W", "", spec.text))
                kwargs["duration_s"] = float(np.clip(0.9 + letters * 0.08, 1.9, 2.9))
        else:
            kwargs["instruct"] = instruct

        results = list(self.model.generate(**kwargs))
        audio = np.array(results[0].audio, dtype=np.float32)
        sr = getattr(results[0], "sample_rate", None) or self.sample_rate
        sf.write(str(out_wav), audio, sr)


class VoxCPM2Backend(VoiceBackend):
    name = "voxcpm2"

    def __init__(self, model_id: str = "mlx-community/VoxCPM2-8bit"):
        from mlx_audio.tts import load
        self.model_id = model_id
        self.model = load(model_id)
        self.sample_rate = getattr(self.model, "sample_rate", 48000)

    def license_info(self) -> Dict[str, str]:
        return {
            "backend": self.name,
            "model": self.model_id,
            "upstream": "openbmb/VoxCPM2",
            "model_license": "Apache-2.0",
            "runtime_license": "MIT (mlx-audio)",
            "voice_license": "Synthetic voices generated via Voice Design instruct",
        }

    def synthesize(self, spec: LineSpec, out_wav: Path, attempt: int = 0) -> None:
        instruct = VOICE_DESIGN_PROMPTS[spec.companion][spec.locale]
        spoken_text = spec.text.capitalize() if spec.text.isupper() else spec.text
        res = next(
            self.model.generate(
                text=spoken_text,
                instruct=instruct,
                cfg_value=2.0 + 0.25 * attempt,
            )
        )
        audio = np.array(res.audio, dtype=np.float32)
        sr = getattr(res, "sample_rate", None) or self.sample_rate
        sf.write(str(out_wav), audio, sr)


class SayBackend(VoiceBackend):
    name = "say"

    VOICES = {
        ("abah", "id"): ("Damayanti", "175"),
        ("azah", "id"): ("Damayanti", "215"),
        ("gemoy", "id"): ("Damayanti", "210"),
        ("soloman", "id"): ("Damayanti", "165"),
        ("abah", "en"): ("Grandpa (English (US))", "185"),
        ("azah", "en"): ("Samantha", "205"),
        ("gemoy", "en"): ("Rocko (English (US))", "215"),
        ("soloman", "en"): ("Daniel", "175"),
    }

    def license_info(self) -> Dict[str, str]:
        return {
            "backend": self.name,
            "model": "macOS say (placeholder only)",
            "model_license": "Apple macOS system speech (placeholder only; do not ship as final)",
            "voice_license": "macOS system voices",
        }

    def synthesize(self, spec: LineSpec, out_wav: Path, attempt: int = 0) -> None:
        voice, rate = self.VOICES[(spec.companion, spec.locale)]
        aiff = out_wav.with_suffix(".aiff")
        subprocess.run(
            ["say", "-v", voice, "-r", rate, "-o", str(aiff), spec.text],
            check=True,
            capture_output=True,
        )
        subprocess.run(
            ["ffmpeg", "-y", "-i", str(aiff), "-ac", "1", "-ar", "24000", str(out_wav)],
            check=True,
            capture_output=True,
        )
        aiff.unlink(missing_ok=True)


class FilesBackend(VoiceBackend):
    """Installs finished takes. They are trimmed, levelled and checked like any other clip."""
    name = "files"

    def __init__(self, source_dir: Path):
        self.source_dir = source_dir

    def license_info(self) -> Dict[str, str]:
        return {"backend": self.name, "source": str(self.source_dir)}

    def synthesize(self, spec: LineSpec, out_wav: Path, attempt: int = 0) -> None:
        audio, rate = sf.read(str(self.source_dir / spec.companion / f"{spec.id}.wav"), dtype="float32", always_2d=True)
        sf.write(str(out_wav), audio.mean(axis=1), rate)


def create_backend(name: str, use_anchors: bool = True, anchor_dir: Optional[Path] = None,
                   source_dir: Optional[Path] = None) -> VoiceBackend:
    if name == "files":
        if source_dir is None:
            raise ValueError("--backend files needs --source-dir")
        return FilesBackend(source_dir)
    if name == "omnivoice":
        return OmniVoiceBackend(use_anchors=use_anchors, anchor_dir=anchor_dir)
    if name == "voxcpm2":
        return VoxCPM2Backend()
    if name == "say":
        return SayBackend()
    raise ValueError(f"Unknown backend: {name}")


# ---------------------------------------------------------------------------
# FFmpeg Mastering: trim silence, mono, -16 LUFS, 48 kbps mp3
# ---------------------------------------------------------------------------

def master_to_mp3(in_wav: Path, out_mp3: Path, speed_up_if_long: bool = True, tempo: float = 1.0,
                  trim: bool = True) -> None:
    out_mp3.parent.mkdir(parents=True, exist_ok=True)

    # Pass 1: clean highpass + trim leading/trailing silence into temp wav
    trimmed = in_wav.with_suffix(".trimmed.wav")
    trim_filter = (
        "highpass=f=75,"
        "silenceremove=start_periods=1:start_duration=0.02:start_threshold=-40dB:detection=peak,"
        "areverse,"
        "silenceremove=start_periods=1:start_duration=0.02:start_threshold=-40dB:detection=peak,"
        "areverse,"
        "apad=pad_dur=0.03"
    )
    if not trim:  # finished takes: another trim would eat soft first and last sounds
        trim_filter = "highpass=f=75,apad=pad_dur=0.03"
    subprocess.run(
        ["ffmpeg", "-y", "-i", str(in_wav), "-af", trim_filter, "-ac", "1", "-ar", "44100", str(trimmed)],
        check=True,
        capture_output=True,
    )

    # Check trimmed duration; if slightly over 2.0s (up to 2.5s), apply subtle atempo so it stays punchy
    dur = probe_duration(trimmed)
    atempo_prefix = "" if tempo == 1.0 else f"atempo={tempo:.3f},"
    if speed_up_if_long and dur > 2.05:
        factor = min(1.22, dur / 1.92)
        atempo_prefix = f"atempo={factor:.3f},"

    # Pass 2a: measure loudnorm stats for accurate two-pass -16 LUFS normalization
    measure = subprocess.run(
        [
            "ffmpeg",
            "-i",
            str(trimmed),
            "-af",
            f"{atempo_prefix}loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json",
            "-f",
            "null",
            "-",
        ],
        capture_output=True,
        text=True,
    )
    norm_filter = f"{atempo_prefix}loudnorm=I=-16:TP=-1.5:LRA=11"
    m = re.search(r"\{[^{}]*\"input_i\"[^{}]*\}", measure.stderr, re.S)
    if m:
        try:
            stats = json.loads(m.group(0))
            if stats.get("input_i") != "-inf":
                norm_filter = (
                    f"{atempo_prefix}loudnorm=I=-16:TP=-1.5:LRA=11:linear=true:"
                    f"measured_I={stats['input_i']}:measured_TP={stats['input_tp']}:"
                    f"measured_LRA={stats['input_lra']}:measured_thresh={stats['input_thresh']}:"
                    f"offset={stats['target_offset']}"
                )
        except json.JSONDecodeError:
            pass

    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-i",
            str(trimmed),
            "-af",
            norm_filter,
            "-ac",
            "1",
            "-ar",
            "44100",
            "-c:a",
            "libmp3lame",
            "-b:a",
            "48k",
            str(out_mp3),
        ],
        check=True,
        capture_output=True,
    )
    trimmed.unlink(missing_ok=True)


# ---------------------------------------------------------------------------
# Verification: ffprobe duration, volumedetect peak/mean, faster-whisper ASR
# ---------------------------------------------------------------------------

def probe_duration(path: Path) -> float:
    proc = subprocess.run(
        [
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            str(path),
        ],
        capture_output=True,
        text=True,
        check=True,
    )
    return float(proc.stdout.strip() or 0.0)


def probe_volume(path: Path) -> Tuple[float, float]:
    proc = subprocess.run(
        ["ffmpeg", "-i", str(path), "-af", "volumedetect", "-f", "null", "-"],
        capture_output=True,
        text=True,
    )
    max_m = re.search(r"max_volume:\s*([-\d.]+)\s*dB", proc.stderr)
    mean_m = re.search(r"mean_volume:\s*([-\d.]+)\s*dB", proc.stderr)
    max_db = float(max_m.group(1)) if max_m else -99.0
    mean_db = float(mean_m.group(1)) if mean_m else -99.0
    return max_db, mean_db


def decode_16k_mono(path: Path) -> np.ndarray:
    proc = subprocess.run(
        [
            "ffmpeg",
            "-v",
            "error",
            "-i",
            str(path),
            "-f",
            "f32le",
            "-acodec",
            "pcm_f32le",
            "-ac",
            "1",
            "-ar",
            "16000",
            "-",
        ],
        capture_output=True,
        check=True,
    )
    return np.frombuffer(proc.stdout, dtype=np.float32)


def normalize_text(s: str) -> str:
    s = s.lower()
    s = re.sub(r"['’]", "", s)
    s = re.sub(r"[^a-z0-9\s]", " ", s)
    return re.sub(r"\s+", " ", s).strip()


class WhisperVerifier:
    def __init__(self) -> None:
        from faster_whisper import WhisperModel

        self.models: Dict[str, WhisperModel] = {}
        try:
            self.models["base"] = WhisperModel("base", device="cpu", compute_type="int8", local_files_only=True)
        except Exception:
            self.models["base"] = None
        try:
            self.models["en"] = WhisperModel("small.en", device="cpu", compute_type="int8", local_files_only=True)
        except Exception:
            self.models["en"] = self.models.get("base")

    def transcribe(self, mp3_path: Path, locale: str) -> Optional[str]:
        model = self.models.get("en") if locale == "en" else self.models.get("base")
        if model is None:
            return None
        audio = decode_16k_mono(mp3_path)
        if len(audio) < 800:
            return ""
        segs, _ = model.transcribe(audio, language=locale, beam_size=3, vad_filter=False)
        return " ".join(s.text.strip() for s in segs).strip()

    def words(self, path: Path, locale: str) -> List[Tuple[str, float, float]]:
        model = self.models.get("en") if locale == "en" else self.models.get("base")
        if model is None:
            return []
        segs, _ = model.transcribe(decode_16k_mono(path), language=locale, beam_size=3, word_timestamps=True)
        return [(w.word, float(w.start), float(w.end)) for s in segs for w in (s.words or [])]


def text_similarity(expected: str, actual: str) -> float:
    a = normalize_text(expected)
    b = normalize_text(actual)
    if not a or not b:
        return 0.0
    return difflib.SequenceMatcher(None, a, b).ratio()


def verify_clip(spec: LineSpec, mp3_path: Path, verifier: Optional[WhisperVerifier]) -> Dict[str, object]:
    if not mp3_path.exists():
        return {"id": spec.id, "clip": spec.clip_rel, "ok": False, "error": "missing"}
    dur = probe_duration(mp3_path)
    max_db, mean_db = probe_volume(mp3_path)
    size = mp3_path.stat().st_size
    transcript = verifier.transcribe(mp3_path, spec.locale) if verifier else None
    sim = text_similarity(spec.text, transcript or "") if transcript is not None else None

    issues: List[str] = []
    if max_db < -24.0 or mean_db < -42.0:
        issues.append("silent")
    if dur < 0.25:
        issues.append("too_short")
    character = CHARACTERS.get((spec.companion, spec.locale))
    limit = RALLY_MAX_S if spec.companion in RALLY_COMPANIONS else character.max_s if character else 2.35
    if not spec.preserved and dur > limit:
        issues.append("too_long")
    if sim is not None and sim < 0.50:
        issues.append("low_asr_match")

    return {
        "companion": spec.companion,
        "locale": spec.locale,
        "id": spec.id,
        "text": spec.text,
        "clip": spec.clip_rel,
        "preserved": spec.preserved,
        "size_bytes": size,
        "duration_s": round(dur, 3),
        "max_db": round(max_db, 1),
        "mean_db": round(mean_db, 1),
        "transcript": transcript,
        "similarity": round(sim, 3) if sim is not None else None,
        "issues": issues,
        "ok": len(issues) == 0,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Render & verify companion voice callouts.")
    parser.add_argument("--repo", type=Path, default=Path.cwd(), help="Repository root containing src/game/callouts.ts")
    parser.add_argument("--backend", default="omnivoice", choices=["omnivoice", "voxcpm2", "files", "say"])
    parser.add_argument("--source-dir", type=Path, default=None, help="Finished takes for --backend files")
    parser.add_argument("--no-anchors", action="store_true", help="Disable synthetic character anchor conditioning")
    parser.add_argument("--anchor-dir", type=Path, default=None, help="Directory for cached synthetic voice anchors")
    parser.add_argument("--companions", default="", help="Comma-separated filter (e.g. abah,azah)")
    parser.add_argument("--locales", default="", help="Comma-separated filter (e.g. id,en)")
    parser.add_argument("--ids", default="", help="Comma-separated callout ID filter (e.g. start-1,cleared-2)")
    parser.add_argument("--force", action="store_true", help="Re-render clips that already exist")
    parser.add_argument("--retries", type=int, default=2, help="Auto-retry count for weak clips")
    parser.add_argument("--verify-only", action="store_true", help="Skip rendering; only verify existing clips")
    parser.add_argument("--no-whisper", action="store_true", help="Skip faster-whisper transcription check")
    parser.add_argument("--report", type=Path, default=None, help="Write JSON verification report here")
    args = parser.parse_args()

    repo_dir = args.repo.resolve()
    specs = parse_callouts_ts(repo_dir)

    comp_filter = {c.strip() for c in args.companions.split(",") if c.strip()}
    loc_filter = {l.strip() for l in args.locales.split(",") if l.strip()}
    id_filter = {i.strip() for i in args.ids.split(",") if i.strip()}

    selected = [
        s for s in specs
        if (not comp_filter or s.companion in comp_filter)
        and (not loc_filter or s.locale in loc_filter)
        and (not id_filter or s.id in id_filter)
    ]

    print(f"[{repo_dir.name}] Loaded {len(selected)}/{len(specs)} callouts from src/game/callouts.ts")

    verifier = None if args.no_whisper else WhisperVerifier()
    backend: Optional[VoiceBackend] = None
    license_meta: Dict[str, str] = {}

    if not args.verify_only:
        anchor_dir = args.anchor_dir or (repo_dir / "tmp" / "voice-anchors")
        backend = create_backend(args.backend, use_anchors=not args.no_anchors, anchor_dir=anchor_dir,
                                 source_dir=args.source_dir)
        license_meta = backend.license_info()
        print("Backend:", json.dumps(license_meta))

    results: List[Dict[str, object]] = []
    with tempfile.TemporaryDirectory(prefix="render-voice-") as tmp:
        tmp_dir = Path(tmp)
        for idx, spec in enumerate(selected, start=1):
            mp3_path = repo_dir / "public" / spec.clip_rel
            if spec.preserved:
                info = verify_clip(spec, mp3_path, verifier)
                results.append(info)
                print(f"[{idx:3d}/{len(selected)}] PRESERVED {spec.clip_rel} dur={info.get('duration_s')}s asr={info.get('transcript')!r}")
                continue

            if not args.verify_only and (args.force or not mp3_path.exists()):
                assert backend is not None
                best_info: Optional[Dict[str, object]] = None
                best_mp3: Optional[Path] = None
                for attempt in range(1 if args.backend == "files" else args.retries + 1):
                    raw_wav = tmp_dir / f"{spec.companion}_{spec.locale}_{spec.id}_{attempt}.wav"
                    cand_mp3 = tmp_dir / f"{spec.companion}_{spec.locale}_{spec.id}_{attempt}.mp3"
                    t0 = time.time()
                    backend.synthesize(spec, raw_wav, attempt=attempt)
                    rally = spec.companion in RALLY_COMPANIONS and args.backend == "omnivoice"
                    if rally and verifier:
                        from rally_delivery import shape_rally
                        audio, rate = sf.read(str(raw_wav), dtype="float32")
                        heard = verifier.words(raw_wav, spec.locale)
                        clear = text_similarity(spec.text, " ".join(w[0] for w in heard))
                        spans = word_spans(spec.text, heard)
                        script = [w for w in spec.text.split() if re.search(r"\w", w)]
                        breaks = tuple(i for i, w in enumerate(script[:-1]) if re.search(r"[,.!?]$", w))
                        if not spans:
                            spans = [(0.0, len(audio) / rate)]
                        sf.write(str(raw_wav), shape_rally(audio, rate, spans, breaks, **RALLY_STYLE), rate)
                    character = CHARACTERS.get((spec.companion, spec.locale)) if args.backend == "omnivoice" else None
                    if character:
                        audio, rate = sf.read(str(raw_wav), dtype="float32")
                        sf.write(str(raw_wav), widen_melody(audio, rate, character.lilt), rate)
                    master_to_mp3(raw_wav, cand_mp3, speed_up_if_long=not rally and not character and args.backend != "files",
                                  tempo=RALLY_TEMPO if rally else character.tempo if character else 1.0,
                                  trim=args.backend != "files")
                    info = verify_clip(spec, cand_mp3, verifier)
                    if rally and verifier:
                        # Heavy rasp confuses the recogniser, so also judge the take before shaping.
                        info["take_similarity"] = round(clear, 3)
                        info["similarity"] = round((clear + (info["similarity"] or 0)) / 2, 3)
                    gen_s = time.time() - t0
                    sim = info.get("similarity")
                    print(
                        f"[{idx:3d}/{len(selected)}] {spec.companion}/{spec.locale}/{spec.id} (try {attempt+1}) "
                        f"dur={info['duration_s']}s peak={info['max_db']}dB sim={sim} "
                        f"asr={info.get('transcript')!r} ({gen_s:.1f}s)"
                    )
                    if best_info is None or (
                        (info["ok"] and not best_info["ok"])
                        or (
                            info["ok"] == best_info["ok"]
                            and (info.get("similarity") or 0) > (best_info.get("similarity") or 0)
                        )
                    ):
                        best_info = info
                        best_mp3 = cand_mp3
                    if info["ok"] and (sim is None or sim >= (0.85 if rally else 0.78 if spec.locale == "en" else 0.65)):
                        break
                assert best_mp3 is not None and best_info is not None
                mp3_path.parent.mkdir(parents=True, exist_ok=True)
                mp3_path.write_bytes(best_mp3.read_bytes())
                results.append(best_info)
            else:
                info = verify_clip(spec, mp3_path, verifier)
                results.append(info)
                if args.verify_only:
                    flag = "OK" if info["ok"] else f"WARN({','.join(info['issues'])})"
                    print(
                        f"[{idx:3d}/{len(selected)}] {flag:18s} {spec.companion}/{spec.locale}/{spec.id} "
                        f"dur={info.get('duration_s')}s peak={info.get('max_db')}dB sim={info.get('similarity')} "
                        f"text={spec.text!r} asr={info.get('transcript')!r}"
                    )

    total_bytes = sum(int(r.get("size_bytes", 0)) for r in results)
    weak = [r for r in results if not r.get("ok")]
    summary = {
        "repo": str(repo_dir),
        "backend": license_meta,
        "count": len(results),
        "ok_count": len(results) - len(weak),
        "weak_count": len(weak),
        "total_bytes": total_bytes,
        "total_mb": round(total_bytes / (1024 * 1024), 3),
        "clips": results,
    }
    print(
        f"\nSUMMARY [{repo_dir.name}]: {summary['ok_count']}/{summary['count']} OK, "
        f"{summary['weak_count']} flagged, total={summary['total_mb']:.2f} MB"
    )
    if args.report:
        args.report.parent.mkdir(parents=True, exist_ok=True)
        args.report.write_text(json.dumps(summary, indent=2, ensure_ascii=False))
        print(f"Report written to {args.report}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
