"""Export one recorded challenge with the game's original mix, Python 3 + FFmpeg.

DECK_REEL=/tmp/deck npm run test:e2e -- --project=desktop reel.spec.ts
python3 scripts/export-reel.py /tmp/deck release/itch-2.1/duel.mp4

Chromium records the screen and master bus on different clocks. The test
exposes the audio time above the game. Convert to constant-rate video using
that clock, then crop off all the letterboxing, including the timecode.
"""
import json
import subprocess as sp
import sys
from pathlib import Path

source, target = sys.argv[1:]
info = json.loads(Path(source + '.json').read_text())
width, height, fps = 1280, 740, 25
size = width * height * 3 // 2
assert info['top'] >= 16 and info['height'] <= height - info['top']
ff = ['ffmpeg', '-hide_banner', '-loglevel', 'error']
video = sp.Popen(ff + [
    '-i', source + '.webm', '-f', 'rawvideo', '-pix_fmt', 'yuv420p', '-'
], stdout=sp.PIPE)
audio = source + '.audio.webm'
duration = float(sp.check_output(['ffprobe', '-v', 'error', '-show_entries', 'format=duration',
                                  '-of', 'csv=p=0', audio]))
Path(target).parent.mkdir(exist_ok=True, parents=True)
encode = sp.Popen(ff + [
    '-y', '-f', 'rawvideo', '-s', f'{width}x{height}', '-pix_fmt', 'yuv420p', '-framerate', str(fps),
    '-i', '-', '-i', audio, '-vf', f"crop={width}:{info['height']}:0:{info['top']}",
    '-af', f'afade=t=in:d=0.05,afade=t=out:st={max(0,duration-.45)}:d=0.43',
    '-c:v', 'libx264', '-preset', 'fast', '-crf', '17', '-c:a', 'aac', '-b:a', '192k',
    '-shortest', '-movflags', '+faststart', target
], stdin=sp.PIPE)
previous, prev_time, n = None, -1, 0
errors = []
while frame := video.stdout.read(size):
    assert len(frame) == size
    mark = sum(1 << i for i in range(16) if frame[8*width+i*16+8] > 128)
    if mark & 0x8001 != 0x8001:
        continue
    now = (mark & 0x7ffe) * .01
    if now <= prev_time or now > duration + .5:
        continue
    if previous:
        while n/fps < (now+prev_time)*.5:
            encode.stdin.write(previous)
            errors.append(abs(n/fps-prev_time))
            n += 1
    previous, prev_time = frame, now
assert video.wait() == 0 and previous and n > fps*10, 'Missing test timecode'
while n/fps < duration:
    encode.stdin.write(previous)
    n += 1
encode.stdin.close()
assert encode.wait() == 0
print(f'{target} | {n} frames | {duration:.2f} s | timecode last frame {prev_time:.2f} s')
print('Frame sampling error, 95th percentile', round(sorted(errors)[int(.95*len(errors))]*1000), 'ms')
