#!/usr/bin/env bash
# Installs the release APK and checks that a fresh install shows the sign-in screen.
set -euo pipefail

package=io.github.lakshhchopra.splitify
mkdir -p smoke
adb install android/app/build/outputs/apk/release/app-release.apk
adb logcat -c
adb shell am start -W -n "$package/.MainActivity" | tee smoke/start.txt

for _ in $(seq 1 30); do
  adb shell uiautomator dump /sdcard/ui.xml > /dev/null 2>&1 || true
  adb shell cat /sdcard/ui.xml > smoke/ui.xml 2> /dev/null || true
  if grep -q 'Continue with Google' smoke/ui.xml; then
    adb exec-out screencap -p > smoke/sign-in.png
    echo "::notice title=App started::$(grep TotalTime smoke/start.txt)"
    exit 0
  fi
  sleep 2
done

adb exec-out screencap -p > smoke/failure.png || true
adb logcat -d -v brief '*:E' ReactNativeJS:V > smoke/logcat.txt || true
echo "::error title=No sign-in screen::$(grep -E 'AndroidRuntime|ReactNativeJS' smoke/logcat.txt | tail -c 3500 | sed 's/%/%25/g' | awk '{printf "%s%%0A", $0}')"
exit 1
