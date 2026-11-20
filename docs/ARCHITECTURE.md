# Architecture

```text
React Native UI (TypeScript)
        |
        +-- CameraAPI bridge
                |
        +-------+----------------+
        |                        |
 Android Kotlin              iOS Swift
 Camera2 + MediaRecorder     AVFoundation + AVCaptureMovieFileOutput
        |                        |
 Device capability report / local video files
```

Keep device-specific capability discovery in native code. Shared UI should consume capability descriptors and only render controls that are supported. Avoid hard-coded claims about maximum resolution, FPS, codec, Log, RAW, or stabilization.

## Planned modules
- `CameraSession`: lifecycle, camera selection, preview and interruption handling.
- `CapabilityRepository`: enumerated camera formats and control ranges.
- `RecordingController`: codec/container/audio configuration and safe finalization.
- `MonitoringRenderer`: zebras, peaking, histogram, waveform, false color.
- `ColorPipeline`: preview LUT and non-destructive grade metadata.
- `MediaLibrary`: indexed local assets and metadata.
- `Editor`: timeline, transforms, audio, titles and export.
