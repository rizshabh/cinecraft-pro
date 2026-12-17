# Stages 58–60 — GPU resource reuse, masked effect strength and export quality

## Stage 58 — persistent native GPU resources
- Android EGL display, GLES2 context, pbuffer surface and linked shader program are retained by the native module instead of being initialized and compiled for every video frame.
- The pbuffer is recreated only when output dimensions change. Per-frame source/mask/output textures and framebuffer are still allocated and released.
- iOS Metal compute pipeline state and command queue are compiled/created lazily once and reused for subsequent frames.
- Android renderer cleanup is scheduled when the React Native native module is invalidated.
- This removes repeated context/shader/pipeline setup. It does not yet pool all frame textures or eliminate CPU readback and bridge copies.

## Stage 59 — adjustable masked effect intensity
- Added a 0–100% mask effect strength parameter to streaming export and the native GPU bridge.
- The GPU shader multiplies mask coverage by strength; CPU fallback applies the same strength to alpha coverage.
- Editor exposes 25%, 50%, 75% and 100% intensity choices.
- Existing projects and calls default to 100%, preserving previous behaviour.

## Stage 60 — quality-aware export preflight
- Added `src/editor/exportQuality.ts` with Draft, Balanced, High and Maximum bitrate recommendations based on output dimensions, frame rate and H.264/HEVC choice.
- Recommendations are bounded to 2.5–100 Mbps and display a rough per-minute file-size estimate.
- Export preflight validates even dimensions, supported dimensions/FPS, bitrate, codec and audio format before native sessions are opened. The UI refreshes the recommended bitrate when the selected FPS changes. The platform encoder still applies its own minimum-size and hardware-specific constraints.
- Quality presets update bitrate while retaining the existing manual bitrate controls.
- These are bitrate recommendations, not guarantees of visual quality or device codec support. Codec availability remains device-specific.

## Validation and limitations
- Strict TypeScript checks, runtime tests for GPU export/fallback, effect intensity and quality validation, TSX syntax transpilation, Swift syntax parsing and archive integrity are checked for this batch.
- Android Gradle/Xcode builds, physical GPU execution and real-device encode quality/performance are not run here.
- GLES/Metal still read rendered pixels back to CPU memory and transfer RGBA through the React Native bridge. True GPU texture-to-encoder surfaces and JSI zero-copy transport remain future work.
- HDR/10-bit export is still not implemented; the current export route remains Rec.709 SDR 8-bit.
