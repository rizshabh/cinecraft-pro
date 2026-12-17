# Stages 46–48 — Source decoding and streaming MP4 export

## Stage 46 — Native source media decoding
- Android `CineMediaDecodeModule` opens source URIs with `MediaExtractor`, discovers the first video/audio track and decodes using `MediaCodec`.
- Android video output is converted from decoder YUV image planes to RGBA8888; audio output is returned as PCM16.
- iOS `CineMediaDecode` uses `AVAssetReaderTrackOutput` to produce BGRA pixel buffers converted to RGBA8888 and interleaved PCM16 audio.
- `src/editor/nativeMediaDecode.ts` exposes metadata, pull-based `readVideoFrames` / `readAudioChunks` async generators and guaranteed session cleanup with `withDecodedMedia`.
- The native decoders are pull-based: JS asks for the next frame or PCM chunk, preventing an unbounded native-to-JS event queue.

## Stage 47 — Bounded-memory streaming timeline export
- `src/editor/streamingExport.ts` opens each timeline clip in sequence, merges its video-frame and audio-chunk iterators by presentation timestamp, trims source IN/OUT, maps timestamps onto the timeline, resizes video to export dimensions and streams packets to the native MP4 sink.
- Only a current decoded frame and audio chunk are held by the merge pipeline; decoded source media is not accumulated into full-project arrays.
- Source clip audio is passed through and resampled to the configured output sample rate using linear interpolation.
- Clip speed changes other than 1.0× are explicitly rejected rather than silently exported incorrectly.
- Current frame mask path rasterizes the project mask stack and calls the compositor. Since this exporter currently supplies the same decoded image as both base and effect image, masks have no visible colour/effect change until an effect renderer is connected. This is an integration seam, not a claim of a finished effect stack.

## Stage 48 — Export UI
- `EditorWorkspace` now provides export profile, frame-rate and bitrate controls, start/cancel actions, progress and output path/size feedback.
- Exports are written under the app-private `CineCraftExports` directory.
- UI calls `exportTimelineStreaming` using the current project clips and masks.

## Current limitations / validation required
- Android decoder uses the first discovered audio and video track. Some vendor decoders do not expose `Image` planes; these fail explicitly rather than returning incorrectly labelled frame bytes.
- iOS uses the first audio/video track and requests BGRA video plus 48 kHz stereo PCM16 audio.
- Physical devices and native SDKs were not available for this batch; Android Gradle and iOS Xcode builds are not claimed as passing.
- Multi-track imported music, source-audio mixing across overlapping clips, transitions, speed changes, colour effects/LUTs, actual mask-driven effect rendering, HDR/10-bit preservation, metadata rotation/orientation and GPU acceleration are not yet in this streaming export route.
- The native bridge currently transfers RGBA and PCM through base64, which adds copies and memory overhead. It is bounded by one frame/chunk at a time but is not a zero-copy 4K production architecture.
- The app must include the new iOS Swift/Objective-C bridge files in its Xcode target. Android module is registered in `CineCameraPackage`.
- Verify codec availability, dimensions, audio track behaviour, URI permissions, file permissions, frame orientation, timestamp sync, cancellation and memory usage on physical Android/iOS devices before release.
