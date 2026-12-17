# Stage 8 — RGB Histograms and Luma Waveform

## Added
- Extends the Android `ImageReader` YUV frame analyzer to sample Y, U and V planes using each plane's row and pixel stride.
- Converts sampled YUV pixels to approximate RGB using BT.601 limited-range coefficients.
- Emits separate 32-bin red, green and blue histograms alongside the existing 64-bin luma histogram.
- Builds a 32 × 24 luma waveform grid, preserving horizontal image position and luma level.
- Adds live RGB histogram and waveform panels to the React Native camera screen.
- Retains the Stage 7 mean-luma and shadow/highlight threshold estimates.

## Accuracy and performance notes
- RGB values are an approximate conversion of the YUV preview stream; they are not RAW sensor data, a color-managed measurement, or a calibrated RGB parade.
- The waveform is a sampled density display. It is not a broadcast-legal calibrated waveform.
- Analysis remains throttled to about five updates per second and uses a bounded sample grid. Device load and camera output-stream combinations can still affect performance.
- Android only. iOS frame analysis is still not connected.
- Zebra overlays, false colour, focus peaking and on-preview pixel overlays are not implemented in this stage.

## Validation status
This source archive has not been built with Gradle/Xcode or tested on physical Android/iOS devices in this environment. Validate Kotlin compilation, supported YUV stream combinations, UI frame rate, and memory/thermal behavior on target devices before relying on it.
