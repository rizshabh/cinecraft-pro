# Stage 3 — Native video recording engine

## Added in this stage
- Android: MediaRecorder H.264/AAC MP4 recording attached to the active Camera2 preview capture session.
- Android: requests a 1920×1080 target at 30 fps, selects a supported fallback size when that exact size is unavailable, and keeps preview output in the recording session.
- Android: local app-private Movies output, recording finalisation, elapsed-duration result, short-clip error handling, and session return to preview.
- iOS: AVFoundation AVCaptureMovieFileOutput pipeline with video and microphone inputs, automatic supported stabilization, local MP4 output, and delegate-based finalisation.
- TypeScript bridge and camera screen now invoke the native recording pipeline.

## Important platform differences and limitations
- Android's recording pipeline is connected to the currently mounted native preview view. It requires camera and microphone permissions.
- The iOS recording module currently owns a separate AVCaptureSession from the preview view. Some iPhone models may refuse simultaneous sessions or temporarily interrupt the preview. A follow-up integration should unify preview and movie output in one shared session coordinator before calling this production-ready.
- The requested resolution/frame rate is a target, not a guarantee. Device-specific supported output combinations and encoder behavior vary.
- Files are stored in app-private storage. Export/share-to-gallery is a later milestone.
- H.264/AAC is implemented as the baseline. HEVC, HDR, Log, ProRes, bitrate controls, audio source selection, and robust interruption/thermal recovery are not implemented yet.
- This stage has not been compiled against a specific Android SDK/Xcode toolchain or tested on physical phones in this environment.

## Validation checklist
1. Grant camera and microphone permissions.
2. Open live preview and record a clip of at least 3 seconds.
3. Stop and confirm the MP4 exists and plays with video and audio.
4. Test front and rear cameras, supported output sizes, orientation, and repeated start/stop cycles.
5. Test incoming calls, app backgrounding, low storage, denied microphone permission, and device thermal load.
6. On iOS, specifically validate preview/recording session contention. If it occurs, merge the preview layer and movie output into one AVFoundation session coordinator.
