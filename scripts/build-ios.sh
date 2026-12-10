#!/usr/bin/env bash
# Builds the iOS app on macOS with Xcode. Needs XcodeGen (brew install xcodegen).
#
#   scripts/build-ios.sh            both outputs below
#   scripts/build-ios.sh simulator  dist/arkham-library-v<version>-ios-simulator.zip (.app for the Simulator)
#   scripts/build-ios.sh device     dist/arkham-library-v<version>-ios-unsigned.ipa
#
# The .ipa is NOT signed. Installing it on a device needs a tool that re-signs it with your
# own Apple ID (AltStore, Sideloadly, ...) or an Apple Developer account; see README.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

APP_VERSION="1.0.0"
WHAT="${1:-all}"
IOS_DIR="ios"
STAGE="$IOS_DIR/build/www"
DERIVED="$IOS_DIR/build/derived"

for prog in xcodegen xcodebuild; do
  command -v "$prog" >/dev/null 2>&1 || { echo "ERROR: $prog not found (macOS with Xcode and XcodeGen required)" >&2; exit 1; }
done

echo "[1/4] Staging web bundle..."
rm -rf "$STAGE"
mkdir -p "$STAGE/web" "$STAGE/assets/icons" dist
for f in index.html styles.css data-bundle.js art_config.js filters.js deck_rules.js deck_store.js deck_builder.js app.js; do
  cp "web/$f" "$STAGE/web/$f"
done
cp assets/icons/*.svg "$STAGE/assets/icons/"

echo "[2/4] Generating Xcode project..."
(cd "$IOS_DIR" && xcodegen generate --quiet)

build() {  # build <sdk> : prints nothing, leaves the .app under $DERIVED
  xcodebuild \
    -project "$IOS_DIR/ArkhamLibrary.xcodeproj" \
    -scheme ArkhamLibrary \
    -configuration Release \
    -sdk "$1" \
    -derivedDataPath "$DERIVED" \
    CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY="" \
    build | tail -n 25
}

if [ "$WHAT" = "all" ] || [ "$WHAT" = "simulator" ]; then
  echo "[3/4] Building for the iOS Simulator..."
  build iphonesimulator
  SIM_APP="$DERIVED/Build/Products/Release-iphonesimulator/ArkhamLibrary.app"
  [ -d "$SIM_APP" ] || { echo "ERROR: simulator build did not produce $SIM_APP" >&2; exit 1; }
  OUT="dist/arkham-library-v${APP_VERSION}-ios-simulator.zip"
  rm -f "$OUT"
  (cd "$(dirname "$SIM_APP")" && zip -qry "$ROOT_DIR/$OUT" ArkhamLibrary.app)
  ls -lh "$OUT"
fi

if [ "$WHAT" = "all" ] || [ "$WHAT" = "device" ]; then
  echo "[4/4] Building the unsigned device .ipa..."
  build iphoneos
  DEV_APP="$DERIVED/Build/Products/Release-iphoneos/ArkhamLibrary.app"
  [ -d "$DEV_APP" ] || { echo "ERROR: device build did not produce $DEV_APP" >&2; exit 1; }
  PAYLOAD="$IOS_DIR/build/ipa/Payload"
  rm -rf "$IOS_DIR/build/ipa"
  mkdir -p "$PAYLOAD"
  cp -R "$DEV_APP" "$PAYLOAD/"
  OUT="dist/arkham-library-v${APP_VERSION}-ios-unsigned.ipa"
  rm -f "$OUT"
  (cd "$IOS_DIR/build/ipa" && zip -qry "$ROOT_DIR/$OUT" Payload)
  ls -lh "$OUT"
fi

echo "SUCCESS: iOS build finished"
