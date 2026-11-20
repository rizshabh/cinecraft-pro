# Stages 40–42 — Video export, audio mixdown and masked export orchestration

## Stage 40 — Native video export bridge contract
- Added a typed React Native bridge contract for native export capability discovery, export-session lifecycle, timestamped RGBA video frames, timestamped PCM16 audio and cancellation.
- The capability fallback explicitly reports that the platform encoder is unavailable when `CineVideoExport` is not linked.
- **Important:** Android `MediaCodec`/`MediaMuxer` and iOS `AVAssetWriter` implementations are not yet supplied or registered. The bridge is a contract, not a functioning MP4 encoder.

## Stage 41 — Audio mixdown engine
- Added decoded-PCM track mixing with source trim, timeline offset, mute, volume and fade envelopes.
- Supports mono/stereo input, converts to stereo float PCM, applies a deterministic soft limiter, and converts float samples to signed 16-bit PCM.
- Decoding audio files into PCM and AAC encoding remain platform responsibilities.

## Stage 42 — Masked audio/video export coordinator
- Added a timestamp-ordered pipeline that composites each video frame through the existing mask stack and schedules mixed audio packets on the same presentation-time clock.
- Supports progress callbacks, cooperative cancellation, sink abort on failure and a pluggable AV sink.
- The coordinator can be tested with a fake sink; a production sink must be backed by a real native encoder/muxer.

## Current limitations
- No finished MP4/MOV is created by this batch: no native `CineVideoExport` module is linked.
- The pipeline currently accepts decoded RGBA video frames and decoded Float32 PCM in memory. It does not decode source media, stream frames from the video player, or guarantee bounded memory for long/high-resolution projects.
- Base64 transfer and CPU mask compositing are not suitable for real-time 4K/high-FPS rendering.
- No AAC/HE-AAC encoder, audio resampler, color conversion, rotation metadata, HDR preservation, variable-frame-rate policy, background export, or device thermal/memory management is implemented.
- Native Android/iOS builds and physical-device export validation remain pending.
