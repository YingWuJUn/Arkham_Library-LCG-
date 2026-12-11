#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

# Usage: scripts/build-apk.sh           build and sign dist/arkham-library-v<version>.apk
#        scripts/build-apk.sh --check   only report which SDK tools would be used
CHECK_ONLY=0
if [ "${1:-}" = "--check" ]; then
  CHECK_ONLY=1
fi

# The version is written down in package.json only.
APP_VERSION="$(sed -n 's/^ *"version": *"\([^"]*\)".*/\1/p' package.json | head -n 1)"
[ -n "$APP_VERSION" ] || { echo "ERROR: could not read the version from package.json" >&2; exit 1; }
# Build number for the stores: 1.2.3 -> 10203.
VERSION_CODE="$(printf '%s' "$APP_VERSION" | awk -F. '{ printf "%d", $1 * 10000 + $2 * 100 + $3 }')"
OUT_APK="dist/arkham-library-v${APP_VERSION}.apk"

# --- Android SDK -------------------------------------------------------------
# SDK root: ANDROID_SDK_ROOT, then ANDROID_HOME, then /opt/android-sdk.
# build-tools / platform: 34 when installed, otherwise the newest installed one.
# Override with ANDROID_BUILD_TOOLS_VERSION / ANDROID_PLATFORM (e.g. 35.0.0 / android-35).
SDK_ROOT="${ANDROID_SDK_ROOT:-${ANDROID_HOME:-/opt/android-sdk}}"

newest_dir() {  # newest_dir <parent> <glob>: last entry in version order, empty if none
  local parent="$1" pattern="$2"
  [ -d "$parent" ] || return 0
  (cd "$parent" && ls -d $pattern 2>/dev/null | sort -V | tail -n 1) || true
}

BT_VERSION="${ANDROID_BUILD_TOOLS_VERSION:-}"
if [ -z "$BT_VERSION" ]; then
  if [ -d "$SDK_ROOT/build-tools/34.0.0" ]; then
    BT_VERSION="34.0.0"
  else
    BT_VERSION="$(newest_dir "$SDK_ROOT/build-tools" '[0-9]*')"
  fi
fi
PLATFORM="${ANDROID_PLATFORM:-}"
if [ -z "$PLATFORM" ]; then
  if [ -f "$SDK_ROOT/platforms/android-34/android.jar" ]; then
    PLATFORM="android-34"
  else
    PLATFORM="$(newest_dir "$SDK_ROOT/platforms" 'android-[0-9]*')"
  fi
fi
BUILD_TOOLS="$SDK_ROOT/build-tools/$BT_VERSION"
ANDROID_JAR="$SDK_ROOT/platforms/$PLATFORM/android.jar"

sdk_tool() {  # sdk_tool <name>: path of a build-tools program, allowing Windows .exe/.bat names
  local name="$1" ext
  for ext in "" ".exe" ".bat"; do
    if [ -f "$BUILD_TOOLS/$name$ext" ]; then
      printf '%s\n' "$BUILD_TOOLS/$name$ext"
      return 0
    fi
  done
  return 1
}

MISSING=0
AAPT2="$(sdk_tool aapt2)" || { echo "ERROR: Missing Android SDK tool: $BUILD_TOOLS/aapt2" >&2; MISSING=1; }
D8="$(sdk_tool d8)" || { echo "ERROR: Missing Android SDK tool: $BUILD_TOOLS/d8" >&2; MISSING=1; }
ZIPALIGN="$(sdk_tool zipalign)" || { echo "ERROR: Missing Android SDK tool: $BUILD_TOOLS/zipalign" >&2; MISSING=1; }
APKSIGNER="$(sdk_tool apksigner)" || { echo "ERROR: Missing Android SDK tool: $BUILD_TOOLS/apksigner" >&2; MISSING=1; }
if [ ! -f "$ANDROID_JAR" ]; then
  echo "ERROR: Missing Android platform jar: $ANDROID_JAR" >&2
  MISSING=1
fi
PYTHON=""
for cand in python3 python; do
  if command -v "$cand" >/dev/null 2>&1; then PYTHON="$cand"; break; fi
done
[ -n "$PYTHON" ] || { echo "ERROR: Python 3 not found on PATH" >&2; MISSING=1; }
for prog in javac keytool; do
  command -v "$prog" >/dev/null 2>&1 || { echo "ERROR: $prog not found on PATH (install a JDK 11+)" >&2; MISSING=1; }
done
if [ "$MISSING" -ne 0 ]; then
  echo "       SDK root tried: $SDK_ROOT (set ANDROID_SDK_ROOT or ANDROID_HOME)." >&2
  echo "       Needs build-tools and a platform, e.g. sdkmanager \"build-tools;34.0.0\" \"platforms;android-34\"." >&2
  exit 1
fi
echo "Android SDK: $SDK_ROOT (build-tools $BT_VERSION, $PLATFORM)"
if [ "$CHECK_ONLY" -eq 1 ]; then
  printf '  %s\n' "$AAPT2" "$D8" "$ZIPALIGN" "$APKSIGNER" "$ANDROID_JAR" "python: $PYTHON"
  exit 0
fi

# --- Signing key ---------------------------------------------------------------
# Never commit the keystore or its password (both are git-ignored).
#   ARKHAM_KEYSTORE       path to the PKCS12 keystore (default: android/arkham-release.keystore)
#   ARKHAM_KEYSTORE_PASS  its password (default: read from "<keystore>.pass")
# If neither a keystore nor a password exists, a new key with a random password is
# generated locally on first build. Back both files up: an APK signed with a different
# key cannot be installed over an existing install.
KEYSTORE="${ARKHAM_KEYSTORE:-android/arkham-release.keystore}"
KEY_ALIAS="${ARKHAM_KEY_ALIAS:-arkhamlibrary}"
KEY_PASS_FILE="${KEYSTORE}.pass"
KEY_PASS="${ARKHAM_KEYSTORE_PASS:-}"
if [ -z "$KEY_PASS" ] && [ -f "$KEY_PASS_FILE" ]; then
  KEY_PASS="$(tr -d '\r\n' < "$KEY_PASS_FILE")"
fi
if [ -z "$KEY_PASS" ]; then
  if [ -f "$KEYSTORE" ]; then
    echo "ERROR: $KEYSTORE exists but no password was given." >&2
    echo "       Set ARKHAM_KEYSTORE_PASS or put the password in $KEY_PASS_FILE" >&2
    exit 1
  fi
  KEY_PASS="$("$PYTHON" -c 'import secrets; print(secrets.token_urlsafe(24))')"
  mkdir -p "$(dirname "$KEY_PASS_FILE")"
  (umask 077 && printf '%s\n' "$KEY_PASS" > "$KEY_PASS_FILE")
  echo "NOTE: Generated a new signing password in $KEY_PASS_FILE (git-ignored). Keep a backup."
fi
# Passed to keytool/apksigner through the environment so it never shows up in process lists.
export ARKHAM_SIGNING_PASS="$KEY_PASS"

echo "[1/7] Generating launcher icons..."
"$PYTHON" scripts/generate-android-icons.py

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
"$AAPT2" compile --dir android/res -o "$BUILD_DIR/res.zip"
"$AAPT2" link \
  -o "$BUILD_DIR/unsigned.apk" \
  -I "$ANDROID_JAR" \
  --manifest android/AndroidManifest.xml \
  --version-name "$APP_VERSION" \
  --version-code "$VERSION_CODE" \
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

"$D8" \
  --lib "$ANDROID_JAR" \
  --min-api 24 \
  --output "$BUILD_DIR/dex" \
  "${CLASS_FILES[@]}"

echo "[6/7] Packing classes.dex, zipaligning, and signing APK..."
"$PYTHON" - "$BUILD_DIR/unsigned.apk" "$BUILD_DIR/dex/classes.dex" <<'PY'
import sys, zipfile
apk_path, dex_path = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(apk_path, "a", compression=zipfile.ZIP_DEFLATED) as zf:
    zf.write(dex_path, arcname="classes.dex")
PY

"$ZIPALIGN" -f -p 4 "$BUILD_DIR/unsigned.apk" "$BUILD_DIR/aligned.apk"

if [ ! -f "$KEYSTORE" ]; then
  echo "NOTE: Creating new signing keystore at $KEYSTORE (git-ignored). Keep a backup."
  keytool -genkeypair \
    -keystore "$KEYSTORE" \
    -storetype PKCS12 \
    -storepass:env ARKHAM_SIGNING_PASS \
    -keypass:env ARKHAM_SIGNING_PASS \
    -alias "$KEY_ALIAS" \
    -keyalg RSA \
    -keysize 2048 \
    -validity 10000 \
    -dname "CN=Arkham Library, OU=Mobile, O=ArkhamLibrary, L=Arkham, ST=MA, C=US" \
    >/dev/null 2>&1
fi

"$APKSIGNER" sign \
  --ks "$KEYSTORE" \
  --ks-key-alias "$KEY_ALIAS" \
  --ks-pass env:ARKHAM_SIGNING_PASS \
  --key-pass env:ARKHAM_SIGNING_PASS \
  --v1-signing-enabled true \
  --v2-signing-enabled true \
  --v4-signing-enabled false \
  --out "$OUT_APK" \
  "$BUILD_DIR/aligned.apk"

echo "[7/7] Verifying signed APK..."
"$APKSIGNER" verify --verbose "$OUT_APK"
BADGING="$("$AAPT2" dump badging "$OUT_APK")"
printf '%s\n' "$BADGING" | head -n 14
printf '%s\n' "$BADGING" | grep -q "versionCode='$VERSION_CODE' versionName='$APP_VERSION'" || {
  echo "ERROR: the APK does not carry version $APP_VERSION ($VERSION_CODE)" >&2
  exit 1
}

rm -rf "$BUILD_DIR"
ls -lh "$OUT_APK"
echo "SUCCESS: Built signed APK at $OUT_APK"
