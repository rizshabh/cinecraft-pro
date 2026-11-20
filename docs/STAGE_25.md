# Stage 25 — Focus calibration and focus-pull controls

## Added
- Native per-camera focus capability inspection on Android and iOS.
- Android reports the Camera2 minimum focus distance in diopters and an approximate reciprocal distance in metres, focus-distance calibration status, and available focal lengths.
- iOS reports whether locked lens-position control is supported and the active format's field of view. It does not claim a calibrated subject-distance scale where AVFoundation does not expose one through this interface.
- Camera UI displays focus capability details and normalized focus-pull marks: Far, Landscape, Portrait, Close, and Near.
- Focus pulls interpolate through bounded intermediate lens-position requests over selectable 300 ms, 600 ms, 1 s, or 1.5 s durations.
- A failed native focus request stops the remaining ramp; camera changes and recording disable the preset controls.
- Existing manual focus step control and focus-peaking overlay remain available.

## Accuracy and platform notes
- Presets are normalized lens-control positions, not measured subject distances. Their visual result varies by lens, camera module, focus breathing, and vendor implementation.
- Android Camera2 reports focus distance in diopters; the reciprocal is an approximate closest-focus distance and is only as accurate as the reported lens calibration.
- iOS exposes a normalized `lensPosition` control for locked focus, but this stage does not derive a metric focus-distance scale.
- Focus pull is a sequence of native position updates driven by the app, not a hardware-accelerated cinematic focus motor ramp. Actual transition smoothness depends on device response and request latency.
- Multi-camera devices may expose separate lens characteristics; selecting a different camera refreshes the focus report.

## Validation status
Source-level assertions and ZIP integrity are checked. Gradle/Xcode compilation, focus calibration accuracy, lens switching, focus breathing, ramp smoothness, autofocus/manual-focus handoff, and physical-device tests remain pending.
