# Stages 49–51 — masked grading, timeline audio mix and frame-buffer reuse

## Stage 49 — Visible masked colour effects
- Added `src/editor/maskEffects.ts` with `none`, `cinematic`, `warm`, `cool` and `monochrome` grades.
- The grade transforms exposure, contrast, saturation, temperature, tint and fade, then blends the transformed pixel through the project's combined animated mask coverage.
- The editor exposes the preset selector in the export panel. The grade is rendered into exported frames, not merely shown as mask metadata.
- Mask animation, inversion, feathering, expansion and add/subtract/intersect geometry feed the mask raster used by the effect.
- This is a CPU colour-grade effect, not a full DaVinci Resolve node graph. Blur, keying, relighting, LUT stacks and GPU effects are not included.

## Stage 50 — Embedded audio plus imported music tracks
- Added `src/editor/streamingAudioMixer.ts`, a pull-based PCM cursor/mixer.
- Export mixes audio and video incrementally in 20 ms timeline windows. Music tracks use audio-only decoder sessions, while each active clip shares a selected video/audio decoder session.
- Embedded clip audio is trimmed by clip IN/OUT and mapped to its timeline position. Imported `AudioTrack` sources use their source IN/OUT, timeline start, volume, mute and fade-in/out settings.
- Source samples are interpolated at the output sample rate. Overlapping sources are summed through a deterministic soft limiter and written as timestamped stereo PCM packets for native AAC encoding.
- Up to four unmuted imported music tracks are accepted at once, in addition to the active clip's source audio. This cap avoids opening an unbounded number of mobile audio decoders.
- Android and iOS decoder `open` methods accept `{video,audio}` selection options so audio-only music sources do not instantiate video decoders, and muted clips do not instantiate audio decoders.
- The audio mix is offline export only; live timeline playback still does not mix the independent audio tracks.

## Stage 51 — Reusable low-allocation frame pipeline
- Added `src/editor/frameWorkspace.ts`.
- A single output RGBA buffer is reused across frames. Resizing writes into that buffer, masked colour grading modifies it in place, and the mask alpha raster is reused rather than allocating new full-frame buffers on every frame.
- Mask alpha raster dimensions are capped to 1024 pixels on the longest side to bound memory; output video remains at the selected export dimensions.
- This reduces per-frame allocations and avoids separate effect-frame and composite-frame buffers. The native sink also encodes each RGBA payload once and reuses that payload across back-pressure retries.
- **This is not zero-copy transport.** The current React Native bridge still serializes frame bytes as base64 before the native encoder receives them. True JSI/TurboModule shared-buffer transport requires a separate native runtime integration and is deliberately not claimed here.

## Validation and remaining work
- Pure TypeScript strict checks and focused runtime tests cover masked pixel changes, pixels outside the mask remaining unchanged, PCM mixing, sample interpolation, frame reuse, mask-alpha reuse, export progress/session cleanup and cancellation.
- TypeScript UI syntax and Swift syntax parsing are checked separately.
- Android Gradle/Xcode builds and physical-device export tests are not claimed as passing.
- Device-specific decoder limits, orientation/rotation metadata, variable-frame-rate sources, long-form sync drift, 4K thermal performance and AAC encoder/muxer behaviour still require Android/iOS device testing.
