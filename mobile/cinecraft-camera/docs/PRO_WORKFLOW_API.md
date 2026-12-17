# Production workflow API notes

- `videoLumaToIRE(y)` maps video-range 8-bit luma (16–235) to approximate IRE (0–100).
- `parseCubeLUT(text)` validates a standard 3D .cube LUT. It rejects 1D LUTs and unsupported directives.
- `applyCubeLUT(lut, rgb)` applies a parsed 3D LUT using trilinear interpolation.
- `trimClip`, `splitClip`, `normalizeTimeline` and `timelineDurationMs` implement non-destructive timeline math.
- `EXPORT_PROFILES` and `estimateFileBytes` support delivery planning; they do not encode files.
- `assetFromRecording` builds a metadata record from the existing native metadata inspector response.
