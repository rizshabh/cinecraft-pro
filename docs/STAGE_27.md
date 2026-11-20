# Stage 27 — Stabilization and horizon-level monitoring

## Added
- Per-camera stabilization capability inspection on Android and iOS.
- Android Camera2 reports available electronic video stabilization (EIS) and optical image stabilization (OIS) modes.
- Android applies EIS/OIS request keys to the active preview/recording capture request. Settings are retained when the Camera2 request is recreated for recording.
- iOS reports whether active AVFoundation video connections support video stabilization and applies `.standard` or `.off` through `preferredVideoStabilizationMode`.
- iOS explicitly reports independent OIS switching as unavailable through this app's current AVFoundation interface; physical lens OIS remains hardware-managed where present.
- Live horizon monitor reads the device rotation-vector sensor on Android and CoreMotion device attitude on iOS.
- The UI displays roll/pitch degrees and a level indicator when absolute roll is within 1 degree.
- Motion updates are stopped when the screen unmounts; Android also unregisters the sensor listener when the preview view detaches.

## Accuracy and platform notes
- EIS/OIS availability is camera-module and mode dependent. Android reports Camera2 capability keys; actual simultaneous operation, crop, field-of-view loss and frame-rate impact vary by device.
- iOS stabilization support is checked on active capture connections. The current path exposes standard video stabilization only; it does not promise cinematic/extended stabilization modes.
- iOS does not expose a separate OIS enable/disable control through this implementation. The UI therefore disables the OIS toggle on iOS rather than pretending it can control the lens.
- The horizon monitor is device-attitude based, not image-based horizon detection. Its roll reference follows device sensor coordinates and can differ from the apparent horizon when the phone is rotated, held at unusual orientations, or the camera is mounted independently.
- The level threshold is 1 degree and is a UI aid, not a calibrated surveying instrument.
- Stabilization controls are applied to active capture connections/requests; camera vendors may ignore, combine or constrain requested modes.

## Validation status
Source-level assertions and ZIP integrity are checked. Gradle/Xcode compilation, Camera2 OEM behavior, iOS connection support, recording-time stabilization changes, EIS/OIS interaction, motion coordinate behavior in portrait/landscape, sensor availability, battery impact and physical-device testing remain pending.
