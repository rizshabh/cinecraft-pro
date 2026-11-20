# CineCraft Pro — Stages 37–39

Cumulative additions on top of Complete Edition v14–16.

## Stage 37 — Native CPU mask compositor bridge
- Android `CineMaskCompositorModule.kt` exposes a Promise-based RGBA compositor and backend capability report.
- iOS `CineMaskCompositor.swift` exposes the matching React Native module; `CineMaskCompositorBridge.m` exports its methods.
- Android camera package registers the new module.
- Both implementations validate dimensions and buffer lengths, cap input to 16,777,216 pixels and blend base/effect RGBA buffers using one 8-bit mask-alpha sample per pixel.
- `src/editor/nativeMaskCompositor.ts` provides typed JS access and base64 buffer conversion.
- Native methods use base64 strings, which create copies and are unsuitable for high-frame-rate/full-resolution video without a zero-copy buffer bridge.

## Stage 38 — GPU backend preparation
- Added an OpenGL ES fragment shader source for Android and a Metal compute kernel source for iOS.
- Added conservative backend selection policy.
- The current native bridge reports CPU only. The shader/kernel sources are not wired to GL/Metal command queues, CVPixelBuffer or SurfaceTexture; GPU acceleration is not enabled yet.

## Stage 39 — Sequential masked-frame render coordinator
- Added `renderMaskedFrames`, a sequential render coordinator with progress callbacks, cancellation, sink finalization and abort-on-error.
- The coordinator composites supplied RGBA frame pairs through the current mask stack.
- A platform video encoder/muxer must implement `MaskFrameSink` before the result can become an MP4/MOV. No actual video file export is claimed in this stage.

## Validation and platform status
- Pure TypeScript modules are strict-typechecked and runtime-tested.
- Native Kotlin/Swift source has been added but Android Gradle and iOS Xcode/CocoaPods builds were not run in this environment.
- GPU kernels are source assets only and are not compiled or executed by the app yet.
- No decoded-video zero-copy frame callback, hardware encoder, audio muxing or finished video export is delivered in this batch.
