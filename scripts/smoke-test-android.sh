#!/usr/bin/env bash
# Launch test for the Android APK on a running emulator or connected device (needs adb).
#   scripts/smoke-test-android.sh [path/to/app.apk]
set -uo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"
APP_VERSION="$(sed -n 's/^ *"version": *"\([^"]*\)".*/\1/p' package.json | head -n 1)"
APK="${1:-dist/arkham-library-v${APP_VERSION}.apk}"
PKG="com.arkhamlibrary.app"
MARKER='\[ArkhamLibrary\] ready'
[ -f "$APK" ] || { echo "ERROR: APK not found: $APK" >&2; exit 1; }
mkdir -p dist/smoke

adb install -r "$APK" || { echo "FAIL: adb install" >&2; exit 1; }

# wait_ready <label>: waits for the page's ready line in logcat, checks it, and leaves the
# page's launch counter in LAUNCHES.
LAUNCHES=0
wait_ready() {
  local label="$1" line="" cards tiles
  for _ in $(seq 1 40); do
    line="$(adb logcat -d -s ArkhamLibrary:I | grep "$MARKER" | tail -n 1 || true)"
    [ -n "$line" ] && break
    sleep 3
  done
  adb exec-out screencap -p > "dist/smoke/android-$label.png" 2>/dev/null || true
  if [ -z "$line" ]; then
    echo "FAIL ($label): the app never reported that it rendered. App and WebView log:" >&2
    local pid
    pid="$(adb shell pidof "$PKG" | tr -d '\r')"
    if [ -n "$pid" ]; then adb logcat -d --pid="$pid" | tail -n 60 >&2; fi
    adb logcat -d | grep -E "chromium|AndroidRuntime|ActivityTaskManager.*$PKG|relaunch" | tail -n 40 >&2
    return 1
  fi
  echo "$line"
  cards="$(printf '%s' "$line" | sed -n 's/.*cards=\([0-9]*\).*/\1/p')"
  tiles="$(printf '%s' "$line" | sed -n 's/.*tiles=\([0-9]*\).*/\1/p')"
  LAUNCHES="$(printf '%s' "$line" | sed -n 's/.*launches=\([0-9]*\).*/\1/p')"
  if [ "${cards:-0}" -gt 1000 ] && [ "${tiles:-0}" -gt 0 ] && printf '%s' "$line" | grep -q "storage=ok"; then
    echo "PASS ($label): rendered $cards cards, $tiles tiles on screen, storage ok"
  else
    echo "FAIL ($label): unexpected render report (cards=${cards:-?} tiles=${tiles:-?}, storage must be ok)" >&2
    return 1
  fi
}

# 1. Cold start.
adb logcat -c
adb shell am start -W -n "$PKG/.MainActivity" || { echo "FAIL: could not start the activity" >&2; exit 1; }
wait_ready launch || exit 1
FIRST="${LAUNCHES:-0}"

# 2. Android recreates the activity on a font-size change; the page has to come back
#    rather than leave a blank screen.
adb logcat -c
adb shell settings put system font_scale 1.15
wait_ready recreate
RESULT=$?
adb shell settings put system font_scale 1.0
[ "$RESULT" -eq 0 ] || exit 1

# 3. Quit and start again: what the page stored (decks, settings) has to still be there.
adb shell am force-stop "$PKG"
adb logcat -c
adb shell am start -W -n "$PKG/.MainActivity" || { echo "FAIL: could not restart the activity" >&2; exit 1; }
wait_ready restart || exit 1
if [ "${LAUNCHES:-0}" -le "$FIRST" ]; then
  echo "FAIL: storage did not survive a restart (launch counter $FIRST then ${LAUNCHES:-?})" >&2
  exit 1
fi
echo "PASS: Android app launched, rendered, survived being recreated, and kept its data across a restart"
