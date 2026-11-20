# Stage 5 — Cinematography composition guides

## Implemented
- Rule-of-thirds grid with two vertical and two horizontal guide lines.
- Golden-ratio composition grid using 38.2% / 61.8% guide positions.
- Center crosshair with center mark.
- Action/title-safe frame guides.
- Aspect-ratio frame guides for 2.39:1, 1.85:1, and 4:3.
- Interactive viewfinder controls to switch or disable overlays.
- Guides are rendered as viewfinder-only overlays and do not modify the encoded video.

## Not implemented in this stage
The following require a real-time frame-analysis pipeline and are not represented by fake or decorative widgets:
- Live luminance histogram and RGB parade.
- Zebra exposure clipping warnings.
- False-color exposure map.
- Focus peaking.
- Live audio level meter.
- Sensor-based electronic horizon level.

## Validation
- Verify overlay alignment at multiple screen aspect ratios and orientations.
- Confirm guides remain viewfinder-only and do not appear in recorded output.
- Test safe-frame and cinema aspect-ratio guides on devices with different preview dimensions.
- Physical-device build and camera validation are still required.
