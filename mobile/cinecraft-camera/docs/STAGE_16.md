# Stage 16 — Codec intelligence and HDR capability discovery

## Added

### Android
- Enumerates available video encoder components using `MediaCodecList`.
- Reports H.264/AVC and HEVC/H.265 encoder availability.
- Reports encoder component name, MIME type, hardware-accelerated flag where the Android API exposes it, profile/level pairs, maximum supported width/height and maximum reported frame rate.
- Reports camera `REQUEST_AVAILABLE_CAPABILITIES_DYNAMIC_RANGE_TEN_BIT` where available (Android 13 / API 33+).
- Adds explicit HEVC selection to the `MediaRecorder` recording path on Android 10+ after checking that an HEVC encoder is exposed. H.264 remains the default.

### iOS
- Reports H.264 and HEVC codec types exposed by `AVCaptureMovieFileOutput`.
- Reports per-format `isVideoHDRSupported` as HDR/10-bit capability metadata.
- Adds explicit H.264 or HEVC output settings to the AVFoundation movie output when the requested codec is available.

### React Native UI and bridge
- Adds a Video Codec selector for H.264 / HEVC based on the native capability response.
- Displays per-camera HDR/10-bit capability and device-level encoder/HDR inventory.
- Passes the selected codec through the TypeScript native bridge and recording request.

## Important boundaries
- HDR and 10-bit are discovery-only in this stage. The recording pipeline does not yet configure an HDR dynamic-range profile, transfer function, color space, metadata signaling, or HDR preview path. The UI explicitly says HDR recording is not enabled.
- Android ten-bit discovery is a camera-level Camera2 capability flag; it does not prove that a particular MediaRecorder size/FPS/encoder combination can record ten-bit HDR.
- Android encoder profile/level and maximum dimensions are component capabilities, not a validated camera + encoder + audio + analysis stream-combination matrix.
- iOS `isVideoHDRSupported` indicates format capability, not proof that the current movie-output connection will record HDR under every configuration.
- HEVC is selected only when the native encoder/output reports it. Container, codec profile, bit depth, bitrate behavior and playback compatibility need device validation.
- No ProRes, RAW, Apple Log, Android Log, Dolby Vision, HDR10, HLG configuration, or 10-bit recording activation is implemented in this stage.

## Validation status
Source-level assertions and ZIP integrity checks only. No Gradle build, Xcode build, physical-device recording, codec metadata inspection, or playback compatibility test has been performed. Validate H.264 and HEVC on multiple Android vendors and iPhone models, including low-storage failure, audio, camera switching, thermal behavior and the Stage 15 shared-session monitoring path.
