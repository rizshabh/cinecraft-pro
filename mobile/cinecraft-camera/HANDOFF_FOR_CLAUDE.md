# Handoff: the full editor inside CineCraft Pro

For the next Claude session. Written 18 Dec 2026, branch `feature/studio-ui-polish`.

## What the owner asked for

Open the full Concat editor (`android-native/`) from inside CineCraft Pro
(`mobile/cinecraft-camera/`) as one app, make it polished, push it, and install
it on their Android phone (vivo, arm64, Android 13).

## State

| Part | State |
| --- | --- |
| LUT Studio and timeline polish (undo/redo, thumbnails, resets, black-preview fix) | Done. Run on an emulator. Exporting, voiceover and live camera not tested |
| Editor can live in another app (`ConcatProcess` replaces the `ConcatApplication` cast) | Compiles (18 Dec, without the engine) |
| `:editor` Gradle module, manifest, R8 rules | Compiles; release APK built, merged manifest checked (one FileProvider, `com.cinecraftpro.files`) |
| `openFullEditor` / `fullEditorAvailable` and the "Full editor" card in LUT Studio | Compiles. Not run with the engine |
| `android-native/locales.gradle.kts`, split out of the editor's `build.gradle.kts` | Works in the CineCraft build; stand-alone `android-native` build not run |
| INTERNET for speech model downloads | **Done** (owner said yes, 18 Dec): editor manifest, privacy policy, validate-release |
| Rust engine for arm64 | Built by CI (run 50352409434, artifact `concat-native-android-arm64`), placed in `android-native/app/src/main/` |
| Release APK with the engine | Built 18 Dec, 152.6 MB. `pickFirsts` keeps one `libc++_shared.so` (the engine's, NDK 27); every C++ symbol of RN and the engine resolves against it |
| Install on the phone | **Installed** 18 Dec with `adb install -r` (same debug key, data kept). App starts, no crash in logcat. Opening the full editor, import, cut, export: **not yet tested on the phone** |
| 32-bit phones (armeabi-v7a) | Camera and studio run; the full editor card is hidden (engine is arm64 only) |

Notes from 18 Dec:

- Build with `JAVA_HOME=C:\Program Files\Java\jdk-22` and `ANDROID_HOME=%LOCALAPPDATA%\Android\Sdk`;
  the default JAVA_HOME is Java 8. A clean release build takes ~12 minutes. With little free RAM, Gradle
  can fail *after* the APK is written, copying `problems-report.html` ("Insufficient system
  resources"): check `app/build/outputs/apk/release/` before treating that as a failed build.
- CI's "Build for phones" (`mobile.yml`) uploads the engine and bindings as the artifact
  `concat-native-android-arm64`, made for exactly this: unzip it into `android-native/app/src/main/`
  and skip the engine build. It had been failing with exit 126 because no script was executable;
  fixed in `12f6c5b`. It cannot run now: GitHub refuses the jobs because of the account's billing
  (payment failed or spending limit). Once that is fixed, dispatch `mobile.yml` on this branch.
- The Rust toolchain in the temporary folder is gone; a native Windows build starts from nothing.

## Owner's open requests (19 Dec), in order

1. **One Studio (decided: "Editor + Grade tool").** STUDIO in the camera opens the full editor
   (`app.concat.editor.MainActivity`). Each clip gets a "Grade" tool that opens LUT Studio's colour tools
   and masks (freehand brush, AI subject/sky/background, linear, radial, rect, curve, image) on that clip.
   Apply renders the graded copy (`StudioModule.exportMedia`) and puts it on the timeline with
   `api.clipsReplace` (see `EditorViewModel.kt:444`); keep the original path and the grade JSON per clip so
   it can be re-graded. Needs a hook from the editor module back to the React Native activity (intent
   extra + a result callback) and a "return to editor" mode in `LutStudio.tsx`.
2. **Keyframes everywhere ("proper keyframes").** LUT Studio masks already move with tracking keyframes;
   add keyframes for grade values and for clip transform/opacity in the editor, with a keyframe lane on
   the timeline.
3. **Lag.** Fixed so far: LUT Studio redraws once per frame while dragging (`c79c64c`). Not measured on
   the phone yet: the full editor and the studio timeline. Measure with
   `adb shell dumpsys gfxinfo com.cinecraftpro` (reset with `... reset`) while dragging; the owner's
   phone locks itself, so ask them to keep it unlocked.
4. Done 19 Dec, on the phone: camera frame ratio (badge on the viewfinder, saved per capture, LUT Studio
   opens it cropped) and the shot list linked to takes (`936de5f`). Not yet: the full editor does not
   read the saved ratio.

## What is left, in order

1. Build the engine (below). It must leave, all git-ignored:
   - `android-native/app/src/main/jniLibs/arm64-v8a/libconcat_mobile.so` and `libc++_shared.so`
   - `android-native/app/src/main/java/uniffi/` (Kotlin bindings)
2. Compile: `cd mobile/cinecraft-camera/android && ./gradlew assembleRelease -PcinecraftLocalInstall -PreactNativeArchitectures=arm64-v8a`
   (JDK 17+, `npm ci --legacy-peer-deps` first). Without the engine it should
   still build, with the Full editor card hidden. That is a quick first check.
3. Check that the stand-alone `android-native` app still builds too.
4. Fix what breaks. Likely places:
   - Two `libc++_shared.so` (React Native's and the engine's): add a `pickFirsts`
     to `packaging.jniLibs`, then confirm the one kept has every symbol the engine needs.
   - Kotlin is 2.0.21 here and 2.1.0 in `android-native`.
   - `FileProvider` clashing with one from a React Native library in the manifest merge.
   - `minSdk` 24 (app) against 26 (editor), handled by `tools:overrideLibrary`.
   - `File(...)` and `rootProject.file(...)` paths in the new `.kts` files.
   - R8 removing JNA, UniFFI or the engine bridge; see `android/editor/consumer-rules.pro`.
5. Test: open the editor from LUT Studio, make a project, import, cut, add an
   effect, export, go Back to the studio, reopen the camera.
6. Install with `adb install -r <apk>`. **Do not uninstall the app**: that deletes
   the owner's projects and LUTs. `install_on_phone.bat` uninstalls by itself when
   signatures differ, so prefer plain `adb install -r`. The phone's copy is signed
   with this PC's debug key.
7. Delete this file once the work is finished.

## Building the engine

The supported way is Linux: `src/scripts/ffmpeg-mobile.sh`, then
`src/scripts/android-libs.sh`, then `android-native/build-rust.sh release`, as in
`.github/workflows/mobile.yml`. The owner's PC is Windows with no WSL distribution.

A native Windows build was under way, with everything in a temporary folder:

- Rust 1.95.0 (msvc host) with `RUSTUP_HOME`/`CARGO_HOME` in that folder, plus
  `cargo-ndk`. Linking a test program worked using the linker and libraries in
  `Visual Studio/2022/Community/SDK/ScopeCppSDK/vc15` (set
  `CARGO_TARGET_X86_64_PC_WINDOWS_MSVC_LINKER`, `LIB` and `INCLUDE`).
- NDK 27.1.12297006 and CMake 3.22.1 (with Ninja) from the Android SDK;
  `libclang` from pip for bindgen.
- FFmpeg 8.1.4: unpack a copy per target and run `./configure` **inside it**; an
  out-of-tree build fails because the NDK's `make` cannot read `/tmp/...` paths.
  Use the flags in `ffmpeg-mobile.sh`, but with
  `--cc="<ndk>/bin/clang.exe --target=aarch64-linux-android26"` (same for cxx and
  host-cc) and `.exe` on the llvm tools. The compiler checks pass; a full build
  had not finished when this was written.
- Check out `src/` with LF line endings (`git -c core.autocrlf=false archive`).
- The PC has 16 GB of RAM, mostly in use. If the link runs out, set
  `CARGO_PROFILE_RELEASE_LTO=off` and use fewer jobs.

Blocked by the permission check, so do not retry without the owner's say-so:
installing a WSL distribution, and pushing a workflow that force-pushes built
engines to `engine/*` branches.

## Decision for the owner

The `:editor` manifest leaves out `INTERNET`, because `docs/PRIVACY_POLICY.md` and
`scripts/validate-release.js` promise the app has none. The cost: the editor cannot
download speech models, so auto captions will not work unless a model is already on
the phone. Adding it means changing the privacy policy and that check as well. Ask first.

## Already known

- `npm run verify` fails at `audit:bridges`: 11 `CineCamera` methods are missing on
  iOS. This predates the branch. The new editor methods are Android only.
- `mobile.yml` builds the stand-alone Concat APK on `main` and on pull requests, not CineCraft Pro.
