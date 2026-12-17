# Stage 11 — iOS frame-analysis parity

## Added
- The iOS preview session now attaches an `AVCaptureVideoDataOutput` stream and analyses sampled video frames.
- Emits `CineCameraFrameAnalysis` through a dedicated `RCTEventEmitter` module at approximately 5 updates per second.
- iOS now reports a 64-bin luma histogram, a 32×24 luma waveform, mean luma, estimated shadow/highlight threshold percentages, and 32×18 zebra, focus-edge and false-colour masks.
- Zebra threshold and focus-edge sensitivity are passed from the shared React Native preview props to the iOS native view.
- Existing React Native overlays and monitoring panels consume the same event contract on both platforms.

## Important implementation notes
- Analysis uses the Y (luma) plane of bi-planar YUV video frames. It does not calculate true RGB histograms.
- False-colour bands are approximate display-luma bands, not calibrated IRE or a camera-log exposure tool.
- Highlight/shadow percentages use fixed luma thresholds; they are not RAW sensor clipping measurements.
- Focus peaking is a simple sampled edge-strength heuristic and may mark texture/noise or miss subtle focus edges.
- The monitoring grid is coarse (32×18); it is intended as an assistive guide, not a pixel-accurate overlay.
- iOS analysis runs on a dedicated serial queue and discards late frames to reduce capture back-pressure.

## Validation status
This source update has not been compiled with Xcode or tested on physical iPhones. Verify that the project target includes the new Swift and Objective-C bridge files, that the event emitter is registered by CocoaPods/React Native autolinking, and that preview + analysis remain stable across supported iPhone models. Camera stream combinations, pixel formats and frame rates vary by device.
