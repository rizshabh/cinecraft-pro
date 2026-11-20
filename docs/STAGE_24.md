# Stage 24 — Audio envelope and recording diagnostics

## Added
- Retains the latest 48 Android live peak-meter samples and renders a scrolling peak-envelope history during recording.
- Displays session maximum measured peak and the count of meter samples flagged near full scale.
- Resets the session statistics when a new recording begins.
- Saved-file inspection now labels the actual encoded audio channel count as mono/stereo/multichannel where metadata permits, and reports the encoded sample rate.
- Adds an explicit input-gain diagnostic: the current MediaRecorder/AVCaptureMovieFileOutput path does not expose a trustworthy manual preamp gain value or independent live left/right channel meters.

## Accuracy and limitations
- The graph is a history of sampled peak amplitudes, **not a decoded PCM waveform**. It cannot show waveform shape, phase, silence between peaks, or separate left/right channel activity.
- Peak history is available on Android only, using Stage 23 `MediaRecorder.maxAmplitude` estimates. iOS does not fabricate an equivalent display.
- Clip-event count means meter samples at or above the existing -1 dBFS heuristic; it is not a count of distinct clipped audio frames.
- Saved track channel count and sample rate come from container/track metadata. Stereo metadata does not prove true stereo capture or spatial separation.
- Manual microphone preamp gain is not exposed by the current native recorder pipeline; OS gain control, AGC, noise suppression and accessory behavior remain outside app control.

## Validation status
Source assertions and ZIP integrity are checked. Gradle/Xcode compilation, Android OEM meter calibration, multichannel accessory tests, actual decoded waveform comparison, and physical-device recordings remain pending.
