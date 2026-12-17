#!/usr/bin/env bash
# CineCraft Pro - one-command Android debug build (macOS/Linux). Needs Node 18+, JDK 17, Android SDK (ANDROID_HOME).
set -euo pipefail
cd "$(dirname "$0")"

command -v node >/dev/null || { echo "[ERROR] Node.js not found"; exit 1; }
command -v java >/dev/null || { echo "[ERROR] JDK 17 not found"; exit 1; }
export ANDROID_HOME="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
[ -n "$ANDROID_HOME" ] || { echo "[ERROR] ANDROID_HOME is not set"; exit 1; }

echo "sdk.dir=$ANDROID_HOME" > android/local.properties

SDKM="$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager"
if [ -x "$SDKM" ]; then
  yes | "$SDKM" --licenses >/dev/null 2>&1 || true
  "$SDKM" "platform-tools" "platforms;android-35" "build-tools;35.0.0" "ndk;26.1.10909125"
else
  echo "[WARN] cmdline-tools not found; assuming platform 35, build-tools 35.0.0 and NDK 26.1.10909125 are installed."
fi

npm ci --legacy-peer-deps || npm install --legacy-peer-deps

chmod +x android/gradlew
cd android
./gradlew assembleDebug -PreactNativeArchitectures=arm64-v8a --stacktrace \
  || { echo; echo "BUILD FAILED - send the output above to be fixed."; exit 1; }

echo
echo "BUILD OK: android/app/build/outputs/apk/debug/app-debug.apk"
echo "Install: adb install -r app/build/outputs/apk/debug/app-debug.apk"
