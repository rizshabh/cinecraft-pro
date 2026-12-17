# Stage 6 — Live Camera Sensor Telemetry

## Added
- Android Camera2 capture-result callback on the live preview and recording repeating requests.
- Live values emitted to React Native through `CineCameraTelemetry`:
  - sensor ISO
  - sensor exposure time in milliseconds
  - auto-exposure state
  - lens focus distance in diopters
  - sensor timestamp
- Camera screen telemetry strip subscribes to real native capture-result events and filters by selected camera.

## Platform status
- **Android:** implemented using `TotalCaptureResult` from the active Camera2 session. The device may omit individual metadata fields; the UI displays `—` rather than inventing values.
- **iOS:** not implemented in this stage. The screen explicitly labels iOS telemetry as not wired yet. A future iOS implementation should use the same `AVCaptureSession` that owns the preview and a capture metadata/video-data callback; the current project has a separate iOS preview and recording session architecture that should be consolidated first.

## Not included yet
This is sensor metadata monitoring, not image-frame analysis. Histogram, RGB parade, waveform, zebra stripes, false colour, focus peaking and live audio meters are not implemented. They require pixel-buffer/frame processing and should not be represented by static or simulated graphics.

## Integration notes
- Event name: `CineCameraTelemetry`
- Payload fields are optional because camera hardware and capture modes differ.
- Events are generated from native capture results, not from UI slider values.
- The current preview manager emits events continuously at the camera's capture-result cadence. For production, consider throttling to approximately 5–10 UI updates per second if profiling shows bridge pressure.

## Validation status
Not compiled or tested on physical Android/iOS devices in this environment. Build and verify on devices before relying on the readings. Ensure the Android React Native bridge emits the `CineCameraTelemetry` event and that values update while previewing and recording.
