# Stage v5 — App-private media imports and source preview

## Added
- New video imports are copied into the app's private documents directory using `react-native-fs`.
- Timeline clips reference the copied `file://` URI instead of relying on the picker URI after successful copy.
- The latest camera recording is copied through the same path before being added to the timeline.
- Added selected-clip single-source preview using `react-native-video`.
- Added copy failure reporting and best-effort cleanup of incomplete destination files.

## Dependencies
- `react-native-fs` `^2.20.0`
- `react-native-video` `^6.8.2`

Run `npm install`, then rebuild the native apps. For iOS, run `cd ios && pod install` after installing dependencies.

## Compatibility and limitations
- Android `content://` URI copying depends on the OS/provider permissions and must be verified on real devices. The app reports an error rather than adding a non-copied asset when copying fails.
- Existing v3 projects are migrated as timeline data; their old source URIs are not automatically recopied.
- Preview is a single selected source clip. It does not yet implement trim-aware seeking, multi-clip sequencing, audio mixing, transitions, effects, or a native export pipeline.
- App-private files are deleted when the app is uninstalled. They are not a substitute for user backups.
- This stage has not been built with Gradle/Xcode or tested on physical Android/iOS devices in this environment.
