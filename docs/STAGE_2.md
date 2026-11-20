# Stage 2 — Native live preview

## Added
- React Native native preview component.
- Android TextureView + Camera2 preview session.
- iOS AVCaptureVideoPreviewLayer backed by AVCaptureSession.
- Camera selection in the UI and third-rule overlay.
- Android runtime camera/microphone permission request.
- Capability list remains device-reported.

## Not yet complete
The recording button is deliberately not represented as working recording. The native capture-output pipeline must be integrated with the preview session on both platforms before recording can be enabled. Manual sensor controls, advanced monitoring, audio routing, editing, LUT processing, stabilization controls, and production recovery are still future stages.

## Integration notes
- Android package registers `CineCameraPreviewManager` in `CineCameraPackage`.
- iOS target must include both Swift and Objective-C bridge files, and the app Info.plist must include camera/microphone usage descriptions.
- Test on real devices. Simulator preview and camera format enumeration are not representative of physical hardware.
