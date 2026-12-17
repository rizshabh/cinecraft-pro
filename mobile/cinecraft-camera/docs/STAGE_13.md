# Stage 13 — Recording configuration and capability-aware capture

## Added
- Recording controls in the React Native UI for camera-reported resolution choices, frame rate and video bitrate.
- Shared recording options now include `width`, `height`, `fps`, `bitrate` and `audioEnabled`.
- Android capability reporting now uses the camera's advertised AE target-FPS ranges instead of hard-coding 1–30 fps.
- Android recording selects an exact requested MediaRecorder size when available, otherwise prefers the largest size not exceeding the request and then the nearest available size.
- Android chooses a supported AE target-FPS range, clamps the requested FPS to that range, applies it to the recording capture request, and configures MediaRecorder with the selected FPS.
- Android supports configurable H.264 video bitrate and optional microphone audio.
- iOS recording now requests input-priority session configuration, selects the requested or best lower-resolution AVCaptureDevice format, applies a supported fixed frame duration, and supports configurable H.264 bitrate and optional audio.
- Native recording failures continue to reject the React Native promise rather than reporting a successful recording.

## Important limitations
- The UI choices are based on capability metadata, but Android's size and AE-FPS support are not a complete per-size/per-FPS encoder compatibility matrix. A device can still reject a stream combination or requested encoder rate.
- Android may fall back to a lower resolution or a nearby supported FPS. The current API does not yet return a complete negotiated recording profile.
- iOS chooses an available device format and frame-rate range, but the recorder's separate AVFoundation session is still not unified with the preview/analysis session. Some devices may refuse simultaneous use of the same camera.
- Bitrate is a target/encoder request, not a guarantee of constant bitrate or quality.
- Audio is enabled by default. Disabling it is supported by the native options contract but the UI currently keeps audio enabled.
- No new codecs, RAW video, ProRes, HDR, log encoding, or guaranteed 4K/60 capability are implied.

## Validation status
Source update only. No Gradle/Xcode build or physical-device test has been performed. Test each camera's advertised formats and frame rates, verify actual output metadata with MediaInfo/ffprobe, test short-recording finalization and low-storage errors, and confirm the preview recovers after stopping or failing a recording.
