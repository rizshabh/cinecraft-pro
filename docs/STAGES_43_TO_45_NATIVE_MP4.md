# Stages 43–45 — Native MP4 encoding and pipeline connection

## Stage 43 — Android MediaCodec + MediaMuxer
- Added and registered `CineVideoExportModule`.
- Creates AVC (H.264) or HEVC video encoder plus AAC-LC audio encoder and an MP4 `MediaMuxer`.
- Accepts timestamped RGBA frames, converts them to YUV420 input, drains encoded output and muxes video/audio tracks.
- Accepts timestamped PCM16 packets and encodes them to AAC.
- Supports finish/cancel, output path reporting and device-dependent codec availability.
- Encoder input back-pressure is surfaced to JS for bounded retry.

## Stage 44 — iOS AVAssetWriter
- Added `CineVideoExport.swift` and `CineVideoExportBridge.m`.
- Configures H.264/HEVC video and AAC audio writer inputs.
- Converts RGBA frames into BGRA pixel buffers and appends them with supplied presentation timestamps.
- Wraps PCM16 packets as Core Media audio sample buffers and appends them to the AAC writer input.
- Supports MP4 completion and cancellation.

## Stage 45 — Native sink adapter
- Added `nativeAvExportSink.ts`, which converts RGBA and float PCM to base64 payloads, calls the native session bridge and retries temporary encoder back-pressure.
- Added `nativeMaskedExport.ts` with `exportProjectToMp4`, connecting the Stage 42 mask/audio coordinator to the native sink.
- The calling screen must supply decoded timeline frames, decoded PCM tracks and an app-writable output path (for example an app documents-directory path). This batch does not add media decoding or an export UI button.

## Important validation and limitations
- TypeScript orchestration and native bridge adapter can be checked in this workspace; Android Gradle and iOS Xcode compilation are not available here.
- Native codec behavior varies by device and OS. Validate supported dimensions, H.264/HEVC profile, AAC sample rate, YUV input-plane layout, muxer interleaving, file permissions and cancellation on physical devices.
- Android uses `COLOR_FormatYUV420Flexible` and `Image` planes when exposed by the codec; the fallback packed I420 input path may not be accepted by every vendor encoder.
- The bridge currently transfers full frames and PCM via base64. This adds large memory copies and is not appropriate for long 4K/high-frame-rate timelines. A production NLE should move to zero-copy native frame buffers/Surface or CVPixelBuffer pipelines and bounded streaming.
- The export pipeline still requires decoded source frames and decoded Float32 PCM in memory. It does not decode imported videos/audio, preserve HDR/10-bit metadata, handle orientation/rotation metadata, apply transitions/titles/LUTs, or perform background export.
- Output timestamps are supplied by the timeline coordinator. Variable-frame-rate media, non-zero timeline start times and audio resampling require further end-to-end validation.
- iOS source files must be included in the app's Xcode target. Android module is registered in `CineCameraPackage`.
- A playable MP4 is now the intended native sink output when the native code builds and the device codecs accept the requested format; no physical-device export is claimed as tested in this batch.
