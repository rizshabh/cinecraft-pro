# Building CineCraft Pro

Status: JS side verified (`npm run verify`: typecheck, 129 tests, bridge audit, 46 release checks).
**The Kotlin/Swift code has never been compiled.** The first build may report compile errors; send them back and they get fixed.

## Android (Windows, macOS or Linux)
Prerequisites: Node 18+, JDK 17 (Temurin), Android SDK (Android Studio, or command-line tools with `ANDROID_HOME` set).

- Windows: double-click or run `build-android.bat`
- macOS/Linux: `./build-android.sh`

The script installs SDK platform 35, build-tools 35.0.0 and NDK 26.1.10909125, runs `npm ci`, then `gradlew assembleDebug` (arm64 only for speed).
Output: `android/app/build/outputs/apk/debug/app-debug.apk` → `adb install -r <apk>`.
Debug builds need Metro: run `npm start` and `adb reverse tcp:8081 tcp:8081`.

Release AAB: set `CINECRAFT_UPLOAD_STORE_FILE`, `..._STORE_PASSWORD`, `..._KEY_ALIAS`, `..._KEY_PASSWORD` in `~/.gradle/gradle.properties`, then `cd android && ./gradlew bundleRelease`.

## iOS (macOS + Xcode 15+ only)
```
npm ci --legacy-peer-deps
cd ios && pod install
open CineCraftPro.xcworkspace   # select your team under Signing, run on device
```

## No local toolchain? Use CI
Push to GitHub: `.github/workflows/android.yml` and `ios.yml` build on every push and upload the APK/AAB as artifacts.

## First on-device checks
1. Grant camera + microphone. 2. Record 10 s, stop, play back. 3. Tap PHOTO. 4. Import the clip, add to timeline, export 1080p; the app verifies the output file and deletes it if it doesn't match the request.
