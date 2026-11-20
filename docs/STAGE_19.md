# Stage 19 — Experimental HLG HDR capture request

## Added
- Added an explicit HDR recording toggle to the camera UI. It is available only on iOS when the selected camera reports at least one HDR-capable format that supports HLG BT.2020.
- When requested on iOS, the native recorder searches for a camera format that reports HDR support and HLG BT.2020 support, preferring the requested dimensions and frame rate and otherwise selecting a lower supported size.
- HLG capture requires HEVC. The native layer rejects H.264 + HDR rather than silently producing an SDR file.
- The iOS movie-output connection is switched to HDR only if AVFoundation reports that HDR is supported, and the request is rejected if HDR cannot be enabled.
- The previous iOS camera format and color space are restored after the recording delegate completes.
- Android explicitly rejects `hdr: true`. The existing Android Camera2/MediaRecorder session does not yet configure `OutputConfiguration.setDynamicRangeProfile` and a verified Main10 encoder pipeline, so the app must not imply Android HDR recording works.

## Safety and correctness boundaries
- SDR remains the default on both platforms.
- iOS HDR is experimental and depends on camera model, OS version, AVFoundation output support, codec support, and compatible stream combinations.
- The code requests HLG BT.2020 and HEVC but does not yet validate bit depth, mastering metadata, transfer function, or playback on a target HDR display. Use the Stage 18 saved-file metadata inspector after recording, and independently verify with MediaInfo/ffprobe and actual HDR playback.
- If any required iOS capability is unavailable, recording is rejected with an actionable error instead of silently falling back to SDR.
- Android HDR remains unavailable in this stage; use SDR recording there.

## Validation
- Targeted source assertions and ZIP integrity are checked for this increment.
- Gradle/Xcode compilation, iOS/Android physical-device recording tests, and independent HDR file validation have not been performed in this environment.
