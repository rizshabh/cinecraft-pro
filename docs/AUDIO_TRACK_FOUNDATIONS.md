# Stage v7 — Independent audio-track foundations

## Added
- Import audio files with the native document picker and copy them into CineCraft app-private media storage.
- Multiple independent audio track records per project.
- Per-track source trim, timeline start, volume, mute, fade-in and fade-out metadata.
- Pure validation and fade-envelope gain calculation helpers.
- Audio-track data is autosaved with each project.
- Project payload schema v3, with fallback reads for v2 project payloads so existing timelines remain available.

## Important limitations
- The editor currently stores audio track metadata; it does not yet play or mix independent audio tracks in the preview.
- Audio duration is entered by the user because document-picker metadata does not reliably expose duration on both platforms. Verify the entered duration against the source file.
- Trim and fade controls are metadata foundations; no waveform, sample-accurate editing or audio export mixdown exists yet.
- Android/iOS native builds and real-device document-picker testing are still required.
- Existing v2 project data is read as part of migration; after a successful save, it is written in v3 format.
