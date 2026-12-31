#!/usr/bin/env bash
# Builds the x86_64 release APK, then checks that its SQLite library really is SQLCipher.
set -euo pipefail

# Shows the end of a log as an annotation on the workflow run.
report() {
  echo "::error title=$1::$(tail -c 3500 "$2" | sed 's/%/%25/g' | awk '{printf "%s%%0A", $0}')"
}

mkdir -p smoke
if ! (cd android && ./gradlew assembleRelease -PreactNativeArchitectures=x86_64 --console=plain) \
  > smoke/gradle.log 2>&1; then
  grep -E '^e: |error:|FAILURE|What went wrong' -A4 smoke/gradle.log > smoke/errors.log || true
  report 'Android build failed' smoke/errors.log
  tail -n 200 smoke/gradle.log
  exit 1
fi

apk=android/app/build/outputs/apk/release/app-release.apk
unzip -p "$apk" 'lib/x86_64/libexpo-sqlite.so' > smoke/libexpo-sqlite.so
if ! grep -q 'cipher_version' smoke/libexpo-sqlite.so; then
  echo '::error::The SQLite library was built without SQLCipher'
  exit 1
fi
rm smoke/libexpo-sqlite.so
