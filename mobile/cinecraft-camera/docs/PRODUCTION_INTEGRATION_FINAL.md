# Production integration patch — final cumulative update

This patch takes the cumulative Stage 100 project and adds the last practical integration pieces that can be implemented and checked in this environment. It does **not** certify a production-ready mobile app.

## Newly integrated
- A per-project subtitle workspace is now part of the editor. It creates, edits and deletes timed subtitle cues, saves them in AsyncStorage under a project-specific key, validates non-overlapping cues, and writes a standalone `.srt` file into the app's private documents directory.
- A native runtime diagnostics panel is shown below the production tools. It checks whether the camera, media decoder, MP4 encoder and GPU mask renderer bridges are registered/reachable and reports the device-reported camera/codec information where available.
- The diagnostics panel has an explicit action to release cached native GPU resources.
- Fixed project autosave dependencies so mask-only edits trigger persistence. Previously, the save effect watched clips and audio tracks but omitted `state.masks`.
- Added Android `AppTheme` resource because `AndroidManifest.xml` referenced `@style/AppTheme` but the resource was absent.
- Added the React Native Gradle plugin include/autolinking setup to `android/settings.gradle`.
- Added `npm run validate:release` for a local structural preflight of dependencies, Android package registration, native modules, Android resources and iOS project presence.

## Build and verification

### Environment checks performed in this archive build
- New React Native TSX files passed TypeScript transpile/syntax checks.
- Existing pure TypeScript modules and tests from Stage 100 were retained.
- Android package registration and project structure were inspected.
- Archive integrity and cumulative preservation are checked after packaging.

### Required local build steps
1. Install Node.js LTS and a compatible JDK/Android Studio.
2. Run `npm install`.
3. Run `npm run validate:release`.
4. Build Android from the `android` directory using an installed compatible Gradle distribution, then run on at least one physical Android device.
5. For iOS, open/build a real Xcode project after creating or restoring the missing `ios/CineCraftPro.xcodeproj`, adding all Swift/Objective-C bridge files to the app target, merging the camera/microphone usage descriptions into Info.plist, running `pod install`, and testing on a physical iPhone.

## Known blockers and honest limitations
- This repository snapshot still has no `ios/CineCraftPro.xcodeproj`; the iOS bridge source files cannot be compiled into an app until an Xcode project/target is created and configured.
- The snapshot has no Gradle wrapper and no installed `node_modules` dependency tree. A native Android build was not run here.
- Native Kotlin sources have not been compiled against the Android SDK; Swift sources were syntax-parsed in the previous milestone but no Xcode link/build was performed.
- Subtitle cues are saved and SRT files can be written, but subtitles are not burned into exported MP4s or muxed as selectable subtitle streams.
- Title/lower-third overlays, transition rendering, reverse playback, automatic AI/optical-flow/roto-brush tracking, HDR/10-bit export, and direct GPU-to-encoder/JSI zero-copy remain unfinished.
- Audio tracks are mixed in the streaming export route, but final loudness/true-peak mastering and extensive sync validation across devices remain outstanding.
- Camera feature availability, encoder profiles, GPU performance, thermal behavior, storage permissions and output playback require real-device tests.

## Release acceptance checklist
- [ ] `npm install` completes cleanly.
- [ ] `npm run typecheck` passes with the installed React Native type declarations.
- [ ] `npm test -- --runInBand` passes.
- [ ] Android debug and release builds complete.
- [ ] iOS Xcode debug and release builds complete.
- [ ] Camera preview, focus, exposure, zoom, stabilization and audio recording tested on multiple devices.
- [ ] 1080p and 4K recording/playback tested where supported.
- [ ] Long exports, cancellation, low-storage, backgrounding and memory pressure tested.
- [ ] Masked grading, music mixing and output audio/video sync inspected frame-by-frame.
- [ ] App Store / Play Store privacy, permissions, signing and policy requirements reviewed.
