#!/usr/bin/env bash
# Launch test for the packaged desktop app: starts it twice, waits each time for the page
# to report that it rendered, and checks that on-device storage survived the restart.
#   scripts/smoke-test-desktop.sh [path/to/executable]
# Without an argument it uses the unpacked app left by `npm run build:desktop`.
set -uo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

if [ -n "${1:-}" ]; then
  APP="$1"
else
  case "$(uname -s)" in
    Darwin)
      if [ "$(uname -m)" = "arm64" ]; then DIR="dist/desktop/mac-arm64"; else DIR="dist/desktop/mac"; fi
      APP="$DIR/Arkham Library.app/Contents/MacOS/Arkham Library" ;;
    MINGW*|MSYS*|CYGWIN*)
      APP="dist/desktop/win-unpacked/Arkham Library.exe" ;;
    *)
      APP="dist/desktop/linux-unpacked/arkham-library" ;;
  esac
fi
[ -f "$APP" ] || { echo "ERROR: packaged app not found: $APP" >&2; exit 1; }

mkdir -p dist/smoke
export ARKHAM_SMOKE_TEST=1

# launch <label>: runs the app once; leaves its verdict line in dist/smoke/desktop-<label>.txt
launch() {
  local label="$1" log="dist/smoke/desktop-$1.log" result="dist/smoke/desktop-$1.txt" code
  rm -f "$result"
  export ARKHAM_SMOKE_RESULT="$ROOT_DIR/$result"
  export ARKHAM_SMOKE_SCREENSHOT="$ROOT_DIR/dist/smoke/desktop-$label.png"
  # No empty arrays here: macOS ships bash 3.2, where expanding one under `set -u` is an error.
  if [ "$(uname -s)" = "Linux" ]; then
    if [ -z "${DISPLAY:-}" ] && command -v xvfb-run >/dev/null 2>&1; then
      xvfb-run -a "$APP" --no-sandbox > "$log" 2>&1
    else
      "$APP" --no-sandbox > "$log" 2>&1
    fi
  else
    "$APP" > "$log" 2>&1
  fi
  code=$?
  [ -f "$result" ] && cat "$result"
  if [ "$code" -ne 0 ] || ! grep -qs "SMOKE_TEST_OK" "$result"; then
    tail -n 30 "$log"
    echo "FAIL ($label): desktop app launch test (exit $code)" >&2
    return 1
  fi
}

launches_in() { sed -n 's/.*launches=\([0-9]*\).*/\1/p' "$1" | tail -n 1; }

launch first || exit 1
launch second || exit 1
FIRST="$(launches_in dist/smoke/desktop-first.txt)"
SECOND="$(launches_in dist/smoke/desktop-second.txt)"
if [ -z "$FIRST" ] || [ -z "$SECOND" ] || [ "$SECOND" -le "$FIRST" ]; then
  echo "FAIL: storage did not survive a restart (launch counter ${FIRST:-?} then ${SECOND:-?})" >&2
  exit 1
fi
echo "PASS: desktop app launched, rendered, and kept its data across a restart ($FIRST then $SECOND)"
