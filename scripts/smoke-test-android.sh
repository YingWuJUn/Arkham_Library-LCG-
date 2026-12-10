#!/usr/bin/env bash
# Launch test for the Android APK on a running emulator or connected device (needs adb).
#   scripts/smoke-test-android.sh [path/to/app.apk]
set -uo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"
APK="${1:-dist/arkham-library-v1.0.0.apk}"
PKG="com.arkhamlibrary.app"
MARKER='\[ArkhamLibrary\] ready'
[ -f "$APK" ] || { echo "ERROR: APK not found: $APK" >&2; exit 1; }
mkdir -p dist/smoke

adb install -r "$APK" || { echo "FAIL: adb install" >&2; exit 1; }
adb logcat -c
adb shell am start -W -n "$PKG/.MainActivity" || { echo "FAIL: could not start the activity" >&2; exit 1; }

LINE=""
for _ in $(seq 1 40); do
  LINE="$(adb logcat -d -s ArkhamLibrary:I | grep -m1 "$MARKER" || true)"
  [ -n "$LINE" ] && break
  sleep 3
done
adb exec-out screencap -p > dist/smoke/android.png 2>/dev/null || true

if [ -z "$LINE" ]; then
  echo "FAIL: the app never reported that it rendered. Recent WebView/app log:" >&2
  adb logcat -d | grep -iE "chromium|arkham|AndroidRuntime" | tail -n 40 >&2
  exit 1
fi
echo "$LINE"
CARDS="$(printf '%s' "$LINE" | sed -n 's/.*cards=\([0-9]*\).*/\1/p')"
TILES="$(printf '%s' "$LINE" | sed -n 's/.*tiles=\([0-9]*\).*/\1/p')"
if [ "${CARDS:-0}" -gt 1000 ] && [ "${TILES:-0}" -gt 0 ]; then
  echo "PASS: Android app launched and rendered ($CARDS cards, $TILES tiles on screen)"
else
  echo "FAIL: unexpected render report (cards=${CARDS:-?} tiles=${TILES:-?})" >&2
  exit 1
fi
