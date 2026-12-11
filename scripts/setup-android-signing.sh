#!/usr/bin/env bash
# One-time setup of a permanent Android signing key.
#
# Without it, CI signs every APK with a throwaway key, and Android refuses to install a
# new version over one signed with a different key. This script:
#   1. creates a keystore and a random password on THIS machine, outside the repo
#      (default: ~/arkham-library-signing/), unless they already exist;
#   2. stores both as GitHub Actions secrets of the repository (needs the gh CLI, logged in),
#      so CI signs every release with the same key.
#
#   scripts/setup-android-signing.sh [--dir <folder>] [--repo <owner/name>] [--no-upload]
#
# Keep a backup of the folder. If the key is lost, later versions can no longer update
# installed copies. The password is never printed.
set -euo pipefail

DIR="$HOME/arkham-library-signing"
REPO=""
UPLOAD=1
while [ $# -gt 0 ]; do
  case "$1" in
    --dir) DIR="$2"; shift 2 ;;
    --repo) REPO="$2"; shift 2 ;;
    --no-upload) UPLOAD=0; shift ;;
    *) echo "Unknown option: $1" >&2; exit 2 ;;
  esac
done

KEYSTORE="$DIR/arkham-release.keystore"
PASS_FILE="$KEYSTORE.pass"
ALIAS="arkhamlibrary"
DNAME_CN="Arkham Library"

mkdir -p "$DIR"
chmod 700 "$DIR"

if [ -f "$KEYSTORE" ] && [ -f "$PASS_FILE" ]; then
  echo "Using the existing key in $DIR"
elif [ -f "$KEYSTORE" ] || [ -f "$PASS_FILE" ]; then
  echo "ERROR: $DIR holds only one of the keystore and its password file; not touching it." >&2
  exit 1
else
  command -v openssl >/dev/null 2>&1 || { echo "ERROR: openssl is required" >&2; exit 1; }
  ( umask 077; openssl rand -hex 24 > "$PASS_FILE" )
  ARKHAM_SIGNING_PASS="$(cat "$PASS_FILE")"
  export ARKHAM_SIGNING_PASS
  # A real JDK's keytool when there is one (macOS ships a stub that only prints an error),
  # otherwise openssl: both produce a PKCS12 keystore that apksigner reads.
  if keytool -help >/dev/null 2>&1; then
    keytool -genkeypair \
      -keystore "$KEYSTORE" -storetype PKCS12 \
      -storepass:env ARKHAM_SIGNING_PASS -keypass:env ARKHAM_SIGNING_PASS \
      -alias "$ALIAS" -keyalg RSA -keysize 2048 -validity 10000 \
      -dname "CN=$DNAME_CN" >/dev/null
  else
    TMP="$(mktemp -d)"
    trap 'rm -rf "$TMP"' EXIT
    openssl req -x509 -newkey rsa:2048 -nodes -days 10000 \
      -subj "/CN=$DNAME_CN" -keyout "$TMP/key.pem" -out "$TMP/cert.pem" >/dev/null 2>&1
    openssl pkcs12 -export -name "$ALIAS" \
      -inkey "$TMP/key.pem" -in "$TMP/cert.pem" \
      -out "$KEYSTORE" -passout env:ARKHAM_SIGNING_PASS
    rm -rf "$TMP"
    trap - EXIT
  fi
  chmod 600 "$KEYSTORE" "$PASS_FILE"
  echo "Created a new signing key in $DIR"
fi

if [ "$UPLOAD" -eq 0 ]; then
  echo "Skipped the upload (--no-upload). To use this key locally:"
  echo "  ARKHAM_KEYSTORE=\"$KEYSTORE\" npm run build:apk"
  exit 0
fi

command -v gh >/dev/null 2>&1 || { echo "ERROR: the gh CLI is needed to store the secrets (or rerun with --no-upload)" >&2; exit 1; }
REPO_ARGS=()
if [ -n "$REPO" ]; then REPO_ARGS=(--repo "$REPO"); fi

# base64 without line breaks, the same on macOS and Linux
base64 < "$KEYSTORE" | tr -d '\n' | gh secret set ARKHAM_KEYSTORE_B64 ${REPO_ARGS[@]+"${REPO_ARGS[@]}"}
tr -d '\n' < "$PASS_FILE" | gh secret set ARKHAM_KEYSTORE_PASS ${REPO_ARGS[@]+"${REPO_ARGS[@]}"}

echo "Stored ARKHAM_KEYSTORE_B64 and ARKHAM_KEYSTORE_PASS as repository secrets."
echo "Back up this folder somewhere safe: $DIR"
