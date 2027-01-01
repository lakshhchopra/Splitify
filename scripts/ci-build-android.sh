#!/usr/bin/env bash
# Usage: ci-build-android.sh <architecture>[,<architecture>...]
# Builds the release APK, then checks that every SQLite library in it really is SQLCipher.
set -euo pipefail
architectures=$1

# Shows the end of a log as an annotation on the workflow run.
report() {
  echo "::error title=$1::$(tail -c 3500 "$2" | sed 's/%/%25/g' | awk '{printf "%s%%0A", $0}')"
}

mkdir -p smoke
if ! (cd android && ./gradlew assembleRelease -PreactNativeArchitectures="$architectures" --console=plain) \
  > smoke/gradle.log 2>&1; then
  grep -E '^e: |error:|FAILURE|What went wrong' -A4 smoke/gradle.log > smoke/errors.log || true
  report 'Android build failed' smoke/errors.log
  tail -n 200 smoke/gradle.log
  exit 1
fi

apk=android/app/build/outputs/apk/release/app-release.apk
for architecture in ${architectures//,/ }; do
  unzip -p "$apk" "lib/$architecture/libexpo-sqlite.so" > smoke/libexpo-sqlite.so
  if ! grep -q 'cipher_version' smoke/libexpo-sqlite.so; then
    echo "::error::The $architecture SQLite library was built without SQLCipher"
    exit 1
  fi
  rm smoke/libexpo-sqlite.so
done

# The test sign-in must never reach people.
if [ "${EXPO_PUBLIC_E2E:-0}" != 1 ]; then
  unzip -p "$apk" assets/index.android.bundle > smoke/bundle
  if ! grep -qa 'Continue with Google' smoke/bundle || grep -qa 'e2e-sign-in' smoke/bundle; then
    echo '::error::The app contains the test sign-in, or its code could not be checked'
    exit 1
  fi
  rm smoke/bundle
fi
