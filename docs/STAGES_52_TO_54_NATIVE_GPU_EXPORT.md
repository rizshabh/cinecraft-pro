# Stages 52–54 — native frame handoff, GPU shader kernels and export scheduling

## Stage 52 — Opaque native frame handoff
- Added native frame-handle APIs to Android `CineMediaDecodeModule` and iOS `CineMediaDecode`.
- A decoded RGBA frame can be stored in a bounded, session-scoped native registry and represented in JavaScript by an opaque handle plus its timestamp and dimensions.
- Added matching Android/iOS encoder methods that consume the native handle and feed the RGBA bytes to the native video encoder.
- The streaming exporter selects this route only when there is no active mask grade and source dimensions already match the export dimensions. Resizing and masked effects still use the existing RGBA/base64 route.
- Frame handles are single-use, capped at three pending frames and released when the decoder session closes. The encoder checks back-pressure before consuming a handle.
- This removes the large RGBA base64 payload and byte-array decoding copy across the React Native bridge on the eligible fast path.
- **Not a full zero-copy GPU pipeline:** decoder output is still converted to RGBA in native memory, and the encoder still converts RGBA to its required YUV/pixel-buffer format. JSI shared-memory textures and direct decoder-surface-to-encoder-surface remain future work.

## Stage 53 — masked GPU shader kernels
- Replaced the earlier placeholder shaders with masked colour-grade kernels:
  - Android GLES fragment shader: exposure, contrast, saturation, temperature, tint, fade, opacity and mask inversion.
  - iOS Metal compute kernel: matching grade parameters and masked blend.
- Added `src/editor/gpuMaskEffects.ts` with matching preset parameters and a conservative backend selector.
- **Runtime limitation:** the GLES/Metal source is not yet compiled or dispatched by a native render queue, and the current runtime does not advertise GPU availability. The exporter therefore continues to use the validated CPU grade path. The shader implementation is a concrete kernel source/prototype, not a claim of active GPU acceleration.

## Stage 54 — adaptive export scheduling and music continuity
- Added `src/editor/exportOptimizer.ts`. It validates dimensions and chooses 20 ms scheduling windows for standard output and 10 ms windows for UHD/4K output to keep audio work bounded.
- The exporter now includes imported music duration when determining the overall output duration.
- Imported music is mixed during leading gaps, inter-clip gaps and trailing gaps, not only while a video clip is active.
- Video and audio remain streamed in short windows; the complete project is never loaded into memory.
- The audio gap path observes cancellation and aborts the native muxer while closing decoder sessions.

## Validation and remaining work
- Strict TypeScript checks and focused runtime tests passed for native handle routing, avoiding the JS base64 frame path, masked shader parameter contracts, export window selection, and music through leading/trailing gaps.
- Editor TSX syntax and iOS Swift syntax parsing passed.
- Android Gradle and iOS Xcode builds, shader compilation, native GPU dispatch, and physical-device exports were not run.
- Native frame handoff still uses a bounded native byte-array registry, not JSI or a shared GPU texture. GPU shaders are not yet wired to the export path.
