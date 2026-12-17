# CineCraft Pro — cross-platform cinema camera foundation

This is an incremental engineering codebase, not a finished professional camera product. It contains a React Native TypeScript shell, Android Camera2 preview/recording integration, iOS AVFoundation preview and recording components, capability reporting, and staged engineering notes.

## Stage status
- Stage 1: app foundation and native capability reporting.
- Stage 2: native live preview and camera selection.
- Stage 3: native MP4 recording pipeline added. See `docs/STAGE_3.md` for platform differences and validation requirements.
- Stage 4: native manual ISO, shutter, focus and white-balance controls added. See `docs/STAGE_4.md`.
- Stage 5: viewfinder composition and aspect-ratio guides added. See `docs/STAGE_5.md`.

## Current recording implementation
- Android: Camera2 preview and MediaRecorder are attached to the same capture session; H.264 video and AAC audio are written to app-private storage.
- iOS: preview, frame analysis and AVFoundation movie output now share one native `AVCaptureSession`; movie recording uses H.264 or HEVC when reported as available.
- The app requests 1080p/30 as a target; actual supported formats depend on the device.

## Not yet implemented
HDR/10-bit recording activation on Android, Log/ProRes/RAW capture, live audio meter, electronic horizon parity, advanced stabilization controls, gallery export, and comprehensive interruption/thermal handling. The editor is under active staged development; see the Complete Edition v8–10 notes for current editing and masking scope. H.264/HEVC selection and HDR capability discovery are present, but require physical-device validation.

## Setup
1. Install Node.js LTS, Android Studio, JDK 17 and Android SDK. Xcode is required for iOS builds on macOS.
2. Run `npm install`.
3. Android: `npm run android`.
4. iOS: `cd ios && pod install && cd .. && npm run ios`.
5. Test on physical devices; camera behavior cannot be validated fully in simulators.

The project has not been compiled or device-tested in this environment. Treat this as source code requiring integration and validation, not a release-ready app.


## Stage 6
Live Android sensor telemetry: ISO, exposure time, AE state and lens focus distance are read from native Camera2 capture results. See `docs/STAGE_6.md` for platform coverage and limitations.


## Stage 7
Live Android YUV luma histogram and shadow/highlight clipping estimates from ImageReader frames. See `docs/STAGE_7.md` for limitations and device compatibility notes.


## Latest increment — Stage 8

Stage 8 adds Android RGB histograms (R/G/B) and a sampled luma waveform monitor, calculated from the live YUV preview stream. See `docs/STAGE_8.md` for scope, accuracy notes and validation status. These monitoring tools are Android-only at this stage; iOS frame analysis remains pending.


## Latest increment — Stage 9

Stage 9 adds Android sampled zebra exposure warnings and edge-based focus-peaking overlays over the live preview. These are assistive heuristics rather than calibrated exposure/focus measurements. See `docs/STAGE_9.md` for details and validation caveats.


## Latest increment — Stage 10

Stage 10 adds sampled Android false-colour exposure bands plus adjustable zebra and focus-peaking thresholds. The monitoring overlays remain approximate, Android-only aids. See `docs/STAGE_10.md` for limitations and validation notes.


## Stage 11 — iOS monitoring parity

Adds iOS Y-plane frame analysis to the preview pipeline, including luma histogram, waveform, zebra, focus-edge and false-colour masks through the shared React Native event contract. See `docs/STAGE_11.md` for implementation details and limitations.


## Stage 12 — Cross-platform monitoring bridge and RGB parity

Fixes iOS frame-analysis event delivery through a dedicated `NativeEventEmitter` and adds sampled iOS RGB histograms so the shared monitoring UI receives matching histogram fields on both platforms. See `docs/STAGE_12.md`.


## Stage 13 — Recording configuration

Adds capability-aware resolution/FPS/bitrate selection and optional audio to the recording API, with Android AE frame-rate range selection and iOS active-format/frame-duration configuration. See `docs/STAGE_13.md` for limitations and validation requirements.


## Stage 14 — Recording lifecycle and recovery

Improves bounded Android recording-session startup, late-callback invalidation, recorder cleanup, iOS start acknowledgement, stop callback ordering and incomplete-file cleanup. See `docs/STAGE_14.md`. A unified preview/recording session is still pending.


## Stage 15 — Shared camera session architecture

Moves iOS preview, frame analysis and movie recording onto one shared AVFoundation session and serial configuration queue. Android recording retains preview/analysis surfaces in the recording capture request, then reconfigures back to preview-only on stop. See `docs/STAGE_15.md` for architecture boundaries and device validation requirements.


## Stage 16 — Codec intelligence and HDR capability discovery

Adds native H.264/HEVC encoder discovery, selectable H.264 or HEVC recording, encoder profile/level inventory on Android, and camera HDR/10-bit capability reporting on Android and iOS. HDR is detected but not activated for recording in this stage. See `docs/STAGE_16.md` for device-dependent limitations and validation requirements.


## Stage 17 — Dynamic-range and color-space intelligence

Adds Android Camera2 dynamic-range profile inventory (API 33+) and iOS per-format pixel-format/color-space reporting, surfaced in the camera capability panel. This remains discovery-only: HDR capture configuration, transfer-function signaling and HDR movie-file validation are not implemented. See `docs/STAGE_17.md`.


## Stage 18 — Saved recording metadata inspector

Adds a native saved-file metadata inspector on Android (`MediaExtractor`) and iOS (`AVURLAsset` / Core Media). It reports encoded track, codec, dimensions and available color tags from the actual output file, rather than assuming that camera capability reports describe the saved video. This is not HDR recording activation. See `docs/STAGE_18.md`.


## Stage 19 — Experimental HLG HDR capture request

Adds an explicit iOS HLG BT.2020 + HEVC HDR recording request when the active camera format and AVFoundation movie connection report support. The UI does not expose this option on Android; Android native code rejects HDR requests until Camera2 dynamic-range session and 10-bit encoder configuration are implemented. SDR remains the default. HDR output is experimental and requires device/file validation. See `docs/STAGE_19.md`.


## Stage 20 — HDR state rollback and saved-output validation

Hardens the experimental iOS HLG path by restoring the previous active camera format, color space and frame-duration limits after recording and after post-snapshot startup failures. The saved-file inspector now distinguishes HDR-like transfer-function tags, an HLG request that could not be verified, an SDR-consistent file with no recognized HDR tag, and a file missing a video track. BT.2020 primaries alone are not considered HDR evidence. Android HDR recording remains unsupported. See `docs/STAGE_20.md` for the device test checklist and limitations.


## Stage 21 — Advanced audio recording controls

Adds microphone enable/disable, AAC bitrate, sample-rate and mono/stereo controls to the recording UI. Android MediaRecorder and iOS AVFoundation receive the requested settings where supported. Saved audio-track metadata now includes sample rate and channel count when exposed by the file. Actual output remains device/route dependent and must be inspected. See `docs/STAGE_21.md`.


## Stage 22 — Professional audio input routing

Discover available microphone inputs, choose System Default or a supported native input, and pass the selection to the platform recorder. Android explicit routing requires API 28+; iOS uses AVFoundation audio capture inputs. See `docs/STAGE_22.md` for platform limits and validation status.


## Stage 23 — Live audio peak monitoring

Android displays a native MediaRecorder peak meter during audio-enabled recording, with estimated dBFS and clipping-risk indication. iOS explicitly reports this meter as unavailable until its AVFoundation audio path is connected. See `docs/STAGE_23.md`.


## Stage 24 — Audio envelope and recording diagnostics

Adds a bounded Android live peak-envelope history, session maximum/near-clipping statistics, and clearer saved-file channel/sample-rate diagnostics. The envelope is not a PCM waveform; manual preamp gain and independent channel meters are not exposed by the current recorder path. See `docs/STAGE_24.md`.


## Stage 25 — Focus calibration and focus-pull controls

Adds native focus capability reports, normalized focus marks, and interpolated focus-pull presets with selectable durations. Android reports Camera2 focus calibration/minimum focus distance; iOS reports normalized locked-lens support and field of view without inventing metric distance data. See `docs/STAGE_25.md`.


## Stage 26 — Lens inventory and zoom system

Adds per-camera lens/zoom discovery, Android Camera2 ratio/crop zoom, iOS AVFoundation ramped zoom, virtual multi-camera discovery, zoom presets bounded by each module's reported range, and explicit optical-vs-digital zoom caveats. See `docs/STAGE_26.md`.


## Stage 27 — Stabilization and horizon-level monitoring

Adds native EIS/OIS capability discovery and supported stabilization controls, plus live device-motion roll/pitch level monitoring on Android and iOS. iOS OIS remains hardware-managed and is not exposed as an independent toggle. See `docs/STAGE_27.md`.


## Complete Edition integration pack

See `docs/COMPLETE_EDITION.md` for the added exposure, LUT, timeline, export, media-catalog and production-planning foundations, plus a clear list of remaining native editor/render/export work and validation requirements.


## Editor workspace update

An interactive in-memory timeline decision-list editor is included. See `docs/EDITOR_WORKSPACE.md` for its capabilities and explicit boundaries. It is not yet a media playback or export renderer.


## Media import and project persistence

The editor now includes video-only library import and a versioned local timeline project store using AsyncStorage. See `docs/MEDIA_IMPORT_PERSISTENCE.md` for dependency setup and URI durability limitations.


## Complete Edition v4
Multi-project editor workspace: create, switch, rename and delete separate local edit projects. The v3 single-project timeline is migrated on first launch. See `docs/MULTI_PROJECTS.md` for storage details and validation caveats.


## Complete Edition v5
New imports are copied to app-private storage and selected clips can be previewed with native video playback. See `docs/MEDIA_STORAGE_AND_PREVIEW.md` for dependency setup and platform caveats.


## Complete Edition v6
Adds sequential timeline preview with clip IN/OUT boundaries, clip mute and playback speed. See `docs/TIMELINE_PLAYBACK.md` for limitations.


## Complete Edition v7
Adds importable independent audio-track records with volume, mute, source trim, fade-in/out metadata, and v3 project persistence. Independent audio preview/mixdown is not implemented yet. See `docs/AUDIO_TRACK_FOUNDATIONS.md`.


## Complete Edition v8–10 — editor modules and DaVinci-style masking foundations

- Stage 28 adds a timeline-clock audio scheduling model that derives play/pause, source seek and fade/volume commands for each independent audio track. The player integration and audible multi-track mix are still pending.
- Stage 29 adds non-destructive mask layers with rectangle, ellipse, polygon and brush geometry, add/subtract/intersect stack operations, inversion, feathering, expansion, opacity and rotation. The editor currently exposes basic ellipse/rectangle creation and editing.
- Stage 30 adds mask keyframes for position, scale, rotation and opacity, interpolation, and an API seam for future native tracking data. Mask layers are saved in project schema v4; schema v2/v3 projects remain readable.
- Important: this is the mask authoring/data foundation, not yet DaVinci Resolve-equivalent live roto, AI object tracking, GPU compositing or final rendered export. Those require additional native rendering and computer-vision stages.

See `docs/STAGES_8_TO_10_MASKING.md` for exact scope and validation status.


## Complete Edition v11–13 — interactive masks, tracking samples and preview

- Stage 31 adds touch-drawn ellipse/rectangle bounds, polygon paths and brush strokes over the video preview, with editable mask outlines.
- Stage 32 adds validated tracking samples, manual playhead tracking-keyframe capture and tracking coverage reporting. Automatic AI/optical-flow tracking is not included.
- Stage 33 adds a low-resolution CPU alpha raster preview of the mask stack, capped to 256×256 by default for bounded resource use.
- Important: mask overlays and alpha preview are authoring/diagnostic outputs. The app does not yet composite the alpha mask into decoded video frames or export a masked MP4.

See `docs/STAGES_11_TO_13_MASK_AUTHORING.md` for exact scope and validation.


## Complete Edition v14–16 — tracking refinement, mask edges and compositing

- Stage 34 adds sparse tracking-path resampling, shortest-angle interpolation and confidence-weighted jitter smoothing, with an editor action to smooth existing mask keyframes. This is not automatic subject detection.
- Stage 35 adds linear, smooth and gaussian feather profiles while keeping older saved masks compatible.
- Stage 36 adds actual RGBA pixel-buffer compositing of an effect frame over a base frame through mask alpha, including row-batched processing for bounded working memory.
- The RGBA compositor is not yet connected to native decoded video frames, GPU acceleration or MP4 export. Full-resolution CPU video rendering is not suitable for low-end devices.

See `docs/STAGES_14_TO_16_TRACKING_COMPOSITE.md` for scope and validation.


## Complete Edition v17–19 — native compositor bridge and render orchestration

- Stage 37 adds Android and iOS CPU RGBA compositor modules plus a typed JavaScript bridge. Base/effect/mask buffers currently cross the bridge as base64, so this is a functional still-frame/native-buffer path rather than a high-frame-rate video pipeline.
- Stage 38 adds OpenGL ES and Metal shader source assets and a conservative backend selector. GPU execution is not enabled; native capability currently reports CPU.
- Stage 39 adds a sequential masked-frame render coordinator with progress, cancellation and a pluggable output sink. A native encoder/muxer is still required to write MP4/MOV.

See `docs/STAGES_17_TO_19_NATIVE_RENDERING.md` for limitations and validation.


## Complete Edition v26–28 — native decoding and streaming MP4 export

- Stage 46 adds pull-based Android MediaExtractor/MediaCodec and iOS AVAssetReader decoders. Source video is returned as RGBA frames and audio as PCM16 chunks through a typed async-iterator bridge.
- Stage 47 adds a bounded-memory source-clip export path: decode one frame/audio packet at a time, apply source trims, map timestamps to the timeline, aspect-fill resize and stream to the native MP4 encoder. Source clip audio is passed through when not muted.
- Stage 48 adds export profile, frame-rate and bitrate controls, progress/cancellation and app-private MP4 output.
- Current limits: separately imported music tracks are not mixed into this export route; playback-rate changes, transitions, GPU/effect rendering, actual mask-driven effect rendering and physical-device verification remain pending. Native frame/audio payloads still cross the bridge as base64.

See `docs/STAGES_46_TO_48_STREAMING_EXPORT.md` for implementation details and validation status.


## Complete Edition v29–31 — masked effects, music mixing and reusable frames

- Stage 49 renders cinematic, warm, cool or monochrome colour grades through the animated combined mask stack during export. Pixels outside the mask remain unchanged.
- Stage 50 mixes embedded clip audio with up to four unmuted imported music tracks. Track trim, timeline position, volume, fades and mute are applied in 20 ms PCM windows interleaved with video export before native AAC encoding.
- Stage 51 reuses the output RGBA and mask-alpha buffers and performs resize/grade in place to reduce memory churn.
- Important: this is a low-allocation pipeline, not zero-copy. The React Native bridge still transfers frame bytes through base64. JSI/TurboModule shared-buffer transport, GPU effects, transitions, variable-speed export and live independent audio playback remain future work.

See `docs/STAGES_49_TO_51_MASK_AUDIO_BUFFERS.md`.


## Complete Edition v32–34 — native frame handoff, GPU shader kernels and export scheduling

- Stage 52 adds bounded, session-scoped opaque RGBA frame handles between native decoder and encoder. Eligible exports avoid sending RGBA base64 through JavaScript; masked/resized frames retain the fallback path. This is not full zero-copy.
- Stage 53 adds masked colour-grade GLES and Metal shader kernels plus a conservative backend contract. GPU dispatch is not yet wired, so validated CPU rendering remains active.
- Stage 54 selects shorter scheduling windows for UHD/4K exports and keeps imported music running through leading, inter-clip and trailing gaps, including audio-only tail duration.

See `docs/STAGES_52_TO_54_NATIVE_GPU_EXPORT.md`.


## Complete Edition v35–37 — GPU masked grading and Rec.709 export

- Stage 55: Android EGL/OpenGL ES 2.0 and iOS Metal masked colour-grade renderers.
- Stage 56: streaming export uses native GPU grading when available and falls back to CPU on failure.
- Stage 57: MP4 output is tagged as Rec.709 SDR (BT.709 primaries/transfer/matrix; Android limited range). The CPU fallback grade offsets use normalized RGB units.

GPU output still reads back into CPU memory and crosses the React Native bridge; it is not a zero-copy GPU encoder pipeline. HDR/10-bit export is not included. See `docs/STAGES_55_TO_57_GPU_COLOR_EXPORT.md`.


## Complete Edition v38–40 — GPU reuse and export quality

- Stage 58: persistent Android EGL/GLES context and shader program; cached iOS Metal compute pipeline and command queue.
- Stage 59: adjustable 25–100% masked effect intensity, consistent across GPU and CPU paths.
- Stage 60: resolution/FPS/codec-aware bitrate presets and export settings preflight.
- GPU readback/React Native bridge copies remain; HDR/10-bit is not included. See `docs/STAGES_58_TO_60_GPU_QUALITY.md`.

## Latest incremental work — stages 61–63
See `docs/STAGES_61_TO_63_RESOURCE_TRACKING_EXPORT.md` for native GPU resource reuse, advanced mask tracking safeguards, and export memory preflight.

## Stages 64–66
See `docs/STAGES_64_TO_66_LIFECYCLE_TRACKING_EXPORT.md` for GPU resource lifecycle, advanced tracking interpolation, and export safety.


## Stages 67–86 — professional workflow foundations
A single cumulative batch adds temporal masks, interpolation modes, camera exposure/profile planning, RGB curves and lift/gamma/gain utilities, transition planning, title/subtitle timing and SRT export, audio dynamics/ducking, proxy planning, media validation, export diagnostics, project revision checksums and delivery presets. These are TypeScript foundations with focused tests; see `docs/STAGES_67_TO_86_PRO_WORKFLOW.md` for precise integration limits.


## Stages 87–100 — final planned milestone
Focus-pull interpolation, anamorphic desqueeze planning, RGB histogram/waveform utilities, forward time-remap planning, audio fade/peak utilities, media relinking, caption accessibility and project package validation are included as tested TypeScript foundations. These are not all wired into native UI or final media rendering. See `docs/STAGES_87_TO_100_CAMERA_AUDIO_DELIVERY.md`.


## Production integration patch
The editor now includes a per-project subtitle cue editor with standalone SRT export, plus a runtime diagnostics panel for camera/decoder/encoder/GPU bridge availability. Mask edits now trigger project autosave. Android theme and React Native Gradle autolinking setup were added, along with `npm run validate:release`. See `docs/PRODUCTION_INTEGRATION_FINAL.md` for build steps and remaining blockers. The iOS Xcode project is still absent, so iOS cannot yet be built from this snapshot.


## Stage 101 (Milestone 1) — build foundation
Android Gradle wrapper, RN 0.76-correct `MainApplication`, release signing via properties, and an iOS Xcode project (`ios/CineCraftPro.xcodeproj`) now exist, and a bridge-contract audit gates TS<->native drift. **Nothing has been compiled on Android or iOS yet.** Run `npm run verify` for the static gates, then see `docs/STAGE_101_MILESTONE_1.md` for build steps, blockers and risks.
