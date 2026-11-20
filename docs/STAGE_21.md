# Stage 21 — Advanced audio recording controls

## What changed

- Added camera-screen controls for microphone audio on/off (silent video is supported), AAC audio bitrate (64, 96, 128, 192 or 256 kbps), sample rate (44.1 or 48 kHz), and mono/stereo channel layout.
- Recording requests now pass audio configuration separately from video bitrate and codec.
- Android MediaRecorder applies AAC bitrate and sample rate, and applies the requested channel count on Android 10/API 29 and later. Earlier Android releases retain the recorder's platform default channel layout.
- iOS configures AAC output settings on the movie output's audio connection when one is available.
- Saved-file metadata inspection now reports audio sample rate and channel count when the container/track format exposes them.
- The camera screen displays the inspected audio track's sample rate and channel count.

## Limitations

- The current input is the device microphone. External USB/Bluetooth microphone selection, per-input routing, manual gain, audio meters, headphone monitoring, wind filtering, noise reduction, limiter/compressor, dual-system sync and multi-track recording are not implemented.
- The OS, hardware, recorder and microphone route may constrain requested audio sample rate, channel count or bitrate. The requested value is not proof that the output file uses that exact format; inspect the saved track.
- Android versions below API 29 do not receive an explicit channel-count request in this stage.
- The iOS audio output settings are applied only when AVFoundation exposes a movie-output audio connection. Actual output must be checked from the saved file.
- No Gradle/Xcode build or physical-device microphone test was run for this source increment.

## Device validation checklist

1. Record a short clip with microphone audio enabled; confirm the saved file has both video and audio tracks.
2. Test 44.1 kHz and 48 kHz, mono and stereo, and each AAC bitrate preset; inspect the actual audio track metadata.
3. Record with audio disabled; confirm the output contains no audio track and no microphone permission is requested solely for that recording.
4. Deny microphone permission and confirm audio-enabled recording fails clearly while silent video remains usable.
5. Test on an Android API 28 device/emulator and API 29+ hardware; verify the expected channel-layout fallback.
6. Test iOS with built-in and supported external microphone routes; confirm AVFoundation's selected input and resulting track metadata.
