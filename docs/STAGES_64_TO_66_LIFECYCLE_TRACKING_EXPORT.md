# Stages 64–66 — Resource lifecycle, mask interpolation, export safety

## Stage 64 — GPU lifecycle and memory pressure
- Android GLES module releases its cached EGL context, shader program, textures and framebuffer on Android memory trim/low-memory callbacks, explicit `releaseResources`, and module invalidation.
- iOS Metal module exposes explicit resource release; it clears cached textures, pipeline and command queue.
- JavaScript bridge exposes `releaseNativeGpuMaskResources()` for an editor lifecycle owner to call.
- No automatic JS screen hook was added; the app should call the release helper when leaving a heavy edit/export session.

## Stage 65 — Mask tracking interpolation
- Added smoothstep-eased resampling with a hard sample cap.
- Added tracking-run splitting on long temporal gaps and low-confidence samples so downstream smoothing can operate on separate segments.
- These helpers only process supplied samples; no automatic object detection or optical-flow tracking is claimed.

## Stage 66 — Export reliability
- Opaque decoded frame handles are released in `finally` immediately after encoder handoff, including write failures.
- Export checks cancellation before opening the sink.
- Progress notifications are monotonic, clamped and isolated from UI callback exceptions.
- Native encoder/decoder failures still propagate and abort the output; no unsafe retry of non-idempotent frame writes is attempted.

## Validation boundaries
Static and pure-module runtime checks cover the TypeScript additions. Android Gradle/iOS Xcode builds, device memory-pressure callbacks, and native encoder stress tests remain required.
