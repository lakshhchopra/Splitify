#!/usr/bin/env bash
# Runs the app on an emulator against the local Supabase of this machine. The app was built with a
# test sign-in, because a Google account cannot be used here.
set -euo pipefail

mkdir -p smoke
adb install android/app/build/outputs/apk/release/app-release.apk
adb reverse tcp:54321 tcp:54321
adb logcat -c

run() {
  if ! maestro test --debug-output smoke/maestro --test-output-dir smoke/shots ".maestro/$1.yaml" > "smoke/$1.log" 2>&1; then
    adb exec-out screencap -p > "smoke/$1-failure.png" || true
    adb logcat -d -v brief '*:E' ReactNativeJS:V > smoke/logcat.txt || true
    report "E2E $1" "smoke/$1.log"
    report 'App log' <(grep -E 'AndroidRuntime|ReactNativeJS' smoke/logcat.txt || true)
    report 'Screen' <(adb exec-out uiautomator dump /dev/tty | grep -oE '(text|content-desc)="[^"]+"' || true)
    exit 1
  fi
}

# Shows the end of a log as an annotation on the workflow run.
report() {
  echo "::error title=$1::$(tail -c 3000 "$2" | sed 's/%/%25/g' | awk '{printf "%s%%0A", $0}')"
}

run first-use
adb reverse --remove tcp:54321
run offline
adb reverse tcp:54321 tcp:54321
run online-again
echo '::notice title=E2E::First use, offline use and sync passed on the emulator'
