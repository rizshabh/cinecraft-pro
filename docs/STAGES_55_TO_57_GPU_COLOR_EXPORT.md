# Stages 55–57 — native GPU grading and colour-managed SDR export

## Stage 55 — native GPU masked-grade renderers
- Android adds `CineGpuMaskRendererModule`, an offscreen EGL/OpenGL ES 2.0 renderer. It uploads RGBA source and low-resolution mask textures, runs a masked colour-grade fragment shader, and reads back the rendered RGBA output.
- iOS adds `CineGpuMaskRenderer`, which compiles and dispatches a Metal compute kernel against RGBA and single-channel mask textures.
- Both kernels apply exposure, contrast, saturation, temperature, tint and fade through mask coverage, with optional inversion at the native API. CPU fallback grade offsets were also corrected to use normalized RGB units, keeping its output in line with the shader model.
- The native module reports availability and backend details. Device-specific shader, texture and memory limits still apply.

## Stage 56 — GPU export integration with CPU fallback
- Added `src/editor/nativeGpuMaskRenderer.ts`, a typed bridge with strict input/output dimension checks.
- The streaming export checks native GPU availability once per export. When supported, masked grade frames are processed by GLES/Metal before they are sent to the encoder.
- If GPU initialization or a frame render fails, that export switches to the existing CPU masked-grade implementation. No frames are silently skipped.
- The export still crosses the React Native bridge using base64 RGBA buffers for the GPU pass. This is GPU computation, not zero-copy transport; large 4K frames may incur substantial copy and readback costs.

## Stage 57 — explicit Rec.709 SDR output tagging
- Export config now carries `colorSpace: 'bt709-sdr'`.
- Android MediaCodec output is tagged with BT.709 colour standard, SDR transfer and limited range on API 24+.
- iOS AVAssetWriter output settings specify BT.709 primaries, transfer function and YCbCr matrix.
- The editor labels this output as Rec.709 SDR (8-bit).
- This does not add HDR/10-bit export, wide-gamut grading, log encoding or HDR metadata. The app must not claim HDR preservation through this 8-bit RGBA export path.

## Validation and limitations
- Pure TypeScript checks, focused runtime tests and Swift syntax parsing are run for this batch.
- Android Gradle compilation, Xcode linking, GLES shader compilation on physical GPUs, Metal pipeline execution on-device, and end-to-end MP4 colour metadata inspection remain to be performed.
- GLES/Metal renderers use GPU textures but read rendered pixels back to CPU memory for the existing encoder bridge. Direct GPU texture-to-hardware-encoder surfaces and JSI shared-memory transport remain future optimisations.
