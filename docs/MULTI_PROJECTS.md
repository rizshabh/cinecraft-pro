# Stage v4 — Multi-project editor workspace

## Added
- Multiple independent local editing projects, each with its own timeline.
- Create, switch, rename, and delete project actions.
- Project catalog and per-project payloads stored with AsyncStorage.
- Automatic migration of the v3 single-project timeline into **My first edit** on first launch.
- Project summaries track clip counts and last-updated timestamps.

## Storage model
- Catalog: `@cinecraft/projects-v1`
- Per-project payload: `@cinecraft/project/<project-id>/v2`
- Legacy v3 key: `@cinecraft/editor-project-v1` (read for one-time migration; retained as a safety copy).

## Validation and limitations
This stage was source-authored and ZIP-checked. It has not been run through a complete React Native dependency install, Android Gradle build, iOS CocoaPods/Xcode build, or physical-device test. AsyncStorage operations and UI flows therefore require device validation. Media is still referenced by picker-provided URIs; this stage does not copy media into durable app-private storage, decode/play video, render effects, or export a finished movie. Keep original media files backed up.
