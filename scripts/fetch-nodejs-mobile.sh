#!/usr/bin/env bash
# Downloads the Node.js runtime used by the standalone Android engine.
# The resulting binaries are large and intentionally not committed to git.
set -euo pipefail

VERSION="${NODEJS_MOBILE_VERSION:-18.20.4}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WORK="$ROOT/.cache/nodejs-mobile"
ZIP="$WORK/nodejs-mobile-v$VERSION-android.zip"
OUT_LIBS="$ROOT/android/app/src/main/jniLibs"
OUT_INCLUDE="$ROOT/android/app/src/main/cpp/include"

mkdir -p "$WORK" "$OUT_LIBS/arm64-v8a" "$OUT_LIBS/armeabi-v7a" "$OUT_INCLUDE"
if [ ! -f "$ZIP" ]; then
  echo "→ downloading nodejs-mobile v$VERSION"
  curl -fL --retry 3 -o "$ZIP" \
    "https://github.com/nodejs-mobile/nodejs-mobile/releases/download/v$VERSION/nodejs-mobile-v$VERSION-android.zip"
fi

TMP="$WORK/extract"
rm -rf "$TMP"
unzip -q "$ZIP" 'bin/*/libnode.so' 'include/*' -d "$TMP"
cp "$TMP/bin/arm64-v8a/libnode.so" "$OUT_LIBS/arm64-v8a/"
cp "$TMP/bin/armeabi-v7a/libnode.so" "$OUT_LIBS/armeabi-v7a/"
rm -rf "$OUT_INCLUDE/node"
cp -R "$TMP/include/node" "$OUT_INCLUDE/"
echo "✓ nodejs-mobile ready"
