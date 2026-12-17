# Stage 26 — Lens inventory and zoom system

## Added
- Per-camera native lens/zoom capability query on Android and iOS.
- Android reports Camera2 maximum digital zoom, available focal lengths, whether the Camera2 zoom-ratio API is available, and physical camera IDs exposed by logical multi-camera devices.
- Android applies zoom through `CONTROL_ZOOM_RATIO` on API 30+ when the device exposes a zoom-ratio range; otherwise it applies a centered `SCALER_CROP_REGION`.
- iOS discovers wide, ultra-wide, telephoto and supported virtual dual/dual-wide/triple-camera device types; it reports the selected AVCapture device type, active-format maximum video zoom factor, and field of view.
- iOS applies zoom with AVFoundation's `ramp(toVideoZoomFactor:withRate:)` for timed transitions, or sets the factor directly for immediate changes.
- Camera UI provides 1×, 1.5×, 2×, 3×, 5× and MAX marks only when within the selected module's reported range.
- The 1× viewfinder control resets zoom. The device-module list remains the way to select a different separately exposed camera module.
- Android zoom transitions are interpolated through native requests; iOS uses the AVFoundation ramp API.

## Accuracy and platform notes
- A maximum zoom factor is not proof of optical zoom. Both APIs can report digital crop capability.
- Android's focal-length array and physical-camera-ID list describe characteristics exposed by Camera2. This stage does not open a physical camera ID independently; many are owned by a logical multi-camera device.
- iOS exposes separately discoverable wide, ultra-wide, telephoto and virtual multi-camera devices where the OS/device provides them; virtual devices may switch physical lenses automatically as zoom changes. A device's video zoom factor is not a calibrated focal-length readout.
- Android zoom is locked during recording in this stage because the active Camera2 request/session path needs device-specific validation. iOS zoom can use AVFoundation's active device ramp, but the UI conservatively disables zoom controls while recording for cross-platform consistency.
- Android smooth zoom is a sequence of short native crop/ratio updates, not a vendor optical lens motor command. iOS ramp smoothness depends on the selected device and AVFoundation.
- The UI limits presets to the selected module's reported maximum and does not claim unavailable 0.5× or optical lens positions.

## Validation status
Source-level assertions and ZIP integrity are checked. Gradle/Xcode compilation, Android API 29/30+ device coverage, logical multi-camera transitions, iOS lens handoff, zoom crop quality, frame-rate impact, stabilization interaction, and physical-device testing remain pending.
