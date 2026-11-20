# Stage 15 — Shared native camera session and uninterrupted iOS preview

## Added
- iOS preview and recording now use the same `AVCaptureSession` owned by `CineCameraPreviewManager`.
- The frame-analysis `AVCaptureVideoDataOutput` is shared, rather than recreated by each preview view.
- Preview configuration and recording configuration use the same serial native session queue to prevent overlapping `beginConfiguration` / `commitConfiguration` operations.
- Starting a recording no longer removes all existing session inputs and outputs. The existing video input and analysis output are retained; the movie output and optional microphone input are attached to the shared session.
- Finishing a recording removes only recording-specific movie/audio components. It does not stop the shared session, so the preview and frame analysis can continue.
- The preview view no longer stops the shared session from its `deinit`; session lifetime is no longer tied to an individual React Native view instance.
- Android recording capture requests explicitly retain the preview and analysis surfaces while adding the MediaRecorder surface. On stop, Camera2 still requires session reconfiguration to detach the recorder surface and restore the preview-only session.

## Architecture status
- iOS now has one shared AVFoundation session for preview, analysis and movie recording, with serialized configuration.
- Android retains the preview surface during recording, but Camera2 session configuration is still replaced when the MediaRecorder surface is attached and again when it is removed. This is a same-camera/same-preview-surface lifecycle, not a single immutable CameraCaptureSession.
- Both platforms still require device-specific stream-combination testing. Some iOS devices may reject simultaneous movie output and video-data analysis output; Android may reject preview + analysis + encoder surface combinations.

## Limitations
- The shared iOS session is process-wide and assumes a single active CineCraft camera screen. Multi-window or multiple simultaneous camera-view support is not implemented.
- iOS recording chooses an active format on the same camera device used by preview, so preview characteristics may change when recording settings are applied.
- The iOS preview view owns the analysis delegate. The shared analysis output is intended for one active preview view at a time.
- A failed recording setup may leave the shared session with a changed active format or preset, although preview inputs/outputs are preserved.
- No guarantee is made for uninterrupted preview on every device; AVFoundation may briefly reconfigure when adding outputs.
- No Gradle/Xcode build or physical-device test has been performed.

## Validation status
Source-level refactor and targeted source assertions only. Test on supported iPhone models for preview continuity, analysis event continuity, microphone capture, recording output metadata, camera switching after stop, and cleanup after failed start/stop. Test Android preview continuity during start/stop and confirm stream-combination support.
