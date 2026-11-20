# CineCraft Pro — Complete Edition Integration Pack

This cumulative archive starts from Stage 27 and adds a cross-platform production workflow foundation. It retains all Stage 1–27 source.

## Added in this integration

### Exposure interpretation
- Video-range Y' 16–235 to approximate 0–100 IRE conversion.
- Exposure-zone classification and clipping flags.
- Approximate IRE mean readout in the camera monitor.
- Explicitly not a calibrated log/RAW waveform or camera-specific exposure transform.

### Color and LUT foundation
- Standard 3D `.cube` parser with title, LUT size, domain and table validation.
- Trilinear 3D LUT sampling/application for normalized RGB arrays.
- UI validator for pasted `.cube` data.
- The camera preview/recording path does not yet apply this LUT. A native/GPU pixel-processing renderer is still required.

### Editing and delivery core
- Non-destructive timeline clip model with trim validation, splitting, playback rate and timeline normalization.
- Export profiles for social vertical, web 1080p, web 4K and high-quality archive.
- File-size estimation and export-profile compatibility helper.
- Media asset metadata model and sorting helper.
- Production slate / shot-list model and an in-app shot-list workspace.

### Recording quality checks
- Shared recording request validation for codec, frame-rate, bitrate and HDR platform restrictions.
- Clear errors/warnings rather than silently claiming unsupported quality.

## What is not honestly complete yet

The archive is a substantial integrated source foundation, not a fully release-ready NLE. The following need native implementation and device validation before they can be called complete:
- Importing videos from the device media library and persistent media catalog.
- Real multi-track timeline preview, audio scrubbing, transitions, titles and effects.
- GPU/Metal/MediaCodec-based LUT rendering and color grading over actual frames.
- Native rendering/export pipeline, progress, cancellation and background export.
- Persistent project storage and crash recovery.
- Full HDR capture/processing/export pipeline on Android and verified iOS HDR output.
- iOS live audio metering parity and independent channel/PCM monitoring.
- End-to-end Gradle/Xcode builds, automated tests and physical-device QA.

These are not represented as working features by mock controls. Existing platform-specific caveats from Stages 1–27 remain in force.

## Build and validation

Run:
- `npm install`
- `npm run typecheck`
- `npm run android` or `npm run ios`

The pure TypeScript production modules were compiled with strict TypeScript settings and passed focused runtime checks for IRE mapping, identity 3D-LUT interpolation, timeline trim/split and export-size estimation. The full React Native app typecheck could not be completed because project dependencies (`react`, `react-native` and `@react-native/typescript-config`) are not installed in this workspace. The source archive has not been compiled with Android Gradle or Xcode in this environment. Test on multiple physical devices, including camera permission denial, app background/foreground, storage exhaustion, thermal throttling, unsupported formats, external microphones and interrupted recording.


## Editor workspace follow-on

An interactive in-memory timeline decision-list editor is now included. It can add the latest recording (only when duration is reported), trim, split, mute, reorder and delete clips. This is not a decoded preview or rendered export. See `docs/EDITOR_WORKSPACE.md`.


## Media library and project persistence update

Video-only multi-select import and automatic local persistence of the edit decision list are integrated. Imported assets are referenced by OS-provided URI; they are not copied into app-private storage, and timeline decoding/playback remains pending. See `docs/MEDIA_IMPORT_PERSISTENCE.md`.


## v4 additions
- Multi-project editor workspace with per-project timeline persistence.
- Project create/switch/rename/delete and one-time v3 timeline migration.
- See `MULTI_PROJECTS.md`.


## v5 additions
- App-private media copy for new imports and latest recordings.
- Single-source clip preview via `react-native-video`.
- See `MEDIA_STORAGE_AND_PREVIEW.md` for native setup and limitations.


## v6 additions
- Sequential timeline playback with trim-boundary advancement and clip mute/rate support.
- No independent audio mixer or finished MP4 export yet.
- See `TIMELINE_PLAYBACK.md`.


## v7 additions
- Independent audio track import and project persistence.
- Per-track volume, mute, trim and fade metadata with validation helpers.
- Audio playback/mixing and final export mixdown remain future work.
- See `AUDIO_TRACK_FOUNDATIONS.md`.


## v20–22 additions (Stages 40–42)
- Typed native video export bridge contract and capability reporting; actual Android/iOS encoder modules are still pending.
- Decoded PCM audio mixdown with trim, fades, mute, volume, mono/stereo support and PCM16 conversion.
- Timestamp-ordered masked video/audio export coordinator with progress, cancellation and pluggable sink.
- See `STAGES_40_TO_42_EXPORT_PIPELINE.md`. No final MP4/MOV is produced until native encoder/muxer adapters and media decoders are implemented and validated.


## v23–25 additions (Stages 43–45)
- Android MediaCodec/MediaMuxer AVC/HEVC + AAC native MP4 export module.
- iOS AVAssetWriter H.264/HEVC + AAC native MP4 writer and React Native bridge.
- Native AV sink adapter and `exportProjectToMp4` entry point connecting masked frame/audio orchestration to native encoders.
- Native source compilation and physical-device exports remain to be validated; see `STAGES_43_TO_45_NATIVE_MP4.md`.


## v26–28 additions (Stages 46–48)
- Stage 46: native pull-based media decoding modules: Android MediaExtractor/MediaCodec and iOS AVAssetReader; decoded RGBA video frames and PCM16 audio chunks exposed through a typed TypeScript async-iterator API.
- Stage 47: bounded-memory streaming timeline exporter; reads one source frame/audio packet at a time, trims source clips, maps timestamps, resizes frames to export dimensions, streams source audio and video to the native MP4 sink.
- Stage 48: editor export controls for profile, frame rate, bitrate, progress and cancellation; output saved in the app's CineCraftExports directory.
- Current export limitations: source clip audio only; separately imported music tracks, speed changes, transitions, effects/GPU rendering and device-level validation remain pending. See STAGES_46_TO_48_STREAMING_EXPORT.md.


## v29–31 additions (Stages 49–51)
- Stage 49: real CPU colour grades (`cinematic`, `warm`, `cool`, `monochrome`) blended through the combined animated mask stack during video export.
- Stage 50: incremental export mixing for embedded clip audio plus up to four imported audio tracks, including source trim, timeline placement, volume, mute, fades, sample-rate conversion and soft limiting.
- Stage 51: reusable RGBA output and mask-alpha buffers; resize and colour grade run in-place to reduce per-frame allocations. The bridge still uses base64; true JSI zero-copy transport remains pending.
- See `docs/STAGES_49_TO_51_MASK_AUDIO_BUFFERS.md`.


## v32–34 additions (Stages 52–54)
- Stage 52: opaque native frame handles for eligible unmasked, no-resize exports; bounded native registry avoids RGBA base64 payloads crossing JS. Not full zero-copy.
- Stage 53: masked GLES/Metal colour-grade shader kernels and backend contract; runtime GPU dispatch remains unconnected and CPU fallback remains active.
- Stage 54: adaptive export scheduling and imported-music continuity through timeline gaps and beyond the last video clip.
- See `docs/STAGES_52_TO_54_NATIVE_GPU_EXPORT.md`.


## v35–37 additions (Stages 55–57)
- Stage 55: native Android GLES2 and iOS Metal masked colour-grade renderers.
- Stage 56: streaming export selects native GPU grading when available, with CPU fallback.
- Stage 57: explicit Rec.709 SDR metadata in MP4 export settings; CPU grade offset units aligned with the GPU shader model.
- GPU readback and React Native bridge copies remain; HDR/10-bit and direct GPU-to-encoder surfaces are not included.
- See `STAGES_55_TO_57_GPU_COLOR_EXPORT.md`.


## v38–40 additions (Stages 58–60)
- Stage 58: persistent GLES context/shader program and cached Metal pipeline/queue.
- Stage 59: mask effect strength from 25% to 100%, with CPU/GPU parity.
- Stage 60: bitrate recommendations by resolution, FPS and codec plus strict export preflight validation.
- GPU readback/bridge copies and SDR 8-bit limitations remain. See `STAGES_58_TO_60_GPU_QUALITY.md`.


## v47–49 additions (Stages 67–86)
- Stages 67–68: timed mask ranges and interpolation modes with bounded transform utilities.
- Stages 69–72: exposure planning and capability-derived camera recording profile selection.
- Stages 73–74: RGB curves and lift/gamma/gain colour utilities.
- Stages 75–78: transition planning, timed text overlays and SRT subtitle serialization.
- Stages 79–80: audio compressor validation and ducking envelopes.
- Stages 81–82: proxy planning and media metadata validation.
- Stages 83–84: structured export preflight diagnostics and text reports.
- Stages 85–86: checksummed project revisions, recovery selection and delivery presets.
- These are tested foundations; UI/native integration and end-to-end output remain pending. See `STAGES_67_TO_86_PRO_WORKFLOW.md`.


## v47–49 final milestone additions (Stages 87–100)
- Stages 87–88: focus pull interpolation and anamorphic desqueeze planning.
- Stages 89–90: RGB histogram, luma waveform and BT.709 YCbCr utilities.
- Stages 91–92: forward-only time remapping and average speed analysis.
- Stages 93–94: audio fade envelopes and peak limiting.
- Stages 95–96: media relink candidate matching and validation.
- Stages 97–98: caption accessibility and WCAG contrast utilities.
- Stages 99–100: portable project package manifest and integrity/size preflight.
- These remain reusable foundations pending UI/native integration. See `STAGES_87_TO_100_CAMERA_AUDIO_DELIVERY.md`.
