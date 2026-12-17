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

## Stage 108 — Smoothness pass + reliable LOG
Verification level: **static** (TS parse, Kotlin compiler diff vs. previous build: no new error classes). Needs a device run.

### Lag fixes
- Android telemetry (ISO/shutter/focus) was sent to JS on **every camera frame** (30–60 bridge events/s). Now throttled natively to 4 Hz; JS only re-renders when a shown value changes.
- Horizon level: 20 Hz instead of ~30 Hz, and nothing is sent while the phone is still. Pitch (never displayed) no longer re-renders the camera screen.
- The YUV analysis stream is only attached to the camera request while a scope (histogram / zebra / peaking / false colour) is on (`analysisEnabled` view prop).
- `startRecording` / `stopRecording` run off the React Native bridge thread (stop copies the clip to the gallery, which froze every other camera call for seconds on 4K files).
- Camera characteristics and LOG curves are cached instead of re-queried on every control change / zoom step.
- `NativeCameraPreview` is memoised.
- Default recording profile is now 4K 30 → 1080p 30 → 720p 30 instead of the highest frame rate (120/240 fps need a high-speed session and stuttered).

### LOG fixes
- A LOG / filter change made while the camera was opening or reconfiguring (flip, after a photo, after stopping a recording) threw before it was stored, so the button showed LOG while the camera stayed Rec.709. State is now always stored and applied as soon as the session is ready.
- Control changes are applied on the camera thread (previously the request builder was mutated from two threads at once).
- Preview and recording sessions re-apply the latest controls when they finish configuring, so LOG is guaranteed in the recorded file.

## Stage 109 — Blackmagic-style camera screen, true-aspect viewfinder
- Viewfinder now shows the exact 16:9 recording frame, fitted between black chrome bars. It is never cropped or stretched (it used to fill the whole 20:9 screen, cropping the image you were recording). Native preview transform switched from fill to fit.
- New top status strip in the style of Blackmagic Camera: format/fps · shutter · ISO · WB · EV · focus · timecode. Every cell opens its quick dial; manual values show in amber; the timecode turns red while recording.
- Toggles (flash, LOG, level, grid, looks, settings) sit along the top edge of the frame; a red frame border shows while recording.
- New info line above the shutter: resolution · fps · codec · LOG profile / look.
- Quick dials and the looks drawer float over the bottom of the frame, so the image never jumps when they open.

## Stage 110 — Smooth zoom, filter verification, polish
- Zoom: lens buttons (.5/1/2/3/5) now glide with a native ease-out ramp (~320 ms, log-space, ~60 steps/s on the camera thread, no JS work). Pinch updates glide into each other (70 ms) instead of stepping.
- Filters / LOG verified on device (vivo I2011): HAL applies tone curves on linear input as Camera2 specifies, LOG levels match S-Log3 (black ≈ 9.5 %), Cinematic deepens blacks, Film lifts them. A curve-space override exists for other vendors: `adb shell setprop debug.cinecraft.curvegamma 1` (read at app start).
- Settings: grid icons no longer wrap onto several lines.

## Stage 111 — Photo 4:3, shutter angle, audio meter, release build, clearer looks
- Photo mode previews and saves the sensor's native 4:3 (viewfinder frame switches to 3:4); video stays 16:9. Recording always forces a 16:9 session.
- Video mode shows shutter as a cinema ANGLE (180° = 1/2·fps) with angle presets (360°–22.5°) for the current frame rate; photo mode keeps speeds.
- Live audio level meter (green, -12/-6 dBFS marks, red clip) replaces the info line while recording; driven by Animated values, no re-renders.
- install_on_phone.bat now builds the optimised release variant (R8, no debug overhead), signed with the local debug key via `-PcinecraftLocalInstall` (falls back to debug if it fails). Play Store signing is unchanged.
- Filter thumbnails: 6-band reference scene (highlight → black) with mild emphasis so looks are distinguishable at 58 px.

## Stage 112 — No LUT page, last shot survives restarts
- Removed the post-shot LUT review page.
- New in-app gallery (tap the thumbnail): every recorded video and photo, newest first, with All / Videos / Photos tabs, natively decoded + cached video thumbnails and durations, full-screen player / photo viewer. Lists app storage on disk, so everything is still there after closing and reopening the app.
- Native `listCapturedMedia` and `getVideoThumbnail` (Android) run off the JS thread.
- The corner thumbnail shows the newest shot on launch, and uses a cached still instead of a live video decoder.
- Photo mode: format cell shows PHOTO · 4:3 and the video-profile picker is disabled.

## Stage 113 — Working B&W, live look thumbnails, Pose Guide
- B&W / sepia now render through the colour-correction matrix (frozen live AWB gains × luminance matrix) instead of CONTROL_EFFECT_MODE, which many HALs list but ignore. Works in preview, video and photos; Noir / Tri-X contrast grades still apply. Falls back to the ISP effect where manual post-processing isn't available. B&W looks are no longer hidden on cameras that don't list the effect.
- Look thumbnails are your real scene: when the Looks drawer opens on the untouched image, the current viewfinder frame is rendered natively through every look's exact curves (+ mono/sepia) into 112 px thumbnails.
- Pose Guide (POSE button): pick a reference photo; ML Kit selfie segmentation (on-device, offline) finds the person and draws an amber silhouette outline over the viewfinder to match the pose. Tap POSE to hide/show, long-press for a new photo, ✕ to remove; remembered across restarts; mirrored on the front camera.
- Looks drawer: the look list resets to the start when the category changes (switching to a shorter category after scrolling showed an empty row).
- Verified on device: Mono preview has 0.7 average RGB channel difference (true monochrome) vs 23.5 in colour; live thumbnails and Pose Guide outline render on the phone.

## Stage 114 — Rotation fix, live look thumbnails, Pose Guide controls
- Rotation: status-strip cells rotate inside a 40 px square that fits the narrowest cell (they overflowed into neighbours and looked stretched); labels auto-fit. Window locked to portrait in MainActivity too, and the frame aspect follows the window orientation so the image can never be stretched. Removed the duplicate orientation sensor listener in the preview view; the module's single hysteresis-filtered listener now feeds the recording orientation.
- Look thumbnails refresh live (~1.5 s) while the drawer is open on the untouched image; static real-scene thumbnails remain once a look is applied; colour-band swatches before the first frame.
- Pose Guide panel: OUTLINE / PHOTO modes (PHOTO = full reference with the person bright and the background darkened, outline on top), SIZE −/+ (40–250 %), OPACITY −/+ (20–100 %), CHANGE, ✕. The guide is fitted (never cropped) and settings are remembered.

## Stage 115 — Static look thumbnails, Pose Guide in Photo mode only
- Look thumbnails are rendered once from the real scene (first time the Looks drawer opens on the untouched image) and then stay static — no periodic refresh.
- POSE button, outline overlay and pose panel only appear in PHOTO mode (guide is kept and returns when you switch back to Photo).
- Removed the leftover react-native-video import from the camera screen (LUT page is gone).

## Stage 116 — CINE tools (video)
- New CINE button (video mode) opens a cinematic tools panel:
  - CINEMA 24p · 180° SHUTTER: switches to the 24 fps profile at the current resolution, sets a 180° shutter (1/48) and trades the exposure change into ISO so brightness is kept. Tap again to return to auto exposure.
  - FRAME guides: 2.39 / 2.00 / 1.85 / 4:3 mattes over the frame; they follow how the phone is held (bars on the image's top/bottom whether shooting upright or sideways).
  - PUSH IN / OUT: smooth native zoom to 2× / ½× over 3, 6 or 10 s (works while recording).
  - RACK focus: set A, set B (from the live lens position), ▶ PULL glides focus between them over 2/3/5 s with an ease-in-out curve; each pull alternates direction. Native `getFocusPosition` / `rackFocus`.

## Stage 117 — Static look thumbnails, smoother CINE, orientation lock, accurate tap-to-focus
- Look thumbnails are static images: a reference landscape (sky, sun, mountains, foliage, shadows) graded offline through each look's exact curves (src/assets/looks/*.jpg, src/camera/lookThumbnails.ts). No camera-feed rendering.
- CINE smoother: long pushes use a smootherstep S-curve (gentle start and landing, like a dolly) and rack focus uses smootherstep too; both step at ~frame cadence (33 ms) to avoid HAL judder. Panels (CINE, quick dials) slide/fade in.
- Orientation lock chip (bottom bar): ⟳ AUTO / 🔒 PORTRAIT / 🔒 LANDSCAPE. Locking pins the controls, the level and the recording orientation (native `setOrientationLock`), remembered across restarts.
- Tap-to-focus lands exactly under the finger: taps are converted from page to viewfinder coordinates (the frame now sits below the status strip — the offset made focus land lower), native mapping uses the display rotation instead of the phone's tilt, mirrors the front camera, and maps into the sensor region the preview actually shows. A tap also ends MF / a running rack pull.

## Stage 118 — No-stretch guarantee, smooth mode switch, new Settings, theme & logo
- Preview scaling rewritten: the window is always portrait, so the transform is a single equal-axis FIT of the portrait content into the view (no display-rotation branches that a transient rotation report could pick), and it is always applied on the UI thread (it was sometimes set from the camera thread mid-draw). The frame shape no longer follows window width/height — only the capture mode.
- Screen off / app left while recording: native finishes the clip and emits `CineCameraRecordingInterrupted`; the UI leaves the recording state and shows the saved clip instead of getting stuck. Zoom/focus ramps are cancelled when the camera closes. The orientation sensor pauses with the app and resumes cleanly.
- Photo ↔ Video: the frame fades to black while the camera swaps between the 4:3 and 16:9 streams and fades back once new frames arrive; the shutter crossfades white ↔ red.
- New Settings sheet (src/components/SettingsSheet.tsx): slide-up sheet with logo header, grouped cards — Capture (self-timer, orientation lock, stabilization), Assists (switches with descriptions), Composition grid (chip grid), LOG profile (radio list), Reset, version.
- Theme tokens (src/theme.ts) shared by new UI.
- New logo: amber cinema-lens aperture with a red record dot on near-black; adaptive launcher icon (Android 8+) with monochrome layer, legacy vector for older devices; in-app mark (src/assets/logo_mark.png).

## Stage 119 — Motion-sharp exposure, glitch audit, Shot Guide
- Diagnosis from a 25 s on-device screen recording: the picture geometry was correct; the "stretching while turning" was motion smear — indoor auto exposure ran the shutter at ~324° (≈1/33 s), so every movement streaked, plus rolling-shutter wobble.
- Motion-sharp exposure (video, on by default, Settings → Assists): shutter held at a cinema 180° (1/(2·fps)); ISO driven by a closed loop on live luma (analysis stream ~8×/s, viewfinder snapshot 4×/s while recording); if ISO is maxed the shutter may open up to 1/fps. Seeded from the current auto-exposure solution so it starts at the same brightness; respects EV and LOG.
- Audit fixes: info line / audio meter row fixed at 22 dp so starting or stopping a recording never resizes the frame; branded "Starting camera…" cover replaces the ~2 s black gap on launch / return and fades out on the first live frame (4 s safety timeout).
- Shot Guide (CINE → LEARN): 12 cinematic moves (Push In, Pull Out Reveal, Slow Pan, Tilt-Up Reveal, Orbit, Tracking, Low-Angle Hero, Dutch Angle, Whip Pan, Dolly Zoom, Rack Focus, Locked-Off). Live overlay with setup tips, animated motion cue, step-by-step instructions during the take, 3-2-1 countdown, auto record/stop for the shot length, progress bar, and live sensor coaching (pan / tilt speed, Dutch angle, steadiness) with a green target zone. Dolly Zoom drives the zoom automatically. Native horizon events now include the camera heading (yaw).

## Stage 120 — Stream-shape fix for Photo→Video stretch, one consistent UI, no emoji
- Photo → Video stretch: every stream in a camera session now shares the viewfinder's aspect ratio. Video sessions are 16:9 only (the 4:3 JPEG stream is no longer attached — video never takes stills; also lighter), photo sessions 4:3 only; the analysis/metering stream is rebuilt to match whenever the shape changes. Some HALs (incl. vivo/Qualcomm) scaled the preview by the widest stream when shapes were mixed. The old session is stopped before streams are rebuilt.
- UI kit (src/components/ui.tsx): Panel, Sheet, Row, Segmented, Btn, Stepper — the Settings-sheet look everywhere. Rebuilt with it: Cinema tools (CINE), Pose guide panel, Video format picker (now a sheet with radio rows), Shot Guide picker + live overlay; quick dials and the Looks drawer restyled to the same surfaces and amber segmented selection.
- No emoji anywhere: orientation chip reads AUTO-ROTATE / LOCKED · PORTRAIT / LOCKED · LANDSCAPE; Shot Guide button and cues use plain text/arrows; gallery badge shows the duration only.

## Stage 121 — Gallery sync, post-capture looks, screen-off fix, live Shot Guide tracking, offline-only
- Media = the phone's gallery. The in-app media list is read live from Movies/CineCraft and Pictures/CineCraft. Delete something in the phone's gallery and it disappears from the app; delete in the app (viewer or multi-select) and it is removed from the gallery too, after a confirm sheet. Captures are no longer stored twice (the private copy is removed once the gallery copy is written); old duplicates are cleaned up once.
- Apply look afterwards: any saved photo or video → pick "Shot in" (Standard or S-Log3 / LogC3 / C-Log2 / D-Log / Flat — LOG clips are pre-selected automatically) and a look, preview with hold-for-before, save a NEW copy (original untouched). Same curves as the live looks, compiled to a 33³ LUT; photos at full resolution with EXIF orientation, videos re-encoded on the phone's hardware encoder (Media3 Transformer) at the original bitrate and codec with progress and cancel.
- Screen off / on (and app switching): camera open/close now run only on the camera thread, duplicate opens are coalesced, a camera that finishes opening after the screen went off is closed, and the viewfinder is refitted on resume, on window visibility/focus, after the session is configured and on the first real frame.
- Shot Guide: live tracker for every shot — pace rail (you vs. the ideal eased move) for pans/tilts/orbits, snap-speed gauge for whip pans, stability reticle with level line for push/pull/tracking/still shots, roll gauge for Dutch angles. Live coaching line (On pace / Faster / Slow down / Too shaky), step timeline with "Next" preview, drawn arrows, and a score card after each take (smoothness, pace, level) with one targeted tip.
- Privacy: the release app has no INTERNET permission at all (nothing can leave the phone; it never needed the network). Media access is limited to the app's own items (no storage permission requested). Grade previews/temp files live in private cache and are deleted after use.

## Stage 122 — LUT Studio (colour grading app inside the camera), smaller app
- STUDIO button (top row) opens LUT Studio; also "LUT Studio" from any item in Media. The camera is released while the Studio is open.
- Engine (native, on-device): the whole colour grade is baked into one 33³ LUT used identically by the live GPU preview, photo export and video export (Media3, hardware encoder, original codec/bitrate or High/Small). Spatial effects run in a shared shader (preview + video) and a matching CPU path (photos).
- Colour: input transforms (this app's LOG curves, Apple Log, S-Log3 SGamut3/.Cine, LogC3/C4, V-Log, C-Log, Blackmagic Film, F-Log/F-Log2, N-Log, RED Log3G10, D-Log, plus approximations for D-Log M, I-Log, O-Log2), exposure/WB, contrast/highlights/shadows/whites/blacks, Lift/Gamma/Gain/Offset wheels, Luma/R/G/B curves, Hue vs Hue/Sat/Lum (8 bands), HSL qualifier, split toning, saturation/vibrance.
- LUTs: import .cube (3D/1D, any size, domain aware) and HaldCLUT; live "peek" thumbnails of every LUT on the current frame; intensity; stack a second LUT; 38 built-in looks.
- Film: 12 original film presets, 3-strip, film saturation, fade, grain (amount/size), halation, bloom. Effects: chromatic aberration, lens distortion, vignette.
- Masks: up to two linear / radial / luminance masks with exposure, saturation, temperature, contrast, feather, invert, show-mask; drag handles on the image.
- Workflow: split-screen before/after with drag handle, hold for original, RGB/luma histogram, undo/redo (50 steps), grades auto-saved per clip (GRADED badge), saved looks, export look as .cube (Download/CineCraft) or add to My LUTs, batch export of several clips with their own grade, a saved look or a LUT; LOG clips shot in the app pick their input transform automatically.
- Apply look: "hold for before" works again (the before image was being deleted when the new preview rendered).
- Size: release APK 126 MB → 62.7 MB (ARM only; x86 emulator libraries removed).
