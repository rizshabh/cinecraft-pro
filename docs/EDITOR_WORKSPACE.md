# Editor Workspace Integration

This iteration adds a usable, non-destructive timeline decision-list interface:
- Add the latest native camera recording to a timeline when the native recorder reports a duration.
- Select, trim IN/OUT, split at midpoint, mute/unmute, reorder and delete timeline clips.
- Compute sequence duration and select a target delivery profile with a bitrate-based size estimate.
- Editing operations are reducer-driven and covered by a deterministic state transition model.

Important current limits:
- This iteration does not import arbitrary gallery assets.
- It does not decode/play media, render a timeline, mix audio, apply effects/transitions, or encode a finished output.
- Timeline state is in memory and is not yet persisted across app restarts.
- The export profile is planning metadata only; no output file is created.
- If the native recorder omits duration, the Add Last Recording action remains disabled rather than inventing a clip length.

Next native milestone: media-library picker + persistent project store, followed by platform export backends (AVFoundation composition/export on iOS and Media3 Transformer on Android).

## Validation performed

- Strict TypeScript compilation passed for the pure editor reducer, timeline, export-profile, LUT, exposure and recording-quality modules.
- Runtime checks passed for append, split, reorder, mute and delete operations, including sequence duration calculation.
- React Native UI typecheck, Android Gradle build, iOS Xcode build and device testing have not been run.


## Media import and persistence follow-on

The editor now opens the device video library, imports videos with reported durations and automatically restores/saves its timeline using AsyncStorage. Media bytes are not copied into private app storage and the OS URI may be scoped/temporary. See `docs/MEDIA_IMPORT_PERSISTENCE.md`.
