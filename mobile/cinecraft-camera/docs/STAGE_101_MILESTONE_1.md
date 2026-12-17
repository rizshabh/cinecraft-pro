# Stage 101 — Milestone 1 report: audit, build scaffolding, bridge gate

**Evidence level: static verification only.** Nothing in this report is a claim that the app builds or runs on a device.

## What was verified (and how)
| Check | Result | Method |
|---|---|---|
| Strict TypeScript | 0 errors (was 21) | `tsc --noEmit`, TS 5.0.4, `strict: true` |
| Unit tests | 34 suites / 99 tests pass (was 30 loadable / 90 tests, 1 failing) | `jest` with `react-native` preset |
| TS<->native bridge contract | 5 modules, 0 mismatches (was 1 real) | `scripts/audit-bridges.js`: names + arity vs Kotlin `@ReactMethod` and iOS `RCT_EXTERN_METHOD` |
| Kotlin syntax | 0 syntax errors in 9 files | `kotlinc 2.0.21` (no SDK classpath, so types are NOT checked) |
| Android RN 0.76 API usage | matches shipped sources | `ReactAndroid` source in `node_modules` |
| Plist / XML / pbxproj structure | well-formed, balanced, no dangling IDs | python parsers |
| Release config | 38/38 static checks | `scripts/validate-release.js` |

## What could NOT be verified, and why
The authoring sandbox cannot reach Google Maven, Maven Central, `services.gradle.org`, CocoaPods, or any Apple toolchain (only GitHub, npm, PyPI). Therefore:
- No `./gradlew assembleDebug|bundleRelease`. Kotlin type-correctness against the Android SDK and RN AARs is unverified.
- No `pod install` / `xcodebuild`. Swift/ObjC compilation and linking are unverified. The `project.pbxproj` is the RN 0.76 community template plus 15 registered sources; Xcode may still ask for adjustments.
- No emulator or physical-device run of anything.

## Defects found and fixed
See `CHANGELOG.md`. The two most consequential: the audio mixer attenuated all audio by up to 3.5 dB through a non-transparent limiter, and the Android app would not have compiled/launched under RN 0.76 (`MainApplication.kt`).

## How to build (next step for someone with the toolchains)
```
npm install
npm run verify                       # tsc + jest + bridge audit + static release checks
# Android (JDK 17, Android SDK 35, NDK 26.1.10909125)
cd android && ./gradlew assembleDebug          # first real compile of the Kotlin modules
# iOS (macOS, Xcode 15+, CocoaPods)
cd ios && pod install && open CineCraftPro.xcworkspace   # set your Team under Signing & Capabilities
```
Release: set `CINECRAFT_UPLOAD_STORE_FILE`, `CINECRAFT_UPLOAD_STORE_PASSWORD`, `CINECRAFT_UPLOAD_KEY_ALIAS`, `CINECRAFT_UPLOAD_KEY_PASSWORD` in `~/.gradle/gradle.properties`, then `./gradlew bundleRelease`. Without them the release artifact is intentionally unsigned.
Expect first-build fixes; treat Gradle/Xcode errors as the real Milestone 2 work list.

## Status by brief priority (honest)
| Priority | State after Milestone 1 |
|---|---|
| 1 Build system / native integration | Scaffolding complete; **no build has run**. Bridge contracts verified statically. |
| 2 Camera | Native Camera2/AVFoundation code exists (~1.9k Kotlin, ~1.5k Swift lines). Runtime behaviour unverified. Android HDR rejected; iOS live meter unavailable (both disclosed in UI). |
| 3 Editor | Pure editing logic is unit-tested. UI (`EditorWorkspace.tsx`, 700 lines, no UI tests) not audited in this milestone. Audio tracks are not connected to playback (UI says so). |
| 4 Masking/tracking | Geometry/animation/compositing logic tested on CPU. Manual keyframes only; no automatic tracking (UI says so). Preview-vs-export parity unverified. |
| 5 GPU | GLES/Metal kernels exist; not run. Frames cross the bridge as base64 — a known throughput risk (see below). |
| 6 Audio | Mixer/limiter/fades tested; limiter bug fixed. Not wired to playback; sync/clipping on real files unvalidated. |
| 7 Export | Streaming pipeline logic tested with mock native modules only. Real MP4 output unvalidated. |
| 8–10 UX, perf, privacy | Not started in this milestone. Privacy posture improved: `allowBackup=false`, no release INTERNET permission, no analytics dependencies found in `package.json`. |

## Risks to plan for
1. **Base64 frame transport** (`writeRgbaFrame`, `readNextVideo`): 1080p RGBA is ~8.3 MB/frame, ~33% larger encoded, plus JS<->native copies. At 30 fps that is hundreds of MB/s through the bridge; expect export to be slow or memory-bound. Opaque-handle methods exist (`*Handle`) and are the right direction; they need an end-to-end device proof before any "zero-copy" claim.
2. **Mock-only integration tests**: the export tests exercise TS logic against fake native modules. They do not prove the native encoders work.
3. Bridge audit checks names and arity only, not argument types or return shapes.
4. `ITSAppUsesNonExemptEncryption` is deliberately unset; the owner must make that export-compliance declaration.
5. react-native-document-picker 9.3.1 is deprecated (renamed upstream); plan a migration.

## Suggested next milestone
Milestone 2 = run the first real Android and iOS builds and fix whatever they report, then Milestone 3 camera validation on real devices. Without device feedback, further feature work would compound unverified code.
