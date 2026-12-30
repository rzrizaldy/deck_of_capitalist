"""Local synthetic Soloman takes. Run via make-tutorial.sh."""

from pathlib import Path
import numpy as np, subprocess, sys, json, runpy, os
from faster_whisper import WhisperModel

root = Path("tmp/tutorial")
lines = {
    "id": """Kejar target pasar sebelum giliranmu habis.
Dari delapan kartu ini, pilih paling banyak lima.
Ketuk dua kartu dengan angka yang sama.
Nah, itu namanya Pair.
Ketuk Mainkan.
Delapan puluh chip dikali dua, hasilnya seratus enam puluh poin.
Mau lebih?
Empat kartu sewarna jadi Flush.
Kali tujuh, lumayan buat modal malam ini.
Kurang cocok?
Pilih kartunya, lalu ketuk Buang untuk dapat kartu baru.
Batasnya tiga kali dalam satu ronde.
Kartu yang cetak poin jadi bangunan di kotamu.
Bangun tiga aset berbeda dengan warna yang sama, dan kawasan itu dapat bonus chip.
Target tercapai?
Rekrut taipan di Pasar Malam.
Target berikutnya lebih tinggi.
Lewati delapan pasar untuk menang.
Silakan, mejanya sudah siap.""",
    "en": """Reach the market target before you run out of hands.
You've got eight cards, and you can pick up to five.
Try tapping two with the same number.
That's a pair.
Tap Play Hand.
Eighty chips times two gives you a hundred and sixty points.
Feeling ambitious?
Four cards of one colour make a flush.
That's times seven, a tidy little profit.
Bad luck?
Select the cards and tap Discard to draw replacements.
You get three discards per round.
Cards that score become buildings in your city.
Three different buildings of one colour earn that district a chip bonus.
Hit the target?
Hire a tycoon at the Night Market.
The next target is higher.
Clear all eight markets to win.
The table's yours.""",
}
lines = {k: v.splitlines() for k, v in lines.items()}
manifest = root / "lines.json"
previous = json.loads(manifest.read_text()) if manifest.exists() else {}
if "final" not in sys.argv:
    manifest.write_text(json.dumps(lines))
if "final" not in sys.argv:
    rv = runpy.run_path("scripts/render-voice.py")
    anchors = Path("../deck_of_prosperity/tmp/voice-anchors")
    assert all((anchors / f"anchor_soloman_{lang}.wav").exists() for lang in lines)
    voice = rv["OmniVoiceBackend"](anchor_dir=anchors)
for lang, script in lines.items():
    if os.getenv("LANG_ONLY", lang) != lang:
        continue
    asr = WhisperModel(
        "base" if lang == "id" or "final" not in sys.argv else "small.en",
        device="cpu",
        compute_type="int8",
        cpu_threads=3,
        local_files_only=True,
    )

    def check(path):
        segments, _ = asr.transcribe(
            np.frombuffer(
                subprocess.check_output(
                    [
                        "ffmpeg",
                        "-loglevel",
                        "error",
                        "-i",
                        str(path),
                        "-ar",
                        "16000",
                        "-ac",
                        "1",
                        "-f",
                        "f32le",
                        "-",
                    ]
                ),
                dtype=np.float32,
            ),
            language=lang,
            word_timestamps=True,
            condition_on_previous_text=False,
            beam_size=2,
        )
        words = [(w.start, w.end, w.word) for s in segments for w in s.words]
        print(
            path.name,
            words[-1][1] if words else 0,
            "".join(w[2] for w in words),
            flush=True,
        )
        (root / (path.stem + ".json")).write_text(json.dumps(words))

    if "final" in sys.argv:
        check(Path("public/assets/tutorial") / (lang + ".mp4"))
        continue
    for i, line in enumerate(script):
        name = f"{lang}{i}"
        out = root / (name + ".wav")
        if (
            os.getenv("FRESH_TAKES") != "1"
            and previous.get(lang, [])[i : i + 1] == [line]
            and out.exists()
            and (root / (name + ".json")).exists()
        ):
            continue
        spec = rv["LineSpec"](
            "soloman", lang, "tutorial", 1, "tutorial-" + name, line, ""
        )
        voice.synthesize(
            spec,
            out,
            {"id0": 1, "id2": 1, "id8": 1, "id10": 1, "id11": 2, "id13": 1}.get(
                name, 0
            ),
        )
        check(out)
