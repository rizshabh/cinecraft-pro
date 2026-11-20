# Feature matrix (evidence-based)

Legend — **Logic tested**: pure TypeScript covered by Jest. **Native code present**: source exists, never compiled/run. **Device verified**: none yet. Status reflects Stage 102; update only with test evidence.

| Area | Logic tested | Native code present | UI wired | Device verified | Notes |
|---|---|---|---|---|---|
| Manual camera controls | Planner tested | Android Camera2 / iOS AVFoundation | Yes | No | Options shown from device-reported capability |
| Recording H.264/HEVC + AAC | Profiles tested | Yes | Yes | No | Android HDR rejected; iOS HLG experimental |
| Histogram / waveform / zebra / peaking / false colour | Scopes tested | iOS frame analysis; Android analysis | Yes | No | |
| Audio peak meter | — | Android only | Yes | No | iOS reports unavailable |
| LUT (.cube) parse/apply | Tested | CPU/GPU kernels | Partial | No | |
| Masks (shape/brush/polygon, ops, feather) | Tested | CPU + GLES/Metal | Partial | No | Preview/export parity unverified |
| Mask tracking | Interpolation tested | — | Yes | No | **Manual keyframes only; no automatic tracking** |
| Timeline edit (trim/split/move/speed) | Reducer tested | — | Yes | No | Multi-track depth not audited |
| Undo/redo | Reducer | — | Not audited | No | |
| Transitions, titles | Data + tests | Export compositing unverified | Partial | No | |
| Subtitles / SRT export | Tested | — | Yes | No | Burn-in not verified |
| Audio mixing/limiter/fades | Tested | Streaming mixer in TS | **Not connected to playback** | No | |
| Streaming export to MP4 | Tested with mocks | Android MediaCodec / iOS AVAssetWriter | Yes | No | base64 frame transport = perf risk |
| Export queue (sequential, bounded, cancel, retry, cleanup, pre-start gate) | Tested (`exportQueue.ts`) | — | **Not wired to UI** | No | Gate hook exists; no native thermal/storage source yet |
| Export output validation (codec, display size+rotation, fps, duration, AAC rate/channels) | Tested (`outputValidation.ts`) | **No native probe yet** | **Not wired** | No | Needs real probed metadata from the written file |
| Crash reporting / structured logging | — | — | Not implemented | — | Must remain local/opt-in |
