# Stage 22 — Professional audio input routing

## Added
- Native audio-input discovery on Android and iOS.
- Camera UI lists discovered microphone/audio capture devices and offers a System Default route.
- Android API 28+ applies a requested input through `MediaRecorder.setPreferredDevice`; older Android versions expose a read-only inventory and disable per-device selection.
- iOS discovers AVFoundation audio capture devices and attaches the selected audio device as the recording session input.
- Recording fails clearly if a specifically selected input disappears or cannot be attached; it does not silently pretend the requested route was used.
- Existing Stage 21 AAC bitrate, sample-rate, channel-count, and silent-video controls remain intact.

## Platform constraints
- Android preferred-device selection is a routing preference. Android, Bluetooth profiles, USB accessories, vendor audio policy, and recorder implementation can still affect the actual route.
- Android device IDs can change after accessories are disconnected/reconnected. The list is a snapshot taken during initialization, not a live hot-plug event stream.
- iOS audio-device availability and naming are controlled by AVFoundation and connected accessories. Some accessories expose multiple logical routes.
- System Default remains the recommended fallback. No guarantee is made that every accessory supports the requested sample rate or channel layout.
- This stage does not add a live audio meter or promise studio-grade external preamps.

## Validation status
Source-level checks and archive integrity are performed for this stage. Gradle/Xcode compilation, Android API-level tests, USB/Bluetooth accessory routing, unplug/replug recovery, microphone permission tests, and physical-device recordings still require testing.
