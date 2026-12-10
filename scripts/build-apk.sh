#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

ANDROID_SDK_ROOT="${ANDROID_SDK_ROOT:-/opt/android-sdk}"
BUILD_TOOLS="${ANDROID_SDK_ROOT}/build-tools/34.0.0"
ANDROID_JAR="${ANDROID_SDK_ROOT}/platforms/android-34/android.jar"

APP_VERSION="1.0.0"
OUT_APK="dist/arkham-library-v${APP_VERSION}.apk"
KEYSTORE="android/arkham-release.keystore"
KEY_ALIAS="arkhamlibrary"
KEY_PASS="arkhamlib"

for tool in "$BUILD_TOOLS/aapt2" "$BUILD_TOOLS/d8" "$BUILD_TOOLS/zipalign" "$BUILD_TOOLS/apksigner"; do
  if [ ! -x "$tool" ]; then
    echo "ERROR: Missing Android SDK tool: $tool" >&2
    exit 1
  fi
done
if [ ! -f "$ANDROID_JAR" ]; then
  echo "ERROR: Missing Android platform jar: $ANDROID_JAR" >&2
  exit 1
fi

echo "[1/7] Generating launcher icons..."
python3 scripts/generate-android-icons.py

echo "[2/7] Staging web bundle & icon assets..."
BUILD_DIR="android/build"
rm -rf "$BUILD_DIR"
mkdir -p \
  "$BUILD_DIR/gen" \
  "$BUILD_DIR/classes" \
  "$BUILD_DIR/dex" \
  "$BUILD_DIR/assets_stage/web" \
  "$BUILD_DIR/assets_stage/assets/icons" \
  dist

for f in \
  web/index.html \
  web/styles.css \
  web/data-bundle.js \
  web/art_config.js \
  web/filters.js \
  web/deck_rules.js \
  web/deck_store.js \
  web/deck_builder.js \
  web/app.js
do
  cp "$f" "$BUILD_DIR/assets_stage/$f"
done
cp assets/icons/*.svg "$BUILD_DIR/assets_stage/assets/icons/"

echo "[3/7] Compiling Android resources with aapt2..."
"$BUILD_TOOLS/aapt2" compile --dir android/res -o "$BUILD_DIR/res.zip"
"$BUILD_TOOLS/aapt2" link \
  -o "$BUILD_DIR/unsigned.apk" \
  -I "$ANDROID_JAR" \
  --manifest android/AndroidManifest.xml \
  --java "$BUILD_DIR/gen" \
  -A "$BUILD_DIR/assets_stage" \
  "$BUILD_DIR/res.zip" \
  --auto-add-overlay

echo "[4/7] Compiling Java sources..."
javac \
  -encoding UTF-8 \
  -source 11 \
  -target 11 \
  -classpath "$ANDROID_JAR" \
  -d "$BUILD_DIR/classes" \
  android/src/com/arkhamlibrary/app/MainActivity.java \
  "$BUILD_DIR/gen/com/arkhamlibrary/app/R.java"

echo "[5/7] Converting bytecode to classes.dex with d8..."
CLASS_FILES=()
while IFS= read -r -d '' file; do
  CLASS_FILES+=("$file")
done < <(find "$BUILD_DIR/classes" -name '*.class' -print0)

"$BUILD_TOOLS/d8" \
  --lib "$ANDROID_JAR" \
  --min-api 24 \
  --output "$BUILD_DIR/dex" \
  "${CLASS_FILES[@]}"

echo "[6/7] Packing classes.dex, zipaligning, and signing APK..."
python3 - "$BUILD_DIR/unsigned.apk" "$BUILD_DIR/dex/classes.dex" <<'PY'
import sys, zipfile
apk_path, dex_path = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(apk_path, "a", compression=zipfile.ZIP_DEFLATED) as zf:
    zf.write(dex_path, arcname="classes.dex")
PY

"$BUILD_TOOLS/zipalign" -f -p 4 "$BUILD_DIR/unsigned.apk" "$BUILD_DIR/aligned.apk"

if [ ! -f "$KEYSTORE" ]; then
  keytool -genkeypair \
    -keystore "$KEYSTORE" \
    -storetype PKCS12 \
    -storepass "$KEY_PASS" \
    -keypass "$KEY_PASS" \
    -alias "$KEY_ALIAS" \
    -keyalg RSA \
    -keysize 2048 \
    -validity 10000 \
    -dname "CN=Arkham Library, OU=Mobile, O=ArkhamLibrary, L=Arkham, ST=MA, C=US" \
    >/dev/null 2>&1
fi

"$BUILD_TOOLS/apksigner" sign \
  --ks "$KEYSTORE" \
  --ks-key-alias "$KEY_ALIAS" \
  --ks-pass "pass:${KEY_PASS}" \
  --key-pass "pass:${KEY_PASS}" \
  --v1-signing-enabled true \
  --v2-signing-enabled true \
  --v4-signing-enabled false \
  --out "$OUT_APK" \
  "$BUILD_DIR/aligned.apk"

echo "[7/7] Verifying signed APK..."
"$BUILD_TOOLS/apksigner" verify --verbose "$OUT_APK"
BADGING="$("$BUILD_TOOLS/aapt2" dump badging "$OUT_APK")"
printf '%s\n' "$BADGING" | head -n 14

rm -rf "$BUILD_DIR"
ls -lh "$OUT_APK"
echo "SUCCESS: Built signed APK at $OUT_APK"
