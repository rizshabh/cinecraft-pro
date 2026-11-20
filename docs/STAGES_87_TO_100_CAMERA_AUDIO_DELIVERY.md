# Stages 87–100 — camera, scopes, retiming, audio and delivery

## Camera motion (Stages 87–88)
- Focus pull point validation against lens-reported focus limits and time interpolation.
- Anamorphic desqueeze display-dimension planning for 1.0×–2.5× squeeze factors.
- Requires native lens metadata and a connected display transform for live operation.

## Colour monitoring (Stages 89–90)
- Bounded RGB histogram and luma waveform sample utilities.
- BT.709 YCbCr conversion helper.
- These functions operate on supplied normalized RGB samples; they are not connected to the camera frame-analysis overlay or a live GPU scope view.

## Retiming (Stages 91–92)
- Forward-only source/timeline time-remap curve validation and interpolation.
- Average speed calculation from remap endpoints.
- Reverse playback and variable-frame-rate audio resampling are not implemented by this helper and are not advertised as supported.

## Audio finishing (Stages 93–94)
- Linear and equal-power fade envelopes.
- Peak measurement and hard sample ceiling limiter.
- Not connected to a final loudness-normalization or true-peak mastering pipeline.

## Media recovery (Stages 95–96)
- Relink candidate ranking by filename, file size and duration.
- Metadata mismatch warnings before replacement.
- Actual filesystem scanning, hashing and relink UI are not wired.

## Accessibility (Stages 97–98)
- Caption style validation and WCAG contrast ratio checks.
- Caption rendering and accessibility controls remain to be integrated into the title/subtitle UI.

## Portable project package (Stages 99–100)
- Versioned package manifest, safe relative-path checks, unique asset validation, checksum format validation and total-size estimate.
- ZIP creation, asset copying, import/export and cryptographic integrity are not implemented here. The current 8-character checksum fields are integrity hints, not cryptographic security.

## Validation status
- Focused test files accompany all new modules.
- New modules are checked with strict TypeScript compilation and runtime assertions where available.
- Native Android/iOS builds, device validation and complete end-to-end media pipeline tests remain required.
