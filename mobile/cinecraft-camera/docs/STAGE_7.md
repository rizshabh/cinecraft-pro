# Stage 7 — Live Luma Histogram & Exposure Clipping Estimates

## Added
- Android Camera2 preview session now includes an `ImageReader` YUV_420_888 output.
- The native frame listener samples the Y (luma) plane and computes a 64-bin luminance histogram.
- Computes mean luma plus percentages of sampled pixels at or below Y=16 and at or above Y=235.
- Emits `CineCameraFrameAnalysis` events at a maximum of approximately 5 updates per second.
- The React Native camera screen renders a live histogram and numerical shadow/highlight clipping estimates.
- Analysis output is also attached to the Camera2 recording capture session where the device supports the combined output stream.

## Platform coverage
- **Android:** implemented through Camera2 `ImageReader` YUV frames. Device stream-combination limits can prevent preview + encoder + analysis from running simultaneously on some devices; session configuration may fail on constrained hardware.
- **iOS:** not implemented. The existing iOS preview and recording use separate `AVCaptureSession` instances; consolidating those sessions is a prerequisite for reliable shared frame analysis.

## Interpretation and limitations
- This is a luma-only histogram, not RGB parade or RGB histogram.
- Y values are sampled from the YUV preview stream, not RAW sensor data.
- Shadow/highlight percentages are threshold-based monitoring estimates, not a claim of true sensor clipping or a replacement for calibrated waveform scopes.
- No zebra stripes, false-colour image overlay, waveform, focus peaking, or audio meter is implemented in this stage.
- The UI displays unavailable values as dashes until native frame events arrive; it does not synthesize histogram data.

## Validation status
Not compiled or tested on physical devices in this environment. Build and test on multiple Android devices. If camera session configuration fails, reduce concurrent output demands or disable analysis on that device. Check memory and CPU use during long recordings.
