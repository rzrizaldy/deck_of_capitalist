#!/usr/bin/env bash
# From this repo: bash scripts/make-tutorial.sh
# Requires npm ci + local Playwright Chromium, ffmpeg/ffprobe, Python with Pillow,
# numpy, scipy, OpenCV, fontTools + brotli, and the twin's local MLX/faster-whisper
# environment, cached models and synthetic Soloman anchors. No network inference.
# Reuses takes in tmp/tutorial. Set FRESH_TAKES=1 to regenerate every sentence.
# LANG_ONLY=id bash scripts/make-tutorial.sh rebuilds just the Indonesian edit.
set -euo pipefail
case "${LANG_ONLY:-}" in
  id|en|"") ;;
  *) echo "Use LANG_ONLY=id or LANG_ONLY=en" >&2; exit 2 ;;
esac
cd "$(dirname "$0")/.."
work=tmp/tutorial
mkdir -p "$work"
voice=../deck_of_prosperity/tmp/voice-venv/bin/python
export HF_HUB_OFFLINE=1
export GAME_TEST_URL=http://localhost:5312
npx vite build --outDir "$work/dist"
node node_modules/vite/bin/vite.js preview --outDir "$work/dist" --port 5312 --strictPort >"$work/server.log" 2>&1 &
server=$!
stop_preview() { kill "$server" 2>/dev/null || true; wait "$server" || true; }
trap stop_preview EXIT
for i in {1..60}; do
  kill -0 "$server"
  grep -q 5312 "$work/server.log" && break
  sleep .25
done
kill -0 "$server"
DECK_TUTORIAL=1 npx playwright test tutorial-capture.spec.ts --project=desktop --grep "Soloman tutorial ${LANG_ONLY:-}" --workers=1 --trace=off --output="$work/results"
stop_preview
trap - EXIT
"$voice" scripts/tutorial-voice.py
python3 scripts/tutorial-edit.py ${LANG_ONLY:+"$LANG_ONLY"}
"$voice" scripts/tutorial-voice.py final
python3 scripts/tutorial-check.py ${LANG_ONLY:+"$LANG_ONLY"}
