# Changelog

## Stage 101 — Milestone 1: audit, build scaffolding, bridge gate
Verification level: **static only** (tsc, Jest, bridge audit, config checks, Kotlin parse). No Android/iOS build run.

### Fixed (defects found in v50)
- Audio mixer: the "soft limiter" `x/(1+|x|)` was applied to every sample, attenuating a clean 0.5 signal to 0.333 (-3.5 dB) and distorting all programme material. Replaced with a transparent soft-knee limiter (identity below 0.8, tanh saturation above, never exceeds 1.0, NaN/Inf -> 0). Tests added.
- Android `getAudioMeterSupport` was declared in TS and implemented on iOS but missing on Android, so the Android peak-meter UI could never appear. Implemented.
- Android `MainApplication.kt`: `reactNativeHost.reactHost` does not exist (compile error); `SoLoader.init(this,false)` omits `OpenSourceMergedSoMapping` required by RN 0.76 (launch crash). Rewritten to the 0.76 form (checked against ReactAndroid sources in node_modules).
- Debug builds could not reach Metro (no INTERNET permission, cleartext disabled). Added a debug-only manifest; release has no network permission.
- iOS `Podfile` pinned iOS 15.0; RN 0.76 requires >= 15.1. Now uses `min_ios_version_supported`.
- Jest had no configuration (RN files failed to parse). Added `jest.config.js` (preset `react-native`).
- 21 strict-TypeScript errors (missing `tinyMuted` style, `Promise<unknown>` timers, test typings, possibly-undefined `bytesWritten`).

### Added
- `android/gradlew`, wrapper jar/properties (Gradle 8.11.1), `proguard-rules.pro`, release signing via Gradle properties (no debug fallback), `allowBackup=false`.
- `ios/CineCraftPro.xcodeproj`, `AppDelegate`, `Info.plist` (camera + microphone strings), `PrivacyInfo.xcprivacy`, scheme, bridging header, test target; all native sources registered in the app target.
- `scripts/audit-bridges.js`, expanded `scripts/validate-release.js` (38 checks), `npm run verify`.

### Unchanged
All 100 prior stages, features, docs and tests are preserved. `ios/Info.plist.camera-permissions.fragment` is retained for history; the real keys now live in `ios/CineCraftPro/Info.plist`.

## Stage 102
- Added GitHub Actions workflows (verify / Android / iOS); not yet executed.
- Added PRIVACY_POLICY (draft), FEATURE_MATRIX, KNOWN_LIMITATIONS, RELEASE_CHECKLIST docs; validator now checks for them.

## Stage 103
- Added `src/editor/exportQueue.ts` and `src/editor/outputValidation.ts` with tests (+14 tests). Not yet wired to UI/native.

## Stage 104 — Export queue + output verification wired into the editor
Verification level: **static + unit** (tsc, Jest, bridge audit, release validator). Native changes are not compiled (no Android SDK / Xcode available).
- `src/editor/exportService.ts`: queue-backed export with storage preflight (estimated size vs. free space), post-export verification, and deletion of partial/failed/cancelled/mismatching files.
- `src/editor/exportProbe.ts`: normalises Android (MIME) and iOS (FourCC) metadata into `ProbedOutput`; values a platform cannot report are returned as explicit `*_UNVERIFIED` warnings instead of being assumed correct.
- `src/editor/exportRuntime.ts`: binds the service to RNFS and `CameraAPI.inspectRecordingMetadata`.
- `EditorWorkspace` "START MP4 EXPORT" now runs through the queue; a file that does not match the requested size/codec/fps/audio is reported as failed and removed rather than presented as success.
- Native `inspectRecordingMetadata` (Android `CineCameraModule.kt`, iOS `CineCamera.swift`) additively returns `container`, `durationMs`, `rotationDegrees`, `fileBytes` (+ iOS per-track `frameRate`/`bitRate`). Unverified on-device.
- +12 tests.

## Stage 105 — Still photo capture (Android + iOS)
Verification level: **static + unit**. Kotlin/Swift not compiled; no device run.
- Android: JPEG `ImageReader` added to the preview session (≤12.6 MP). If a device rejects preview+analysis+JPEG, the session rebuilds without it and photos report as unsupported (viewfinder keeps working). `TEMPLATE_STILL_CAPTURE` reuses manual ISO/shutter/focus/WB; EXIF orientation from sensor + display rotation; optional MediaStore save (Android 10+).
- iOS: `AVCapturePhotoOutput` attached on demand, JPEG, ≤12.6 MP, orientation from device, optional add-only Photos save (`NSPhotoLibraryAddUsageDescription` added).
- Photos are refused while recording or while another capture is in flight.
- TS: `CameraAPI.capturePhoto` / `isPhotoCaptureSupported`, `PhotoResult` type, PHOTO button on the camera screen. Gallery failures are reported, not hidden.
- +4 tests; validator now checks the photo permission string.

## Stage 106 — Simplified UI
- Camera screen now opens on a clean CAMERA tab: viewfinder, PHOTO | VIDEO switch, one large shutter (white = photo, red = video, square stop while recording), FLIP and ZOOM. Controls are disabled while recording/busy; status messages are announced to screen readers.
- All previous features are kept and moved behind tabs: PRO (telemetry, scopes, assist, recording/audio config, manual controls, lens, focus pull), EDIT (editor, export, production tools), INFO (device capabilities, formats, metadata check, diagnostics).
- The editor stays mounted while hidden so an in-progress export survives tab switches.

## Stage 107 — First real Android build (Windows, JDK 17, SDK 35, NDK 26.1)
- `assembleDebug` and `bundleRelease` (R8 enabled, unsigned) both **build successfully**.
- Fixed: `CineCameraModule.kt` passed an Int to `putDouble` (compile error since earlier stages).
- Fixed: `@react-native-community/cli` (+ platform-android/ios) was not declared, so release JS bundling failed.
- Still unverified: running on a physical device; iOS compile; release signing.

## Stage 108 — Recovered from the installed phone build
The laptop holding the newest work broke before it was pushed. This stage was rebuilt from the APK installed on the phone (installed 2026-11-23 21:56) on top of `30e98e0`.
Verification level: **JS identical to the phone build** — the recovered source was recompiled with the same Hermes compiler and all 508 bundle modules match the phone's bundle after decompilation. Kotlin was reconstructed from the decompiled DEX (not byte-compared).
- Filters: 39 graded looks (Portra 400, Fuji 400H, CineStill 800T, Tri-X 400…) rendered in-camera as Camera2 tone curves instead of AWB colour gains (new `src/camera/filterGrade.ts`). Swatches are computed from the grade; looks the camera can't render are disabled; tapping the active look returns to Original.
- LOG: manufacturer transfer curves (S-Log3, LogC3 EI 800, Canon Log 2, D-Log, Cine Flat); cameras without tone-curve support report "LOG isn't supported" instead of failing silently.
- Camera UI: round-button top bar (flash · format · LOG · LEVEL · GRID · LOOK · •••), data-driven telemetry bar, hardware zoom stops with live readout and ~30 Hz throttled zoom, pulsing REC dot, gallery thumbnail with video badge, PHOTO/VIDEO tabs, accessibility labels. Removed: RAW toggle and the 1-GO auto-LUT; the post-shot LUT sheet now opens from the gallery thumbnail.
- Android native: `getCapabilities` reports `supportsToneCurve`, `supportedEffects` and the per-camera zoom range; exposure compensation is sent in EV and converted to device steps; zoom survives request rebuilds; stills use high-quality edge/noise/tone modes.
- Not recoverable from the APK: original comments and TypeScript types (rewritten), and the original file name of `filterGrade.ts`.
