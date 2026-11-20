# Stages 61–63 — Resource reuse, tracking quality, export reliability

## Stage 61 — Native GPU texture pooling
- Android GLES retains source, mask and output textures plus framebuffer for stable frame/mask dimensions; storage is reallocated only when dimensions change.
- iOS Metal caches source/mask/output textures by dimension pair, with a single dimension-set cache to bound retained GPU memory.
- Resources are released during native module invalidation.
- Allocation reuse only: CPU uploads/readback and Base64 bridge copies remain. This is not zero-copy GPU-to-encoder rendering.

## Stage 62 — Advanced mask tracking tools
- Added bounded tracking resampling, confidence-weighted smoothing for translation, scale, opacity and shortest-path rotation, plus long-gap diagnostics.
- Resampling refuses to exceed a configurable point count.
- Operates only on supplied manual/imported/detector samples; no AI, optical-flow or object detection.

## Stage 63 — Export memory preflight and cancellation
- Estimates a conservative working set including frame buffers, masks, GPU/bridge copies and readback.
- Default budget is 384 MiB; configurations exceeding it fail before frame workspace allocation.
- Adapts scheduling window to remaining estimated memory and adds cancellation checkpoints around session setup.
- Estimates are guardrails, not exact process-memory measurements; native codec allocations and OS memory pressure remain device-dependent.

## Validation boundaries
Pure TypeScript tests and static checks should be run for planner/tracking changes. Native Android/iOS builds and physical-device stress tests are still required.
