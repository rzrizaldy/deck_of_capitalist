"""Validate generated files and compare AAC timing to the actual sentence takes."""

import difflib, json, re, subprocess as sp, sys
from pathlib import Path
import numpy as np
from scipy.signal import correlate
from PIL import Image

work = Path("tmp/tutorial")
public = Path("public/assets/tutorial")


def pcm(file):
    return np.frombuffer(
        sp.check_output(
            [
                "ffmpeg",
                "-v",
                "error",
                "-i",
                file,
                "-ar",
                "48000",
                "-ac",
                "1",
                "-f",
                "f32le",
                "-",
            ]
        ),
        np.float32,
    )


def norm(s):
    return re.findall(r"\w+", s.lower())


for lang, script in json.loads((work / "lines.json").read_text()).items():
    if len(sys.argv) > 1 and lang not in sys.argv:
        continue
    poster = public / f"{lang}.webp"
    assert Image.open(poster).size == (1280, 720) and poster.stat().st_size <= 120000
    clean = public / f"{lang}.mp4"
    for file in (clean, Path("release/tutorial") / f"capitalist-{lang}.mp4"):
        probe = json.loads(
            sp.check_output(
                [
                    "ffprobe",
                    "-v",
                    "error",
                    "-show_format",
                    "-show_streams",
                    "-of",
                    "json",
                    file,
                ]
            )
        )
        v, a = probe["streams"]
        assert (
            v["codec_name"],
            v["width"],
            v["height"],
            v["pix_fmt"],
            v["r_frame_rate"],
            a["codec_name"],
        ) == ("h264", 1280, 720, "yuv420p", "30/1", "aac")
        data = file.read_bytes()
        assert 0 < data.index(b"moov") < data.index(b"mdat")
        duration = float(probe["format"]["duration"])
        assert 40 <= duration <= 58 and (file != clean or len(data) <= 6000000)
        print(file, duration, len(data), flush=True)
    loud = sp.run(
        [
            "ffmpeg",
            "-hide_banner",
            "-i",
            clean,
            "-af",
            "ebur128=peak=true",
            "-f",
            "null",
            "-",
        ],
        capture_output=True,
        text=True,
        check=True,
    ).stderr.split("Summary:")[-1]
    print(loud)
    assert float(re.search(r"Peak:\s+(-?[\d.]+)", loud)[1]) < -1
    audio = pcm(clean)
    cues = (public / f"{lang}.vtt").read_text().strip().split("\n\n")[1:]
    assert len(cues) == len(script)
    words = json.loads((work / f"{lang}.json").read_text())
    for i, (line, block) in enumerate(zip(script, cues)):
        timing, *rows = block.splitlines()
        assert len(rows) <= 2 and " ".join(rows) == line
        a, b = [float(t.split(":")[-1]) for t in timing.split(" --> ")]
        take = pcm(work / f"{lang}{i}.wav")
        voiced = np.where(abs(take) > 0.023 * np.max(abs(take)))[0]
        first = (
            np.where(abs(take) > 0.06 * np.max(abs(take)))[0][0]
            if (lang, i) == ("id", 9)
            else voiced[0]
        )
        take = take[first : voiced[-1] + 1]
        lo = max(0, round((a - 0.4) * 48000))
        clip = audio[lo : round((b + 0.4) * 48000)]
        offset = lo + np.argmax(correlate(clip, take, mode="valid", method="fft"))
        err = max(abs(offset / 48000 - a), abs((offset + len(take)) / 48000 - b))
        heard = "".join(w for x, y, w in words if a - 0.095 <= (x + y) / 2 < b + 0.095)
        ratio = difflib.SequenceMatcher(None, norm(line), norm(heard)).ratio()
        print(
            i,
            round(offset / 48000 - a, 3),
            round((offset + len(take)) / 48000 - b, 3),
            round(err, 3),
            round(ratio, 2),
            heard,
        )
        assert err <= 0.30
