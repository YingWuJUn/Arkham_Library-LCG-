#!/usr/bin/env bash
# Launch test for the iOS app in the Simulator (macOS with Xcode).
#   scripts/smoke-test-ios.sh [path/to/ArkhamLibrary.app]
# Without an argument it uses the simulator build left by scripts/build-ios.sh.
set -uo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"
APP="${1:-ios/build/derived/Build/Products/Release-iphonesimulator/ArkhamLibrary.app}"
BUNDLE_ID="com.arkhamlibrary.app"
[ -d "$APP" ] || { echo "ERROR: simulator app not found: $APP" >&2; exit 1; }
mkdir -p dist/smoke

# Newest available iPhone simulator.
UDID="$(xcrun simctl list devices available -j | python3 -c '
import json, re, sys
data = json.load(sys.stdin)["devices"]
best = None
for runtime, devices in data.items():
    m = re.search(r"iOS-(\d+)-(\d+)", runtime)
    if not m:
        continue
    version = (int(m.group(1)), int(m.group(2)))
    for dev in devices:
        if dev.get("isAvailable") and dev["name"].startswith("iPhone"):
            if best is None or version > best[0]:
                best = (version, dev["udid"], dev["name"])
if best:
    sys.stderr.write("Using %s (iOS %d.%d)\n" % (best[2], best[0][0], best[0][1]))
    print(best[1])
')"
[ -n "$UDID" ] || { echo "ERROR: no available iPhone simulator" >&2; exit 1; }

xcrun simctl boot "$UDID" 2>/dev/null || true
xcrun simctl bootstatus "$UDID" -b >/dev/null
xcrun simctl install "$UDID" "$APP" || { echo "FAIL: simctl install" >&2; exit 1; }
xcrun simctl launch "$UDID" "$BUNDLE_ID" || { echo "FAIL: simctl launch" >&2; exit 1; }

LINE=""
for _ in $(seq 1 40); do
  DATA="$(xcrun simctl get_app_container "$UDID" "$BUNDLE_ID" data 2>/dev/null || true)"
  LOG="$DATA/Library/Caches/arkham-launch.log"
  if [ -n "$DATA" ] && [ -f "$LOG" ]; then
    LINE="$(grep -m1 '\[ArkhamLibrary\] ready' "$LOG" || true)"
    [ -n "$LINE" ] && break
  fi
  sleep 3
done
xcrun simctl io "$UDID" screenshot dist/smoke/ios.png >/dev/null 2>&1 || true
[ -f "${LOG:-/nonexistent}" ] && cat "$LOG"
xcrun simctl terminate "$UDID" "$BUNDLE_ID" >/dev/null 2>&1 || true

if [ -z "$LINE" ]; then
  echo "FAIL: the app never reported that it rendered" >&2
  exit 1
fi
CARDS="$(printf '%s' "$LINE" | sed -n 's/.*cards=\([0-9]*\).*/\1/p')"
TILES="$(printf '%s' "$LINE" | sed -n 's/.*tiles=\([0-9]*\).*/\1/p')"
if [ "${CARDS:-0}" -gt 1000 ] && [ "${TILES:-0}" -gt 0 ]; then
  echo "PASS: iOS app launched and rendered ($CARDS cards, $TILES tiles on screen)"
else
  echo "FAIL: unexpected render report (cards=${CARDS:-?} tiles=${TILES:-?})" >&2
  exit 1
fi
