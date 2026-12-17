# Media Import and Local Project Persistence

## Included
- Device video-library selection through `react-native-image-picker`.
- Multi-select video import, with duration read from picker metadata.
- Imported video assets become timeline clips without modifying original media.
- Latest camera recording can still be added when the recorder reports a positive duration.
- Edit decision list is automatically stored locally with AsyncStorage.
- Versioned project payload (`schemaVersion: 1`) and guarded restore.
- Invalid clip entries are filtered during hydration.

## Platform setup
Install dependencies with `npm install`, then:
- iOS: run `cd ios && pod install`.
- Android: rebuild the app so React Native autolinking includes AsyncStorage and image-picker.
- Review current library permission guidance for the exact Android/iOS deployment target and SDK versions used by the app.

The picker is configured for video-only multi-selection. It does not request broad Android storage access; the OS picker mediates access. The project persists returned URIs and timeline metadata, not copies of the underlying media bytes.

## Limitations
- Scoped/temporary media URIs can become inaccessible after OS cleanup or app data reset; durable access/copy-to-app-private-storage has not yet been implemented.
- The timeline still does not decode/play the selected assets.
- Project currently stores one local edit decision list per app installation; multi-project management, rename, duplicate, backup/restore and crash-safe transactional writes remain future work.
- No native media export or render pipeline is included in this milestone.

## Source validation

- Strict TypeScript compilation passed for the pure editor reducer, timeline, export-profile, LUT, exposure and recording-quality modules.
- Runtime checks passed for project hydration, timeline normalization, trim and delete.
- React Native dependency installation, UI typecheck, Android Gradle build, iOS CocoaPods/Xcode build and physical-device picker/URI persistence tests have not been run.
