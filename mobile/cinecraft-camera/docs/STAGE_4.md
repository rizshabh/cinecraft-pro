# Stage 4 — Professional manual camera controls

## Added
- Manual ISO control with stepped increase/decrease UI.
- Shutter-duration control displayed as a reciprocal shutter speed.
- Manual focus position control.
- White-balance temperature control in Kelvin.
- React Native bridge method to apply controls to the selected native camera.
- Android Camera2 capture request updates for sensor ISO, exposure time, lens focus distance, and white-balance gains when hardware capabilities permit.
- iOS AVCaptureDevice configuration for custom exposure, locked lens focus, and locked white-balance gains.

## Platform notes
- Android manual ISO + shutter are applied together only when the camera advertises MANUAL_SENSOR capability. Otherwise auto exposure remains enabled. Focus and WB are independently capability-dependent.
- iOS custom exposure/focus/WB support is queried and the native API is invoked on the selected camera device.
- The iOS preview view and recording module still have separate AVCaptureSession instances; controls configure the physical AVCaptureDevice, but this architecture needs a shared session coordinator in a later integration pass.
- UI values are requested targets. The native device may clamp, quantize, reject, or ignore values based on active format and hardware.
- The current white-balance temperature-to-gains approximation on Android is a starting implementation; calibration and device-specific validation are required.
- No live readback of actual applied ISO, shutter, focus, or WB values is exposed yet.

## Physical-device validation required
1. Check each camera's advertised manual capabilities.
2. Compare displayed requested values against capture metadata or test footage.
3. Test min/max values, camera switching, recording while controls are active, and repeated control updates.
4. Verify Android cameras without MANUAL_SENSOR remain in automatic exposure.
5. Validate iOS active-format shutter limits and ensure controls remain stable while preview and recording sessions coexist.
