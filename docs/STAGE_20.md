# Stage 20 — HDR state rollback and saved-output validation

## What changed

- iOS experimental HLG setup now snapshots the camera's active format, active color space, and active minimum/maximum frame durations before changing them.
- A single idempotent restoration helper restores those values after recording finishes and on the post-snapshot startup failure paths (format/color-space, microphone input, movie-output attachment, and HDR connection setup).
- The recording delegate uses the same helper, reducing duplicated cleanup logic.
- The saved-file inspector now presents one overall output check:
  - **HDR-like tags found** only when the video transfer-function metadata indicates HLG/PQ (or the Android transfer code maps to HLG/ST 2084).
  - **Not verified** when HLG was requested but the saved video track has no recognized HDR transfer tag.
  - **No HDR tag found** for an SDR request with no recognized HDR transfer tag.
  - **Incomplete** when the inspected file has no video track.
- BT.2020 primaries by themselves are deliberately not treated as proof of HDR; wide-gamut primaries can occur without an HDR transfer function.

## Important boundaries

- This is metadata-based validation, not frame decoding, mastering-display metadata inspection, visual playback validation, or proof of correct HDR rendering.
- The iOS HLG path remains experimental and unverified on hardware. A metadata tag is a useful signal, not a certification of end-to-end HDR quality.
- Android HDR recording remains explicitly unsupported; Stage 20 does not add Camera2 dynamic-range session configuration.
- SDR remains the default. H.264/HEVC and camera format combinations remain device-dependent.
- Restoration is best-effort if iOS reports that the camera has been disconnected or cannot be locked during cleanup.

## Device validation checklist

1. Build the iOS app with the project's supported Xcode/iOS SDK.
2. Record a short SDR HEVC clip; inspect it and confirm no HDR transfer tag is reported unless the encoder/container actually writes one.
3. On a device/format that reports HLG support, record a short HLG HEVC clip and inspect its transfer-function metadata.
4. Force startup failures where practical (for example, deny microphone permission or use a format that cannot attach the movie output); confirm camera preview returns to its prior format/color space.
5. After both successful and failed HDR attempts, verify the camera's frame rate and preview behavior return to their pre-recording state.
6. Confirm the file in an independent media inspector and test playback on an HDR-capable display.
7. Confirm Android rejects HDR requests and continues to record SDR normally.

No Gradle/Xcode build, physical-device capture, or independent media-player validation was run while producing this source increment.
