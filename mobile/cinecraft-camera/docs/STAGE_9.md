# Stage 9 — Zebra and Focus-Peaking Assist

## Added
- Extends the existing Android YUV frame analyzer with two coarse 32 × 18 analysis masks.
- Zebra mask marks sampled pixels whose preview luma is at or above Y=230.
- Focus-peaking mask marks strong horizontal luma transitions (absolute difference of at least 36 between adjacent sampled pixels).
- Adds independent Zebra and Focus Peaking toggles.
- Renders the selected masks as translucent overlays over the camera preview while retaining the Stage 1–8 features.

## Accuracy and limitations
- These are sampled analysis overlays, not full-resolution per-pixel processing.
- Zebra uses preview Y values and a fixed threshold; it is not a configurable IRE tool and does not prove sensor clipping.
- Focus peaking is a simple horizontal luma-edge heuristic. It can highlight texture/noise and can miss edges depending on sampling, orientation, motion and focus.
- The two overlays are Android-only because iOS frame analysis is not connected.
- False colour, calibrated IRE controls, adjustable peaking sensitivity, RGB parade, and native GPU overlays are not implemented.
- The overlays are rendered by React Native above the preview and may have visible latency relative to the camera frame.

## Validation status
The archive has been integrity-checked, but the app has not been built with Gradle/Xcode or tested on physical devices in this environment. Validate Kotlin compilation, React Native type-checking, camera stream stability, overlay alignment/latency, frame rate, memory and thermal behavior on target devices before relying on these assists.
