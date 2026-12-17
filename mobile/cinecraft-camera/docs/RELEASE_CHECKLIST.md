# Release checklist
Tick only with evidence (link a CI run, log, or test report). Items needing the owner are marked 👤.

## Gate 0 — automated
- [ ] CI `verify` green (tsc, Jest, bridge audit, release checks)
- [ ] Android workflow: `assembleDebug` and `bundleRelease` succeed
- [ ] iOS workflow: simulator build succeeds
## Gate 1 — functional on devices (min: low-end Android, mid Android, flagship Android, older iPhone, modern iPhone)
- [ ] Permissions grant/deny/revoke flows
- [ ] Record 1080p30 and 4K30 for 10 min; verify duration, resolution, fps, orientation, audio sync
- [ ] Import, edit, export; verify output with ffprobe and visual review
- [ ] Mask/grade identical in preview and export
- [ ] Interruptions: call, background, low storage, thermal
## Gate 2 — release engineering
- [ ] 👤 Create upload keystore; set CINECRAFT_UPLOAD_* secrets; signed AAB
- [ ] 👤 Apple Developer team, provisioning, archive, TestFlight
- [ ] 👤 Decide ITSAppUsesNonExemptEncryption (export compliance)
- [ ] Privacy manifest reviewed against actual API use
- [ ] 👤 Publish privacy policy at a URL; Play Data Safety = no data collected (re-verify)
- [ ] 👤 Store metadata, screenshots, age rating
- [ ] 👤 Legal review of policy and licences (npm licence audit)
## Gate 3 — sign-off
- [ ] No known critical crash or data-loss defect
- [ ] Known limitations doc matches reality
