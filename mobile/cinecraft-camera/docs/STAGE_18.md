# Stage 18 — Saved recording metadata inspector

## Added
- Android uses `MediaExtractor` to inspect the saved file's actual tracks and report MIME/codec, dimensions, frame rate, bitrate, profile/level, and available color standard/transfer/range tags.
- iOS uses `AVURLAsset` and Core Media format descriptions to report media type, natural dimensions, codec FourCC, color primaries, transfer function and YCbCr matrix.
- The React Native bridge exposes a shared `inspectRecordingMetadata(uri)` method and typed metadata contract.
- The camera screen can inspect the latest saved recording and display the actual track metadata.
- The UI only reports an HDR-like tag when recognized transfer/primaries metadata is present. It explicitly asks for playback and full metadata verification.

## Important boundaries
- This is file metadata inspection, not HDR recording activation.
- Missing color tags are reported as missing/not tagged; they are not inferred from the camera's advertised capabilities.
- Android MediaFormat color values are numeric platform codes; this stage does not map every vendor/OS value to a named transfer standard.
- An HDR-like tag alone does not prove correct HDR mastering metadata, bit depth, dynamic range, tone mapping, or playback on a target display.
- The inspector reads container/track metadata; it does not decode frames or perform image-quality analysis.

## Validation
- Source-level checks and ZIP integrity are checked for this increment.
- Gradle/Xcode builds, actual recording inspection on physical devices, and independent ffprobe/MediaInfo verification have not been run in this environment.
