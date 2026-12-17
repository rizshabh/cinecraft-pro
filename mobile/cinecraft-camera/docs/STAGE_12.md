# Stage 12 — Cross-platform monitoring bridge and RGB parity

## Added
- Fixed iOS frame-analysis event subscription to use `NativeEventEmitter` backed by `CineCameraAnalysisEmitter`; Android continues to use `DeviceEventEmitter`.
- Added sampled red, green and blue histograms to iOS frame analysis using the bi-planar YUV chroma plane.
- iOS now emits the same `redHistogram`, `greenHistogram` and `blueHistogram` payload fields consumed by the shared React Native UI.
- Updated the UI explanation so it no longer claims iOS analysis is unavailable.

## Technical details and limitations
- iOS RGB values are estimated from sampled YUV using a BT.601 limited-range conversion. Actual camera colour pipelines may differ.
- RGB histograms contain 32 bins per channel and are sampled at the same coarse 32×18 grid as the other monitoring tools.
- This does not add RAW processing, calibrated scopes, colour management, or log-profile interpretation.
- The event emitter fix assumes the Swift emitter and Objective-C extern module are included in the iOS app target.

## Validation status
Source-level update only. No Xcode build, Android Gradle build, simulator run, or physical-device test has been performed. Confirm iOS module registration and verify that frame-analysis listeners receive events on a real device.
