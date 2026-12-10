#!/usr/bin/env bash
# Launch test for the packaged desktop app: starts it, waits for the page to report that
# it rendered, and fails otherwise. Run after `npm run build:desktop`.
set -uo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

case "$(uname -s)" in
  Darwin)
    if [ "$(uname -m)" = "arm64" ]; then DIR="dist/desktop/mac-arm64"; else DIR="dist/desktop/mac"; fi
    APP="$DIR/Arkham Library.app/Contents/MacOS/Arkham Library" ;;
  MINGW*|MSYS*|CYGWIN*)
    APP="dist/desktop/win-unpacked/Arkham Library.exe" ;;
  *)
    APP="dist/desktop/linux-unpacked/arkham-library" ;;
esac
[ -f "$APP" ] || { echo "ERROR: packaged app not found: $APP" >&2; exit 1; }

mkdir -p dist/smoke
LOG="dist/smoke/desktop.log"
RESULT="dist/smoke/desktop-result.txt"
rm -f "$RESULT"
export ARKHAM_SMOKE_RESULT="$ROOT_DIR/$RESULT"
export ARKHAM_SMOKE_TEST=1
export ARKHAM_SMOKE_SCREENSHOT="$ROOT_DIR/dist/smoke/desktop.png"

# No empty arrays here: macOS ships bash 3.2, where expanding one under `set -u` is an error.
if [ "$(uname -s)" = "Linux" ]; then
  if [ -z "${DISPLAY:-}" ] && command -v xvfb-run >/dev/null 2>&1; then
    xvfb-run -a "$APP" --no-sandbox > "$LOG" 2>&1
  else
    "$APP" --no-sandbox > "$LOG" 2>&1
  fi
else
  "$APP" > "$LOG" 2>&1
fi
CODE=$?
tail -n 30 "$LOG"
[ -f "$RESULT" ] && cat "$RESULT"
if [ "$CODE" -ne 0 ] || ! grep -qs "SMOKE_TEST_OK" "$RESULT"; then
  echo "FAIL: desktop app launch test (exit $CODE)" >&2
  exit 1
fi
echo "PASS: desktop app launched and rendered"
