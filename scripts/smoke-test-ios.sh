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

READY='\[ArkhamLibrary\] ready'
log_path() {  # the app's own launch log inside its sandbox (empty until the app has run)
  local data
  data="$(xcrun simctl get_app_container "$UDID" "$BUNDLE_ID" data 2>/dev/null || true)"
  [ -n "$data" ] && printf '%s' "$data/Library/Caches/arkham-launch.log"
}
ready_count() {  # how many ready lines the app has logged so far
  local log
  log="$(log_path)"
  if [ -n "$log" ] && [ -f "$log" ]; then grep -c "$READY" "$log" || true; else echo 0; fi
}

# launch_and_wait <label>: starts the app, waits for a new ready line, checks it, and
# leaves the page's launch counter in LAUNCHES.
LAUNCHES=0
launch_and_wait() {
  local label="$1" before line="" cards tiles log
  before="$(ready_count)"
  xcrun simctl launch "$UDID" "$BUNDLE_ID" || { echo "FAIL ($label): simctl launch" >&2; return 1; }
  for _ in $(seq 1 40); do
    if [ "$(ready_count)" -gt "$before" ]; then
      line="$(grep "$READY" "$(log_path)" | tail -n 1)"
      break
    fi
    sleep 3
  done
  xcrun simctl io "$UDID" screenshot "dist/smoke/ios-$label.png" >/dev/null 2>&1 || true
  if [ -z "$line" ]; then
    echo "FAIL ($label): the app never reported that it rendered" >&2
    log="$(log_path)"
    if [ -n "$log" ] && [ -f "$log" ]; then cat "$log" >&2; fi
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

launch_and_wait launch || exit 1
FIRST="${LAUNCHES:-0}"

# Quit and start again: what the page stored (decks, settings) has to still be there.
xcrun simctl terminate "$UDID" "$BUNDLE_ID" >/dev/null 2>&1 || true
sleep 2
launch_and_wait restart
RESULT=$?
xcrun simctl terminate "$UDID" "$BUNDLE_ID" >/dev/null 2>&1 || true
[ "$RESULT" -eq 0 ] || exit 1
if [ "${LAUNCHES:-0}" -le "$FIRST" ]; then
  echo "FAIL: storage did not survive a restart (launch counter $FIRST then ${LAUNCHES:-?})" >&2
  exit 1
fi
echo "PASS: iOS app launched, rendered, and kept its data across a restart"
