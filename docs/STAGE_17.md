# Stage 17 — Dynamic-range and color-space intelligence

## Added
- Android API 33+ camera capability reporting now enumerates the dynamic-range profiles exposed by `CameraCharacteristics.REQUEST_AVAILABLE_DYNAMIC_RANGE_PROFILES`, including STANDARD, HLG10, HDR10 and HDR10_PLUS when reported by the device.
- iOS capture-format reporting now includes the Core Media pixel-format FourCC and the color spaces exposed by each `AVCaptureDevice.Format` (`HLG_BT2020`, `P3_D65`, `sRGB`, or an unknown future value).
- Camera-level color profile inventory is surfaced through the shared TypeScript capability contract.
- The camera screen displays active-camera dynamic-range profiles, device-reported color profiles and per-format iOS pixel/color-space metadata.

## Important boundaries
- This stage is capability discovery, not HDR recording activation. The app continues to record using its existing H.264/HEVC SDR path.
- Android dynamic-range profiles are camera-level reports. This stage does not create a Camera2 session with a selected `DynamicRangeProfile`, nor prove that a particular MediaRecorder surface, size, frame rate and analysis-stream combination is valid.
- iOS color-space and pixel-format reporting describes capture formats. It does not configure `AVCaptureConnection.isVideoHDREnabled`, output transfer-function metadata or guarantee that the movie file is HDR.
- `supports10Bit` remains a platform-reported capability proxy; it is not a bit-depth measurement of the saved file.
- Unknown platform values are preserved as `UNKNOWN` or `UNKNOWN:<value>` rather than silently mapped to a known standard.

## Validation
- Source-level assertions and ZIP integrity are checked for this increment.
- Gradle/Xcode compilation and physical-device profile/file-metadata tests have not been run in this environment.
