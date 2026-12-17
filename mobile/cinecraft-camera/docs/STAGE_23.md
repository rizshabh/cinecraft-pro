# Stage 23 — Live audio peak monitoring

## Added
- Android reads `MediaRecorder.maxAmplitude` at approximately 10 Hz while an audio-enabled recording is active.
- Emits `CineCameraAudioMeter` with raw peak amplitude, calculated dBFS estimate, timestamp, and clipping-risk flag.
- Camera UI displays a live peak bar and dBFS readout during Android audio recording.
- Meter polling is stopped when recording stops or the preview is detached.
- iOS reports live meter support as unavailable in this stage; the UI explains this rather than showing simulated levels.

## Measurement notes
- Android `MediaRecorder.maxAmplitude` is a peak sample amplitude since the previous query, not a calibrated RMS loudness meter.
- dBFS is calculated against the API's 32767 reference and is an estimate; microphone gain, device DSP, AGC, and OEM implementation affect interpretation.
- The clipping-risk warning is a near-full-scale digital peak heuristic (>= -1 dBFS), not proof that the microphone capsule or analog input itself clipped.
- The meter is available only during an active recording, because this implementation measures the same native MediaRecorder path that writes the file. It does not provide pre-record monitoring.
- iOS live metering is not implemented yet; no placeholder animation or fabricated level is displayed.

## Validation status
Source-level assertions and ZIP integrity are checked. Gradle/Xcode builds, Android device testing across OEMs, dBFS calibration, audio route changes during recording, and physical-device recordings remain pending.
