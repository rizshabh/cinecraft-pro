# Stage v6 — Sequential timeline playback

## Added
- Timeline playback now walks clips in order using a single native video player.
- Each clip starts at its configured IN point and advances at its OUT boundary.
- Clip mute and playback-rate values are passed to the playback engine.
- Playback progress is mapped back to the overall sequence time.
- Play, pause, and stop controls are provided.

## Playback behavior
This is sequential source playback, not a frame-accurate NLE render. Clip changes can have a small device/decoder transition gap. The player does not yet composite transitions, overlays, LUTs, titles, or independent audio tracks.

## Audio track / export status
This stage preserves each source clip's embedded audio and respects the clip mute flag. It does not add independent music/voiceover tracks or mix audio. No MP4 export encoder is implemented; export profiles remain estimates only.

## Validation
- Pure TypeScript timeline playback helpers are strict-typechecked.
- Full React Native UI typecheck, Android Gradle, iOS CocoaPods/Xcode, and physical-device playback tests remain outstanding.
