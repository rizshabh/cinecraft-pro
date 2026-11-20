# CineCraft Pro — Stages 34–36

Cumulative additions on top of Complete Edition v11–13.

## Stage 34 — Tracking path refinement
- Added `src/editor/maskTrackingAdvanced.ts`.
- Resamples sparse tracking samples into evenly spaced temporal points.
- Interpolates position, scale, opacity, confidence and shortest-path rotation.
- Adds confidence-weighted local smoothing to reduce jitter.
- Editor exposes a smoothing action for masks with at least three keyframes.
- This refines supplied/manual tracking data; it does not detect or follow a subject automatically.

## Stage 35 — Advanced mask edge profiles
- Added backward-compatible `featherMode` (`linear`, `smooth`, `gaussian`) to mask layers.
- Mask coverage evaluation now supports the three edge profiles.
- Editor exposes feather profile selection.
- Older schema v4 masks without a feather mode continue to use the linear profile.

## Stage 36 — RGBA mask compositing primitive
- Added `src/editor/maskCompositor.ts`.
- Blends an effect RGBA frame over a base RGBA frame using mask alpha.
- Supports effect opacity, mismatched mask-preview resolution and row-batched processing.
- Provides a convenience function to rasterize mask layers and composite a frame.
- This performs actual pixel-buffer compositing. It is not yet connected to native decoded video frames, video playback, hardware/GPU acceleration or MP4 encoding.

## Low-end device considerations
- Mask rasterization remains capped by caller-selected maximum dimensions (default 256×256).
- Compositing processes rows in bounded batches and allocates one output RGBA buffer.
- Full-resolution CPU processing of long video is not recommended on low-end devices; a native/GPU path is still required for production rendering.

## Validation
- Pure TypeScript modules strict-typechecked and runtime-tested.
- Editor TSX syntax-transpiled.
- Android/iOS builds, physical-device performance and native video frame integration remain unverified.
