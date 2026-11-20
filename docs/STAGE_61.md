# Stage 61 — Native GPU texture pooling
GLES and Metal textures are reused across frames; Metal retains one dimension-set at a time. Resources are cleared on module invalidation. No zero-copy claim.
