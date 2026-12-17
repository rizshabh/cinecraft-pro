# Stage 14 — Recording lifecycle and native recovery

## Added
- Android recording startup now waits on a bounded `CountDownLatch` for the Camera2 recording session callback instead of polling a shared boolean.
- Android recording attempts carry an incrementing attempt token. Late session callbacks are discarded when the attempt has timed out or been invalidated.
- Android reports a specific configuration/start failure, releases the recorder, deletes incomplete output, and attempts to restore the preview session after a failed start.
- Android stop/finalization failure now clears recorder/file state, closes the failed capture session, removes the incomplete file and attempts to restore preview.
- iOS recording start now resolves its React Native promise from `AVCaptureFileOutput`'s `didStartRecordingTo` delegate callback, rather than immediately after requesting recording.
- iOS stop callbacks are registered before `stopRecording()` is called, avoiding a completion-before-registration race.
- iOS recording-start and recording-write failures reject the appropriate pending promise and remove incomplete output files.
- iOS output filenames use UUIDs to avoid same-second filename collisions.
- The camera-selection UI is locked while recording or while a recording action is busy.

## Architecture status
- Android still changes from a preview capture session to a recording capture session, then recreates the preview session after recording. It is not a single persistent session.
- iOS preview/analysis and movie recording still use separate AVFoundation capture-session instances. This stage improves recording acknowledgement and cleanup but does not unify those sessions.
- A truly shared cross-platform session coordinator requires a larger ownership refactor so preview, analysis, manual controls, and movie output all attach to one native session without racing camera configuration. It is intentionally not claimed as complete here.

## Limitations
- Android's `startRecording` still waits synchronously (bounded to five seconds) for the asynchronous Camera2 callback. This avoids an indefinite wait but may occupy the React Native native-module queue during setup.
- A hardware/OS crash or process termination can still leave an incomplete private app file.
- The iOS start promise confirms AVFoundation's did-start callback, not that the resulting file is already finalized. Final file URI/duration is returned by the stop promise.
- Device-specific output stream combinations, storage exhaustion, permission revocation and thermal limits still require physical-device testing.

## Validation status
Source-level update only. ZIP integrity and targeted source sanity checks were performed. No Gradle/Xcode build, simulator test, or physical-device recording test has been performed.
