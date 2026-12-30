"""Offline edit, using game pixels from tutorial-capture and local voice takes."""

from pathlib import Path
import subprocess as sp
import json, sys, math, functools
import cv2, numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter
from fontTools.ttLib import TTFont

T = Path("tmp/tutorial")
OUT = Path("public/assets/tutorial")
SOC = Path("release/tutorial")
for path in (OUT, SOC):
    path.mkdir(parents=True, exist_ok=True)
font = TTFont(
    "node_modules/@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2"
)
font.flavor = None
font.save(T / "manrope.ttf")
cv2.setNumThreads(2)
sr = 48000
fps = 30
ff = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y"]


def samples(path):
    return np.frombuffer(
        sp.check_output(
            ff + ["-i", str(path), "-ar", str(sr), "-ac", "1", "-f", "f32le", "-"]
        ),
        np.float32,
    )


def gain(a, db):
    return a * (10 ** (db / 20) / np.sqrt(np.mean(a * a)))


def stamp(t):
    ms = round(t * 1000)
    return f"00:00:{ms//1000:02}.{ms%1000:03}"


def wrap(text):
    if text.startswith("Bangun tiga"):
        return text.replace("yang sama,", "\nyang sama,").replace(" \n", "\n")
    if len(text) <= 38:
        return text
    words = text.split()
    a, b = min(
        [(" ".join(words[:i]), " ".join(words[i:])) for i in range(1, len(words))],
        key=lambda p: abs(len(p[0]) - len(p[1])) - 8 * int(p[0].endswith(",")),
    )
    return a + "\n" + b


def audio(lang, lines):
    parts = [np.zeros(int(0.38 * sr), np.float32)]
    cues = []
    for i, line in enumerate(lines):
        a = samples(T / f"{lang}{i}.wav")
        loud = np.where(abs(a) > max(abs(a)) * 0.023)[0]
        # Exclude the intake of breath before the Indonesian question.
        first = (
            np.where(abs(a) > max(abs(a)) * 0.06)[0][0] - 4800
            if (lang, i) == ("id", 9)
            else loud[0] - 2400
        )
        a = a[max(0, first) : loud[-1] + 4200].copy()
        a[:480] *= np.linspace(0, 1, 480)
        a[-960:] *= np.linspace(1, 0, 960)
        start = sum(map(len, parts)) / sr
        cues.append((start, start + len(a) / sr, wrap(line)))
        gap = 0.32 if i in [0, 1, 3, 4, 5, 8, 11, 13, 15, 17] else 0.19
        if i == 13:
            gap = 1.60
        if i in (3, 4, 14, 15):
            gap = max(gap, 0.46)
        parts.extend([gain(a, -18), np.zeros(round(gap * sr), np.float32)])
    v = np.concatenate(parts)
    frames = math.ceil((len(v) / sr + 0.62) * fps)
    assert 1200 <= frames <= 1740, frames
    n = frames * sr // fps
    v = np.pad(v, (0, n - len(v)))
    bg = Path("public/assets/audio")
    music = np.resize(gain(samples(bg / "midnight.mp3"), -31), n)
    time = np.arange(n) / sr
    duck = np.ones(n)
    for start, end, _ in cues:
        duck = np.minimum(
            duck,
            np.interp(
                time, [start - 0.17, start, end - 0.03, end + 0.23], [1, 0.56, 0.56, 1]
            ),
        )
    mix = v + music * duck * np.clip(
        np.minimum(time / 0.4, (n / sr - time) / 0.9), 0, 1
    )
    for i, f, k in [
        (1, 0.05, "deal"),
        (2, 0.26, "clack"),
        (2, 0.7, "clack"),
        (4, 0.63, "snap"),
        (5, 0.68, "coins"),
        (7, 0.25, "slide"),
        (8, 0.22, "coins"),
        (10, 0.58, "snap"),
        (10, 0.81, "deal"),
        (14, 0.68, "coins"),
        (15, 0.65, "clack"),
        (18, 0.04, "slide"),
    ]:
        a, b, _ = cues[i]
        j = round((a + (b - a) * f) * sr)
        fx = gain(samples(bg / (k + ".wav")), -30)
        mix[j : j + len(fx)] += fx
    sp.run(
        ff
        + [
            "-f",
            "f32le",
            "-ar",
            str(sr),
            "-ac",
            "1",
            "-i",
            "-",
            "-af",
            f"loudnorm=I=-16:TP=-1.8:LRA=7,aresample=48000,volume={1.9 if lang == 'en' else 0.8}dB,alimiter=limit=0.75:level=0:latency=1",
            "-ar",
            str(sr),
            str(T / f"{lang}-mix.wav"),
        ],
        input=mix.astype("f").tobytes(),
        check=True,
    )
    (OUT / f"{lang}.vtt").write_text(
        "WEBVTT\n\n"
        + "".join(f"{stamp(a)} --> {stamp(b)}\n{c}\n\n" for a, b, c in cues)
    )
    print(lang, frames / fps, "seconds", flush=True)
    return cues, frames


gold = "#ffd76e"
ivory = "#fff4df"


@functools.lru_cache(None)
def face(size):
    font = ImageFont.truetype(str(T / "manrope.ttf"), size)
    font.set_variation_by_axes([800])
    return font


def text(img, xy, string, size, color=ivory):
    d = ImageDraw.Draw(img)
    d.text(xy, string, fill=color, font=face(size), anchor="mm")


@functools.lru_cache(8)
def shot(lang, name):
    p = T / (lang + "-" + name)
    return Image.open(p.with_suffix(".png")).convert("RGB"), json.loads(
        p.with_suffix(".json").read_text()
    )


def crop(lang, name, box, index=0):
    frame, boxes = shot(lang, name)
    x, y, w, h = boxes[box][index] if isinstance(box, str) else box
    return frame.crop((x * 2, y * 2, (x + w) * 2, (y + h) * 2))


def mount(im, tile, x, y, width, r=18, border=None):
    height = round(width * tile.height / tile.width)
    a, b = round(x - width / 2), round(y - height / 2)
    assert a >= 0 and b >= 0 and a + width <= 1280 and b + height <= 720, (
        a,
        b,
        width,
        height,
    )
    mask = Image.new("L", (width, height))
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, width - 1, height - 1), r, 255)
    im.paste(tile.resize((width, height), Image.Resampling.LANCZOS), (a, b), mask)
    if border:
        ImageDraw.Draw(im).rounded_rectangle(
            (a - 2, b - 2, a + width + 1, b + height + 1),
            r + 2,
            outline=border,
            width=3,
        )


@functools.lru_cache(2)
def background(lang):
    im = shot(lang, "start")[0].resize((1280, 720)).filter(ImageFilter.GaussianBlur(48))
    arr = np.asarray(im, dtype=float)
    y, x = np.ogrid[-1:1:720j, -1:1:1280j]
    light = np.clip(1 - 0.5 * x * x - 0.8 * y * y, 0, 1)[:, :, None]
    return Image.fromarray(
        (arr * 0.35 + [1, 5, 8] + light * [2, 22, 19]).astype("uint8")
    )


def board(lang, i, step):
    idn = lang == "id"

    def tr(a, b):
        return a if idn else b

    titles = [
        tr("Target pasar", "Market target"),
        tr("Pilih 1–5 kartu", "Pick 1–5 cards"),
        tr("Dua angka sama", "Two matching numbers"),
        "Pair",
        tr("Mainkan", "Play hand"),
        tr("Chip  ×  Pengali  =  Skor", "Chips  ×  Multiplier  =  Score"),
        tr("Cari satu warna", "Look for one colour"),
        tr("Empat sewarna  •  Flush", "Four of one colour  •  Flush"),
        "Flush",
        tr("Belum cocok?", "Bad draw?"),
        tr("Buang", "Discard"),
        tr("3 kali per ronde", "3 discards per round"),
        tr("Kotamu", "Your city"),
        tr("Bonus kawasan", "District bonus"),
        tr("Target tercapai", "Target cleared"),
        tr("Pasar Malam", "Night Market"),
        tr("Ronde berikutnya", "Next round"),
        tr("Menangkan 8 pasar", "Win all 8 markets"),
        "Deck of Capitalist",
    ]
    im = background(lang).copy()
    draw = ImageDraw.Draw(im)
    for x, s in [(62, 1), (1218, -1)]:
        draw.line((x, 78, x + s * 186, 78), fill="#ab9258", width=2)
        draw.polygon(
            [
                (x + s * 190, 78),
                (x + s * 198, 70),
                (x + s * 206, 78),
                (x + s * 198, 86),
            ],
            gold,
        )
    if i == 13 and step:
        titles[i] = tr("Empat angka sama", "Four matching numbers")
    text(im, (640, 77), titles[i], 43, gold)

    def put(n, box, x, y, w, j=0, edge=None, r=18):
        mount(im, crop(lang, n, box, j), x, y, w, r, edge)

    def hand(n, indices, w, y, active=(), center=640):
        gap = round(w * 0.065)
        for j, k in enumerate(indices):
            put(
                n,
                ".hand-cards .asset-card",
                center + round((j - (len(indices) - 1) / 2) * (w + gap)),
                y - (22 if k in active else 0),
                w,
                k,
                gold if k in active else None,
                round(w * 0.12),
            )

    if i in (0, 9) or (i in (1, 4) and step == 0):
        # Beginners need to see where each control lives, so show the whole table with
        # the spoken part ringed before moving in on it.
        n = {0: "start", 1: "start", 4: "pair", 9: "after"}[i]
        frame, boxes = shot(lang, n)
        mount(im, frame.resize((868, 488), Image.Resampling.LANCZOS), 640, 354, 868, 14, "#aa904b")
        if i == 0:
            rings = boxes[".market-target"] if step == 0 else boxes[".player-resource"][:1]
        elif i == 4:
            rings = boxes[".play-actions button"][3:4]
        else:
            rings = boxes[".hand-cards .asset-card"]
        k = 868 / 1152  # ends above the subtitle strip
        x0 = 206 + min(r[0] for r in rings) * k - 7
        y0 = 110 + min(r[1] for r in rings) * k - 7
        x1 = 206 + max(r[0] + r[2] for r in rings) * k + 7
        y1 = 110 + max(r[1] + r[3] for r in rings) * k + 7
        shade = Image.new("L", im.size, 0)
        ImageDraw.Draw(shade).rounded_rectangle((206, 110, 1073, 597), 14, 105)
        ImageDraw.Draw(shade).rounded_rectangle((x0, y0, x1, y1), 14, 0)
        im.paste(Image.new("RGB", im.size, "#02080b"), (0, 0), shade)
        ImageDraw.Draw(im).rounded_rectangle((x0, y0, x1, y1), 14, outline=gold, width=6)
        return np.array(im)
    if i == 1:
        hand("start", range(8), 135, 343)
        text(im, (640, 535), "1   –   5", 48, gold)
    elif i in [2, 3, 4]:
        n = ["start", "one", "pair"][step] if i == 2 else "pair"
        active = range(step) if i == 2 else range(2)
        hand(n, [0, 1], 235, 365, active, 410 if i == 4 else 640)
        if i == 4:
            put(n, ".play-actions button", 923, 344, 386, 3)
    elif i in [5, 8]:
        put(
            "score" if i == 5 else "flush",
            (300, 138, 624, 320),
            640,
            354,
            902,
            edge="#bd9b4f",
            r=32,
        )
    elif i == 6:
        hand("new", range(8), 134, 346)
    elif i == 7:
        hand("purple" + str(step + 2), range(2, 6), 222, 370, range(2, step + 3))
    elif i in [9, 10]:
        n = "after" if i == 9 else ["bad", "swap"][step]
        hand(n, range(8), 130, 290, [2, 5] if n == "bad" else [])
        put(n, ".play-actions button", 640, 500, 254, 2)
    elif i == 11:
        put("after", ".player-resource", 412, 336, 320, 1, r=76)
        draw.line((608, 336, 665, 336), gold, 5)
        draw.line([(646, 317), (665, 336), (646, 355)], gold, 5)
        put("swap", ".player-resource", 868, 336, 320, 1, gold, 76)
    elif i == 12:
        put("city", (0, 66, 876, 572), 640, 355, 736, edge="#aa904b")
    elif i == 13 and step:
        put("profit", (300, 138, 624, 320), 640, 354, 902, edge="#bd9b4f", r=32)
    elif i == 13:
        hand("purple5", range(2, 5), 167, 292)
        put("swap", ".district", 640, 509, 404, 2, gold)
    elif i == 14:
        put("won", (212, 14, 553, 60), 640, 241, 974)
        put("won", ".bank-early", 640, 428, 454)
    elif i == 15:
        put(
            "shop" if step == 0 else "hire",
            (15, 143, 370, 114),
            640,
            345,
            954,
            edge="#ab9258",
        )
    elif i == 16:
        put("hire", ".shop-footer .primary", 414, 345, 358)
        put("next", ".market-target", 864, 345, 402, edge=gold)
    elif i == 17:
        put("next", (4, 14, 199, 60), 640, 235, 530)
        hand("next", range(8), 134, 452)
    elif i == 18:
        hand("pair", [0, 1], 222, 354, [0, 1], 762)
        put("start", (50, 174, 128, 186), 378, 335, 280, r=45)
        text(
            im,
            (640, 567),
            tr("Cara main  •  Soloman", "How to play  •  Soloman"),
            32,
            gold,
        )
    return np.array(im)


def stage(i, f):
    thresholds = {
        0: [0.52],
        1: [0.45],
        2: [0.26, 0.7],
        4: [0.4],
        7: [0.25, 0.5, 0.75],
        10: [0.78],
        13: [1.03],
        15: [0.65],
    }
    return sum(f >= t for t in thresholds.get(i, []))


def ripples(im, i, f, duration):
    events = {
        2: [(0.26, 561, 318), (0.7, 812, 318)],
        4: [(0.63, 984, 346)],
        7: [(j * 0.25, 364 + j * 236, 331) for j in range(4)],
        10: [(0.58, 683, 497)],
        14: [(0.68, 748, 428)],
        15: [(0.65, 878, 411)],
        16: [(0.12, 462, 351)],
    }
    for t, x, y in events.get(i, []):
        s = (f - t) * duration
        if -0.13 < s < 0.34:
            p = (s + 0.13) / 0.47
            cv2.circle(
                im,
                (x, y),
                round(20 + 44 * p),
                (255, 218, 104),
                max(1, round(6 - 6 * p)),
                cv2.LINE_AA,
            )
            cv2.circle(
                im,
                (x, y),
                round(14 * math.sin(math.pi * p)),
                (255, 251, 223),
                -1,
                cv2.LINE_AA,
            )


def caption(line):
    im = Image.new("RGB", (1280, 120), "#030c10")
    lines = line.splitlines()
    for j, l in enumerate(lines):
        assert face(36).getlength(l) < 1220, l
        text(im, (640, 56 + 46 * (j - (len(lines) - 1) / 2)), l, 36)
    return np.asarray(im)


def preview(lang):
    sheet = Image.new("RGB", (4 * 380, 5 * 214))
    for i in range(19):
        im = Image.fromarray(board(lang, i, stage(i, 0.62)))
        sheet.paste(im.resize((380, 214)), (i % 4 * 380, i // 4 * 214))
        if i == 18:
            im.save(OUT / f"{lang}.webp", quality=87)
    sheet.save(T / f"{lang}-draft.png")


def render(lang, cues, frames):
    def encoder(path, crf):
        return sp.Popen(
            ff
            + [
                "-f",
                "rawvideo",
                "-pix_fmt",
                "rgb24",
                "-s",
                "1280x720",
                "-r",
                "30",
                "-i",
                "-",
                "-i",
                str(T / f"{lang}-mix.wav"),
                "-c:v",
                "libx264",
                "-threads",
                "3",
                "-preset",
                "veryfast",
                "-crf",
                str(crf),
                *(["-maxrate", "680k", "-bufsize", "1100k"] if crf > 20 else []),
                "-pix_fmt",
                "yuv420p",
                "-af",
                "volume=0.7dB" if lang == "en" else "volume=0.5dB",
                "-c:a",
                "aac",
                "-b:a",
                "112k",
                "-movflags",
                "+faststart",
                str(path),
            ],
            stdin=sp.PIPE,
        )

    clean = encoder(OUT / f"{lang}.mp4", 23)
    social = encoder(SOC / f"capitalist-{lang}.mp4", 17)
    last = None
    for frame in range(frames):
        time = frame / fps
        i = max([0] + [j for j, (a, b, c) in enumerate(cues) if a - 0.09 <= time])
        a, b, c = cues[i]
        f = (time - a) / (b - a)
        key = i, stage(i, f)
        if key != last:
            raw = board(lang, *key)
            sub = caption(c)
            last = key
        zoom = 1 + 0.022 * (0.5 - 0.5 * math.cos(math.pi * min(1, max(0, f))))
        transform = cv2.getRotationMatrix2D((640, 340), 0, zoom)
        im = cv2.warpAffine(raw, transform, (1280, 720))
        ripples(im, i, f, b - a)
        if i == 5:
            j = 0 if f < 0.35 else 1 if f < 0.59 else 2
            x0, x1 = [(327, 486), (524, 684), (724, 961)][j]
            cv2.rectangle(im, (x0, 391), (x1, 493), (255, 221, 136), 3, cv2.LINE_AA)
        cv2.line(im, (0, 716), (round(1280 * frame / frames), 716), (244, 195, 85), 5)
        if time > frames / fps - 0.35:
            im = cv2.convertScaleAbs(im, alpha=(frames / fps - time) / 0.35)
        clean.stdin.write(im)
        im[600:] = sub if a <= time < b else (3, 12, 16)
        social.stdin.write(im)
    for enc in [clean, social]:
        enc.stdin.close()
        assert enc.wait() == 0
    assert (OUT / f"{lang}.mp4").stat().st_size <= 6000000
    assert (OUT / f"{lang}.webp").stat().st_size <= 120000
    for path in [OUT / f"{lang}.mp4", SOC / f"capitalist-{lang}.mp4"]:
        sp.run(
            ff
            + [
                "-i",
                str(path),
                "-vf",
                "fps=1/2,scale=320:180,tile=5x6",
                "-frames:v",
                "1",
                str(T / (path.stem + "-contact.png")),
            ],
            check=True,
        )


if __name__ == "__main__":
    for lang in ["id", "en"]:
        if len(sys.argv) > 1 and lang not in sys.argv and "draft" not in sys.argv:
            continue
        preview(lang)
        if "draft" not in sys.argv:
            render(lang, *audio(lang, json.loads((T / "lines.json").read_text())[lang]))
