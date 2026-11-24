package com.cinecraftpro

import android.content.Context
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import android.hardware.camera2.CaptureRequest
import android.hardware.camera2.params.DynamicRangeProfiles
import android.media.MediaRecorder
import android.media.MediaCodecList
import android.media.MediaFormat
import android.media.MediaExtractor
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import android.view.Surface
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.facebook.react.bridge.*

class CineCameraModule(private val ctx: ReactApplicationContext) : ReactContextBaseJavaModule(ctx), SensorEventListener {
  override fun getName() = "CineCamera"

  private val sensorManager by lazy { ctx.getSystemService(Context.SENSOR_SERVICE) as? SensorManager }
  private var activeSensor: Sensor? = null
  @Volatile private var horizonUpdatesEnabled = false
  private val rotationMatrix = FloatArray(9)
  private val orientationAngles = FloatArray(3)
  private var lastSensorEmissionTime = 0L
  private var smoothedRoll = 0.0
  private var smoothedPitch = 0.0
  private var hasFirstSensorReading = false
  // Hysteresis-debounced UI orientation: only flip quadrant when well past the threshold
  private var lastUiRotation = 0

  @ReactMethod fun getCapabilities(promise: Promise) {
    try {
      val manager = ctx.getSystemService(Context.CAMERA_SERVICE) as CameraManager
      val cameras = Arguments.createArray()
      var anyTenBit = false
      manager.cameraIdList.forEach { id ->
        val c = manager.getCameraCharacteristics(id)
        val map = Arguments.createMap()
        map.putString("id", id)
        map.putString("name", "Camera $id")
        map.putString("facing", if (c.get(CameraCharacteristics.LENS_FACING) == CameraCharacteristics.LENS_FACING_FRONT) "front" else "back")
        val formats = Arguments.createArray()
        val tenBit = Build.VERSION.SDK_INT >= 33 &&
          (c.get(CameraCharacteristics.REQUEST_AVAILABLE_CAPABILITIES)?.contains(
            CameraCharacteristics.REQUEST_AVAILABLE_CAPABILITIES_DYNAMIC_RANGE_TEN_BIT
          ) == true)
        anyTenBit = anyTenBit || tenBit
        val dynamicRangeProfiles = Arguments.createArray()
        if (Build.VERSION.SDK_INT >= 33) {
          val profiles = c.get(CameraCharacteristics.REQUEST_AVAILABLE_DYNAMIC_RANGE_PROFILES)
          profiles?.supportedProfiles?.sorted()?.forEach { profile ->
            val profileName = when (profile) {
              DynamicRangeProfiles.STANDARD -> "STANDARD"
              DynamicRangeProfiles.HLG10 -> "HLG10"
              DynamicRangeProfiles.HDR10 -> "HDR10"
              DynamicRangeProfiles.HDR10_PLUS -> "HDR10_PLUS"
              else -> "UNKNOWN:$profile"
            }
            dynamicRangeProfiles.pushString(profileName)
          }
        } else {
          dynamicRangeProfiles.pushString("STANDARD")
        }
        val fpsRanges = c.get(CameraCharacteristics.CONTROL_AE_AVAILABLE_TARGET_FPS_RANGES)?.toList().orEmpty()
        val minFps = fpsRanges.minOfOrNull { it.lower } ?: 1
        val maxFps = fpsRanges.maxOfOrNull { it.upper } ?: 30
        val streamMap = c.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP)
        val recorderSizes = streamMap?.getOutputSizes(MediaRecorder::class.java)?.toList().orEmpty()
        val surfaceSizes = streamMap?.getOutputSizes(android.graphics.SurfaceTexture::class.java)?.toList().orEmpty()
        val highSpeedSizes = runCatching { streamMap?.highSpeedVideoSizes?.toList().orEmpty() }.getOrDefault(emptyList())
        val allSizes = (recorderSizes + surfaceSizes + highSpeedSizes)
          .distinctBy { "${it.width}x${it.height}" }
          .sortedWith(compareByDescending<android.util.Size> { it.width.toLong() * it.height.toLong() }.thenByDescending { it.width })

        allSizes.forEach { size ->
          val minDurationNs = runCatching { streamMap?.getOutputMinFrameDuration(MediaRecorder::class.java, size) }.getOrNull() ?: 0L
          var sizeMaxFps = if (minDurationNs > 0) {
            (1_000_000_000.0 / minDurationNs).toInt().coerceAtLeast(minFps)
          } else {
            maxFps
          }
          val hsRanges = runCatching { streamMap?.getHighSpeedVideoFpsRangesFor(size)?.toList().orEmpty() }.getOrDefault(emptyList())
          val hsMax = hsRanges.maxOfOrNull { it.upper } ?: 0
          if (hsMax > sizeMaxFps) sizeMaxFps = hsMax
          sizeMaxFps = maxOf(sizeMaxFps, maxFps)

          val f = Arguments.createMap()
          f.putInt("width", size.width)
          f.putInt("height", size.height)
          f.putInt("minFps", minFps)
          f.putInt("maxFps", sizeMaxFps)
          f.putBoolean("supports10Bit", tenBit)
          formats.pushMap(f)
        }
        map.putArray("formats", formats)
        val caps = c.get(CameraCharacteristics.REQUEST_AVAILABLE_CAPABILITIES)?.toList() ?: emptyList()
        map.putBoolean("supportsManualExposure", caps.contains(CameraCharacteristics.REQUEST_AVAILABLE_CAPABILITIES_MANUAL_SENSOR))
        map.putBoolean("supportsManualFocus", (c.get(CameraCharacteristics.LENS_INFO_MINIMUM_FOCUS_DISTANCE) ?: 0f) > 0f)
        map.putBoolean("supportsWhiteBalanceLock", true)
        map.putBoolean("supportsFlash", c.get(CameraCharacteristics.FLASH_INFO_AVAILABLE) == true)
        map.putBoolean("supportsStabilization", true)
        // In-camera filter looks are rendered with a CONTRAST_CURVE tone map; LOG needs it too.
        val toneModes = c.get(CameraCharacteristics.TONEMAP_AVAILABLE_TONE_MAP_MODES)?.toList() ?: emptyList()
        val maxCurvePoints = c.get(CameraCharacteristics.TONEMAP_MAX_CURVE_POINTS) ?: 0
        map.putBoolean("supportsToneCurve",
          toneModes.contains(CameraCharacteristics.TONEMAP_MODE_CONTRAST_CURVE) && maxCurvePoints >= 2)
        val effects = Arguments.createArray()
        c.get(CameraCharacteristics.CONTROL_AVAILABLE_EFFECTS)?.forEach { mode ->
          when (mode) {
            CameraCharacteristics.CONTROL_EFFECT_MODE_MONO -> effects.pushString("mono")
            CameraCharacteristics.CONTROL_EFFECT_MODE_NEGATIVE -> effects.pushString("negative")
            CameraCharacteristics.CONTROL_EFFECT_MODE_SOLARIZE -> effects.pushString("solarize")
            CameraCharacteristics.CONTROL_EFFECT_MODE_SEPIA -> effects.pushString("sepia")
            CameraCharacteristics.CONTROL_EFFECT_MODE_AQUA -> effects.pushString("aqua")
          }
        }
        map.putArray("supportedEffects", effects)
        val maxDigitalZoom = c.get(CameraCharacteristics.SCALER_AVAILABLE_MAX_DIGITAL_ZOOM) ?: 1f
        if (Build.VERSION.SDK_INT >= 30) {
          val ratioRange = c.get(CameraCharacteristics.CONTROL_ZOOM_RATIO_RANGE)
          map.putDouble("minZoomFactor", (ratioRange?.lower ?: 1f).toDouble())
          map.putDouble("maxZoomFactor", (ratioRange?.upper ?: maxDigitalZoom).toDouble())
        } else {
          map.putDouble("minZoomFactor", 1.0)
          map.putDouble("maxZoomFactor", maxDigitalZoom.toDouble())
        }
        map.putBoolean("supportsHDR", tenBit)
        map.putBoolean("supports10Bit", tenBit)
        map.putArray("dynamicRangeProfiles", dynamicRangeProfiles)
        cameras.pushMap(map)
      }
      val codecInfos = MediaCodecList(MediaCodecList.ALL_CODECS).codecInfos
      val codecProfiles = Arguments.createArray()
      val supportedCodecs = mutableSetOf<String>()
      codecInfos.filter { it.isEncoder }.forEach { info ->
        info.supportedTypes.filter { it.equals(MediaFormat.MIMETYPE_VIDEO_AVC, true) ||
          it.equals(MediaFormat.MIMETYPE_VIDEO_HEVC, true) }.forEach codecLoop@ { mime ->
          val caps = runCatching { info.getCapabilitiesForType(mime) }.getOrNull() ?: return@codecLoop
          val video = caps.videoCapabilities
          val item = Arguments.createMap()
          item.putString("name", info.name)
          item.putString("mime", mime)
          if (Build.VERSION.SDK_INT >= 29) item.putBoolean("hardwareAccelerated", info.isHardwareAccelerated)
          val profiles = Arguments.createArray()
          caps.profileLevels.forEach { level ->
            profiles.pushString("profile:${level.profile}/level:${level.level}")
          }
          item.putArray("profiles", profiles)
          item.putInt("maxWidth", video.supportedWidths.upper)
          item.putInt("maxHeight", video.supportedHeights.upper)
          item.putDouble("maxFrameRate", video.supportedFrameRates.upper.toDouble())
          codecProfiles.pushMap(item)
          supportedCodecs.add(if (mime.equals(MediaFormat.MIMETYPE_VIDEO_HEVC, true)) "HEVC" else "H264")
        }
      }
      val result = Arguments.createMap()
      result.putString("platform", "android"); result.putArray("cameras", cameras)
      result.putArray("codecs", Arguments.fromList(supportedCodecs.toList().sorted()))
      result.putArray("codecProfiles", codecProfiles)
      result.putBoolean("hdrAvailable", anyTenBit)
      result.putBoolean("tenBitAvailable", anyTenBit)
      promise.resolve(result)
    } catch (e: Exception) { promise.reject("CAPABILITY_ERROR", e) }
  }



  @ReactMethod fun getFocusInfo(cameraId: String, promise: Promise) {
    try {
      val manager = ctx.getSystemService(Context.CAMERA_SERVICE) as CameraManager
      val id = cameraId.takeIf { it.isNotBlank() } ?: manager.cameraIdList.firstOrNull()
        ?: error("No camera is available.")
      val characteristics = manager.getCameraCharacteristics(id)
      val minimumDiopters = characteristics.get(CameraCharacteristics.LENS_INFO_MINIMUM_FOCUS_DISTANCE) ?: 0f
      val calibration = when (characteristics.get(CameraCharacteristics.LENS_INFO_FOCUS_DISTANCE_CALIBRATION)) {
        CameraCharacteristics.LENS_INFO_FOCUS_DISTANCE_CALIBRATION_CALIBRATED -> "CALIBRATED"
        CameraCharacteristics.LENS_INFO_FOCUS_DISTANCE_CALIBRATION_APPROXIMATE -> "APPROXIMATE"
        CameraCharacteristics.LENS_INFO_FOCUS_DISTANCE_CALIBRATION_UNCALIBRATED -> "UNCALIBRATED"
        else -> "UNKNOWN"
      }
      val result = Arguments.createMap()
      result.putString("cameraId", id)
      result.putBoolean("supported", minimumDiopters > 0f)
      result.putString("controlScale", "NORMALIZED_0_TO_1_FAR_TO_NEAR")
      if (minimumDiopters > 0f) {
        result.putDouble("minFocusDistanceDiopters", minimumDiopters.toDouble())
        result.putDouble("minFocusDistanceMeters", (1.0 / minimumDiopters).toDouble())
      }
      result.putString("focusCalibration", calibration)
      val focalLengths = Arguments.createArray()
      characteristics.get(CameraCharacteristics.LENS_INFO_AVAILABLE_FOCAL_LENGTHS)?.forEach { focalLengths.pushDouble(it.toDouble()) }
      result.putArray("focalLengthsMm", focalLengths)
      result.putString("note", if (minimumDiopters > 0f)
        "Minimum focus distance is the closest focus limit reported by Camera2; actual focus accuracy depends on lens calibration."
        else "This camera does not report a controllable minimum focus distance; manual lens focus is unavailable.")
      promise.resolve(result)
    } catch (e: Exception) { promise.reject("FOCUS_INFO_ERROR", e) }
  }


  @ReactMethod fun getLensInfo(cameraId: String, promise: Promise) {
    try {
      val manager = ctx.getSystemService(Context.CAMERA_SERVICE) as CameraManager
      val c = manager.getCameraCharacteristics(cameraId)
      val zoom = c.get(CameraCharacteristics.SCALER_AVAILABLE_MAX_DIGITAL_ZOOM) ?: 1f
      val focal = c.get(CameraCharacteristics.LENS_INFO_AVAILABLE_FOCAL_LENGTHS)
      val physicalIds = if (Build.VERSION.SDK_INT >= 28) c.physicalCameraIds.toList() else emptyList()
      val lensFacing = c.get(CameraCharacteristics.LENS_FACING)
      val lensType = when {
        physicalIds.isNotEmpty() -> "LOGICAL_MULTI_CAMERA"
        lensFacing == CameraCharacteristics.LENS_FACING_FRONT -> "FRONT_CAMERA"
        else -> "SINGLE_CAMERA_MODULE"
      }
      val result = Arguments.createMap()
      result.putString("cameraId", cameraId)
      result.putString("lensType", lensType)
      result.putDouble("minZoomFactor", 1.0)
      result.putDouble("maxZoomFactor", zoom.toDouble())
      result.putBoolean("zoomRatioSupported", Build.VERSION.SDK_INT >= 30)
      val focalLengths = Arguments.createArray()
      focal?.forEach { focalLengths.pushDouble(it.toDouble()) }
      result.putArray("focalLengthsMm", focalLengths)
      val ids = Arguments.createArray()
      physicalIds.sorted().forEach { ids.pushString(it) }
      result.putArray("physicalCameraIds", ids)
      result.putString("note", if (Build.VERSION.SDK_INT >= 30)
        "Camera2 zoom ratio control is available; the reported maximum may include digital crop and is not proof of optical zoom."
        else "Zoom uses the Camera2 crop region on this Android version; the reported maximum is digital zoom, not optical zoom.")
      promise.resolve(result)
    } catch (e: Exception) { promise.reject("LENS_INFO_ERROR", e) }
  }

  @ReactMethod fun setZoom(factor: Double, durationMs: Double, promise: Promise) {
    try {
      CineCameraPreviewManager.PreviewContainer.activePreview?.applyZoom(factor.toFloat())
        ?: throw IllegalStateException("Live camera preview is not mounted.")
      promise.resolve(true)
    } catch (e: Exception) { promise.reject("ZOOM_ERROR", e) }
  }


  @ReactMethod fun getStabilizationInfo(cameraId: String, promise: Promise) {
    try {
      val manager = ctx.getSystemService(Context.CAMERA_SERVICE) as CameraManager
      val c = manager.getCameraCharacteristics(cameraId)
      val videoModes = c.get(CameraCharacteristics.CONTROL_AVAILABLE_VIDEO_STABILIZATION_MODES)?.toList().orEmpty()
      val oisModes = c.get(CameraCharacteristics.LENS_INFO_AVAILABLE_OPTICAL_STABILIZATION)?.toList().orEmpty()
      val result = Arguments.createMap()
      result.putString("cameraId", cameraId)
      result.putBoolean("supportsVideoStabilization", videoModes.contains(CaptureRequest.CONTROL_VIDEO_STABILIZATION_MODE_ON))
      result.putBoolean("supportsOpticalStabilization", oisModes.contains(CaptureRequest.LENS_OPTICAL_STABILIZATION_MODE_ON))
      val modes = Arguments.createArray()
      if (videoModes.contains(CaptureRequest.CONTROL_VIDEO_STABILIZATION_MODE_ON)) modes.pushString("EIS")
      if (oisModes.contains(CaptureRequest.LENS_OPTICAL_STABILIZATION_MODE_ON)) modes.pushString("OIS")
      result.putArray("videoModes", modes)
      result.putString("note", "Capabilities are reported by Camera2 for this camera. Actual simultaneous EIS/OIS operation and crop/FOV impact are device-specific.")
      promise.resolve(result)
    } catch (e: Exception) { promise.reject("STABILIZATION_INFO_ERROR", e) }
  }

  @ReactMethod fun setStabilization(videoEnabled: Boolean, opticalEnabled: Boolean, promise: Promise) {
    try {
      CineCameraPreviewManager.PreviewContainer.activePreview?.applyStabilization(videoEnabled, opticalEnabled)
        ?: throw IllegalStateException("Live camera preview is not mounted.")
      promise.resolve(true)
    } catch (e: Exception) { promise.reject("STABILIZATION_ERROR", e) }
  }


  @ReactMethod fun startHorizonUpdates(promise: Promise) {
    try {
      val sm = sensorManager ?: throw IllegalStateException("SensorManager is not available on this device.")
      val sensor = sm.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR)
        ?: sm.getDefaultSensor(Sensor.TYPE_GAME_ROTATION_VECTOR)
        ?: sm.getDefaultSensor(Sensor.TYPE_GRAVITY)
        ?: sm.getDefaultSensor(Sensor.TYPE_ACCELEROMETER)
        ?: throw IllegalStateException("No motion or orientation sensor found on device.")

      if (horizonUpdatesEnabled) {
        sm.unregisterListener(this)
      }
      activeSensor = sensor
      horizonUpdatesEnabled = true
      hasFirstSensorReading = false
      lastUiRotation = 0
      sm.registerListener(this, sensor, SensorManager.SENSOR_DELAY_UI)

      // Also forward to preview container if attached
      try { CineCameraPreviewManager.PreviewContainer.activePreview?.startHorizonUpdates() } catch (_: Exception) {}

      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("MOTION_UNAVAILABLE", e)
    }
  }

  @ReactMethod fun stopHorizonUpdates(promise: Promise) {
    try {
      horizonUpdatesEnabled = false
      sensorManager?.unregisterListener(this)
      activeSensor = null
      try { CineCameraPreviewManager.PreviewContainer.activePreview?.stopHorizonUpdates() } catch (_: Exception) {}
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("MOTION_STOP_ERROR", e)
    }
  }

  override fun onSensorChanged(event: SensorEvent) {
    if (!horizonUpdatesEnabled) return
    val now = System.currentTimeMillis()
    if (now - lastSensorEmissionTime < 35) return // Rate limit ~30 FPS
    lastSensorEmissionTime = now

    val windowManager = ctx.getSystemService(Context.WINDOW_SERVICE) as? android.view.WindowManager
    @Suppress("DEPRECATION")
    val displayRotation = windowManager?.defaultDisplay?.rotation ?: Surface.ROTATION_0

    val upX: Double
    val upY: Double
    val upZ: Double

    if (event.sensor.type == Sensor.TYPE_ROTATION_VECTOR || event.sensor.type == Sensor.TYPE_GAME_ROTATION_VECTOR) {
      SensorManager.getRotationMatrixFromVector(rotationMatrix, event.values)
      // v_world_z = R[6]*dev_x + R[7]*dev_y + R[8]*dev_z.
      // World UP is [0, 0, 1]^T, so in device coordinates UP is row 2 of R: [R[6], R[7], R[8]]
      upX = rotationMatrix[6].toDouble()
      upY = rotationMatrix[7].toDouble()
      upZ = rotationMatrix[8].toDouble()
    } else if (event.sensor.type == Sensor.TYPE_GRAVITY) {
      // Gravity points down towards Earth: UP = -gravity
      upX = -event.values[0].toDouble()
      upY = -event.values[1].toDouble()
      upZ = -event.values[2].toDouble()
    } else {
      // Accelerometer when held stationary measures reaction force pointing UP
      upX = event.values[0].toDouble()
      upY = event.values[1].toDouble()
      upZ = event.values[2].toDouble()
    }

    // In the phone's screen plane (X=right, Y=up), calculate angle of the phone relative to world UP.
    // When upright, top of phone (+Y) points UP, so upX=0, upY=1 -> atan2(0, 1) = 0°.
    val screenAngle = Math.toDegrees(kotlin.math.atan2(upX, upY))
    val pitch = Math.toDegrees(kotlin.math.atan2(upZ, kotlin.math.sqrt(upX * upX + upY * upY)))

    // Determine the device physical orientation quadrant with HYSTERESIS to avoid flicker.
    // Enter a new quadrant only when angle exceeds ±60°, leave only when below ±30°.
    val uiRotation: Int
    val relativeRoll: Double

    val enterThreshold = 60.0  // must exceed this to enter landscape/inverted
    val exitThreshold  = 30.0  // must drop below this to return to portrait

    val candidateRotation = when {
      screenAngle < -(180.0 - enterThreshold) || screenAngle > (180.0 - enterThreshold) -> 180
      screenAngle < -enterThreshold -> 270
      screenAngle > enterThreshold  -> 90
      else -> 0
    }

    // Apply hysteresis: only commit to the new quadrant if it's already set,
    // OR if the angle is convincingly past the entry threshold.
    uiRotation = when {
      candidateRotation == lastUiRotation -> lastUiRotation  // stable, stay
      // Switching away from portrait (0) needs to clear enterThreshold
      lastUiRotation == 0 && kotlin.math.abs(screenAngle) > enterThreshold -> candidateRotation
      // Switching back to portrait needs to drop below exitThreshold
      candidateRotation == 0 && kotlin.math.abs(screenAngle) < exitThreshold -> 0
      // Switching between landscape quadrants: require > enterThreshold
      lastUiRotation != 0 && candidateRotation != 0 && kotlin.math.abs(kotlin.math.abs(screenAngle) - 90.0) < (90.0 - enterThreshold) -> candidateRotation
      else -> lastUiRotation  // not convinced yet, hold last
    }
    lastUiRotation = uiRotation

    relativeRoll = when (uiRotation) {
      270  -> -(screenAngle + 90.0)
      90   -> -(screenAngle - 90.0)
      180  -> -(if (screenAngle > 0) screenAngle - 180.0 else screenAngle + 180.0)
      else -> -screenAngle
    }

    val isFlat = kotlin.math.abs(pitch) > 75.0
    val targetRoll = if (isFlat) 0.0 else relativeRoll

    if (!hasFirstSensorReading) {
      smoothedRoll = targetRoll
      smoothedPitch = pitch
      hasFirstSensorReading = true
    } else {
      val alpha = 0.30
      smoothedRoll = smoothedRoll * (1.0 - alpha) + targetRoll * alpha
      smoothedPitch = smoothedPitch * (1.0 - alpha) + pitch * alpha
    }

    val displayRoll = (Math.round(smoothedRoll * 10.0) / 10.0)
    val displayPitch = (Math.round(smoothedPitch * 10.0) / 10.0)

    val payload = Arguments.createMap().apply {
      putDouble("rollDegrees", displayRoll)
      putDouble("rawRollDegrees", -screenAngle)
      putDouble("pitchDegrees", displayPitch)
      putInt("uiRotationDegrees", uiRotation)
      putBoolean("level", kotlin.math.abs(displayRoll) <= 0.8)
      putDouble("timestampMs", now.toDouble())
    }

    ctx.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
      ?.emit("CineCameraHorizon", payload)
  }

  override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {}

  override fun invalidate() {
    super.invalidate()
    try {
      horizonUpdatesEnabled = false
      sensorManager?.unregisterListener(this)
      activeSensor = null
    } catch (_: Exception) {}
  }

  @ReactMethod fun getAudioMeterSupport(promise: Promise) {
    val map = Arguments.createMap()
    map.putBoolean("available", true)
    map.putString("reason", "Peak level (MediaRecorder max amplitude, 100 ms window) is available while recording with audio enabled. It is a single mono peak, not a calibrated loudness or per-channel meter.")
    promise.resolve(map)
  }

  @ReactMethod fun getAudioInputs(promise: Promise) {
    try {
      val audioManager = ctx.getSystemService(Context.AUDIO_SERVICE) as android.media.AudioManager
      val inputs = Arguments.createArray()
      audioManager.getDevices(android.media.AudioManager.GET_DEVICES_INPUTS).forEach { device ->
        val item = Arguments.createMap()
        item.putString("id", device.id.toString())
        item.putString("name", device.productName?.toString()?.takeIf { it.isNotBlank() } ?: "Audio input ${device.id}")
        item.putString("type", when (device.type) {
          android.media.AudioDeviceInfo.TYPE_BUILTIN_MIC -> "Built-in microphone"
          android.media.AudioDeviceInfo.TYPE_WIRED_HEADSET -> "Wired headset microphone"
          android.media.AudioDeviceInfo.TYPE_USB_DEVICE, android.media.AudioDeviceInfo.TYPE_USB_HEADSET -> "USB audio"
          android.media.AudioDeviceInfo.TYPE_BLUETOOTH_SCO -> "Bluetooth headset"
          android.media.AudioDeviceInfo.TYPE_BLE_HEADSET -> "Bluetooth LE headset"
          android.media.AudioDeviceInfo.TYPE_TELEPHONY -> "Telephony"
          else -> "External / other input"
        })
        item.putBoolean("selectable", Build.VERSION.SDK_INT >= 28)
        inputs.pushMap(item)
      }
      val result = Arguments.createMap()
      result.putArray("inputs", inputs)
      result.putBoolean("explicitRoutingSupported", Build.VERSION.SDK_INT >= 28)
      result.putString("note", if (Build.VERSION.SDK_INT >= 28)
        "Input selection is requested through MediaRecorder.setPreferredDevice; Android may still override routes."
        else "This Android version lists input devices but MediaRecorder cannot select one explicitly.")
      promise.resolve(result)
    } catch (e: Exception) { promise.reject("AUDIO_INPUTS_ERROR", e) }
  }

  @ReactMethod fun startPreview(viewTag: Double, cameraId: String?, promise: Promise) {
    promise.reject("USE_PREVIEW_VIEW", "The native preview view owns the active Camera2 session.")
  }
  @ReactMethod fun stopPreview(promise: Promise) { promise.resolve(null) }

  @ReactMethod fun setManualControls(controls: ReadableMap, promise: Promise) {
    try {
      CineCameraPreviewManager.PreviewContainer.activePreview?.applyControls(controls)
        ?: throw IllegalStateException("Live camera preview is not mounted.")
      promise.resolve(true)
    } catch (e: Exception) { promise.reject("MANUAL_CONTROL_ERROR", e) }
  }

  @ReactMethod fun startRecording(options: ReadableMap?, promise: Promise) {
    try {
      if (options?.hasKey("hdr") == true && options.getBoolean("hdr")) {
        throw IllegalStateException("HDR recording is not yet implemented on Android. Disable HDR to record SDR.")
      }
      val path = CineCameraPreviewManager.PreviewContainer.activePreview?.startRecording(options)
        ?: throw IllegalStateException("Live camera preview is not mounted.")
      promise.resolve(path)
    } catch (e: Exception) { promise.reject("RECORD_START_ERROR", e) }
  }

  @ReactMethod fun capturePhoto(options: ReadableMap?, promise: Promise) {
    // Blocks while the camera thread produces the JPEG; run off the JS thread so the bridge stays responsive.
    Thread {
      try {
        val preview = CineCameraPreviewManager.PreviewContainer.activePreview
          ?: throw IllegalStateException("Live camera preview is not mounted.")
        val r = preview.capturePhoto(options)
        val map = Arguments.createMap()
        map.putString("uri", r["uri"] as String)
        map.putInt("width", r["width"] as Int)
        map.putInt("height", r["height"] as Int)
        map.putDouble("bytes", (r["bytes"] as Long).toDouble())
        map.putInt("rotationDegrees", r["rotationDegrees"] as Int)
        map.putString("format", r["format"] as String)
        (r["galleryUri"] as? String)?.let { map.putString("galleryUri", it) }
        (r["galleryError"] as? String)?.let { map.putString("galleryError", it) }
        promise.resolve(map)
      } catch (e: Exception) { promise.reject("PHOTO_CAPTURE_ERROR", e.message ?: "Photo capture failed.", e) }
    }.start()
  }

  @ReactMethod fun isPhotoCaptureSupported(promise: Promise) {
    promise.resolve(CineCameraPreviewManager.PreviewContainer.activePreview?.photoSupported == true)
  }

  @ReactMethod fun stopRecording(promise: Promise) {
    try {
      val result = CineCameraPreviewManager.PreviewContainer.activePreview?.stopRecording()
        ?: throw IllegalStateException("No active camera preview.")
      val map = Arguments.createMap()
      map.putString("uri", result["uri"] as String)
      map.putDouble("durationMs", (result["durationMs"] as Long).toDouble())
      (result["galleryUri"] as? String)?.let { map.putString("galleryUri", it) }
      (result["name"] as? String)?.let { map.putString("name", it) }
      promise.resolve(map)
    } catch (e: Exception) { promise.reject("RECORD_STOP_ERROR", e) }
  }

  @ReactMethod fun inspectRecordingMetadata(uriString: String, promise: Promise) {
    val extractor = MediaExtractor()
    try {
      val uri = Uri.parse(uriString)
      if (uri.scheme == "content") {
        extractor.setDataSource(ctx, uri, null)
      } else {
        val path = if (uri.scheme == "file") uri.path else uriString
        if (path.isNullOrBlank()) throw IllegalArgumentException("Recording URI has no readable path.")
        extractor.setDataSource(path)
      }
      val tracks = Arguments.createArray()
      for (index in 0 until extractor.trackCount) {
        val format = extractor.getTrackFormat(index)
        val track = Arguments.createMap()
        val mime = format.getString(MediaFormat.KEY_MIME)
        track.putInt("trackIndex", index)
        if (mime != null) track.putString("mime", mime)
        fun putIntIfPresent(key: String, outputKey: String = key) {
          if (format.containsKey(key)) track.putInt(outputKey, format.getInteger(key))
        }
        putIntIfPresent(MediaFormat.KEY_WIDTH, "width")
        putIntIfPresent(MediaFormat.KEY_HEIGHT, "height")
        putIntIfPresent(MediaFormat.KEY_FRAME_RATE, "frameRate")
        putIntIfPresent(MediaFormat.KEY_BIT_RATE, "bitRate")
        putIntIfPresent(MediaFormat.KEY_PROFILE, "profile")
        putIntIfPresent(MediaFormat.KEY_LEVEL, "level")
        putIntIfPresent(MediaFormat.KEY_SAMPLE_RATE, "sampleRate")
        putIntIfPresent(MediaFormat.KEY_CHANNEL_COUNT, "channelCount")
        if (Build.VERSION.SDK_INT >= 24) {
          putIntIfPresent(MediaFormat.KEY_COLOR_STANDARD, "colorStandard")
          putIntIfPresent(MediaFormat.KEY_COLOR_TRANSFER, "colorTransfer")
          putIntIfPresent(MediaFormat.KEY_COLOR_RANGE, "colorRange")
        }
        tracks.pushMap(track)
      }
      val result = Arguments.createMap()
      result.putString("uri", uriString)
      result.putArray("tracks", tracks)
      // Stage 104: container / duration / rotation / size so exports can be verified against the request.
      val retriever = MediaMetadataRetriever()
      try {
        if (uri.scheme == "content") retriever.setDataSource(ctx, uri)
        else retriever.setDataSource(if (uri.scheme == "file") uri.path else uriString)
        val mime = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_MIMETYPE)
        if (mime == "video/mp4") result.putString("container", "mp4")
        else if (mime == "video/quicktime") result.putString("container", "mov")
        else if (mime != null) result.putString("container", mime)
        retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull()?.let { result.putDouble("durationMs", it.toDouble()) }
        retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION)?.toIntOrNull()?.let { result.putInt("rotationDegrees", ((it % 360) + 360) % 360) }
      } catch (_: Exception) { /* optional fields; tracks above are still valid */ } finally { runCatching { retriever.release() } }
      if (uri.scheme == "file" || uri.scheme == null) {
        val f = java.io.File(uri.path ?: uriString)
        if (f.exists()) result.putDouble("fileBytes", f.length().toDouble())
      }
      result.putBoolean("hasVideoTrack", (0 until extractor.trackCount).any {
        extractor.getTrackFormat(it).getString(MediaFormat.KEY_MIME)?.startsWith("video/") == true
      })
      result.putBoolean("hasAudioTrack", (0 until extractor.trackCount).any {
        extractor.getTrackFormat(it).getString(MediaFormat.KEY_MIME)?.startsWith("audio/") == true
      })
      promise.resolve(result)
    } catch (e: Exception) {
      promise.reject("MEDIA_METADATA_ERROR", "Unable to inspect recording metadata: ${e.localizedMessage}", e)
    } finally {
      runCatching { extractor.release() }
    }
  }

}
