# CineCraft Pro — Stages 8–10 (cumulative editor modules)

These three increments are added on top of Complete Edition v7.

## Stage 8 — Audio timeline synchronization planner
- Added `src/editor/audioSync.ts`.
- Converts the current timeline clock and each audio track's trim/start/fade/mute settings into per-player play/pause, seek and volume commands.
- This is a deterministic scheduling layer only. The independent audio players and audible mixing are not wired into the screen yet.

## Stage 9 — Non-destructive mask model and geometry
- Added rectangle, ellipse, polygon and brush mask data types in normalized frame coordinates.
- Supports enabled state, add/subtract/intersect stack operations, invert, feather, expansion/contraction, opacity, rotation and brush width.
- Added signed-distance and coverage sampling helpers, including ordered stack combination.
- Editor UI currently creates and edits ellipse/rectangle masks; polygon and brush geometry are available as model APIs but do not yet have drawing tools.

## Stage 10 — Mask keyframes and tracking-data seam
- Added time-based keyframes for position, scale, rotation and opacity.
- Added interpolation with shortest-path angular rotation and keyframe upsert/removal helpers.
- Added `applyTrackingSample` so future native tracking can feed tracked samples into the same keyframe model.
- The editor can keyframe the selected mask at the current playhead and adjust its position, size and rotation.
- Automatic object/face tracking, roto-brush segmentation, live mask overlay/compositing, GPU rendering and rendered export are not implemented in these stages.

## Project compatibility
- Project payload schema is now version 4 and persists mask layers alongside clips and audio track metadata.
- Existing schema v2/v3 projects continue to hydrate with empty mask arrays and retain their clips/audio tracks.

## Validation status
- Pure TypeScript modules are typechecked and runtime-tested in this increment.
- React Native screen typecheck, Android Gradle build, iOS CocoaPods/Xcode build and physical-device behavior remain unverified.
