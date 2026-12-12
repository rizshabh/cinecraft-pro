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

class CineCameraModule(private val ctx: ReactApplicationContext) : ReactContextBaseJavaModule(ctx), SensorEventListener,
  com.facebook.react.bridge.LifecycleEventListener {
  override fun getName() = "CineCamera"

  init { ctx.addLifecycleEventListener(this) }

  // The orientation sensor only runs while the app is on screen (it kept running after the screen
  // was turned off, and resumed with a stale reading).
  override fun onHostPause() {
    runCatching { sensorManager?.unregisterListener(this) }
  }
  override fun onHostResume() {
    val sensor = activeSensor
    if (horizonUpdatesEnabled && sensor != null) {
      hasFirstSensorReading = false
      lastEmittedRotation = -1
      runCatching { sensorManager?.registerListener(this, sensor, SensorManager.SENSOR_DELAY_UI) }
    }
  }
  override fun onHostDestroy() {
    runCatching { sensorManager?.unregisterListener(this) }
  }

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
          // (Do not raise every size to the camera's top frame rate: 8K at 60 fps is not real just because 1080p is.)
          sizeMaxFps = minOf(sizeMaxFps, maxOf(maxFps, hsMax))
          val recordable = recorderSizes.any { it.width == size.width && it.height == size.height }

          val f = Arguments.createMap()
          f.putInt("width", size.width)
          f.putInt("height", size.height)
          f.putInt("minFps", minFps)
          f.putInt("maxFps", sizeMaxFps)
          f.putBoolean("supports10Bit", tenBit)
          // Can the recorder use this size, and how fast can the encoders actually encode it?
          f.putBoolean("recordable", recordable)
          if (recordable && size.width.toLong() * size.height >= 1280L * 720) {
            f.putInt("hevcMaxFps", VideoEncoders.maxFps(VideoEncoders.HEVC, size.width, size.height))
            f.putInt("h264MaxFps", VideoEncoders.maxFps(VideoEncoders.H264, size.width, size.height))
          }
          formats.pushMap(f)
        }
        map.putArray("formats", formats)
        val caps = c.get(CameraCharacteristics.REQUEST_AVAILABLE_CAPABILITIES)?.toList() ?: emptyList()
        map.putBoolean("supportsManualExposure", caps.contains(CameraCharacteristics.REQUEST_AVAILABLE_CAPABILITIES_MANUAL_SENSOR))
        map.putBoolean("supportsManualFocus", (c.get(CameraCharacteristics.LENS_INFO_MINIMUM_FOCUS_DISTANCE) ?: 0f) > 0f)
        map.putBoolean("supportsWhiteBalanceLock", true)
        map.putBoolean("supportsFlash", c.get(CameraCharacteristics.FLASH_INFO_AVAILABLE) == true)
        map.putBoolean("supportsStabilization", true)
        val toneModes = c.get(CameraCharacteristics.TONEMAP_AVAILABLE_TONE_MAP_MODES)?.toList().orEmpty()
        val maxCurvePoints = c.get(CameraCharacteristics.TONEMAP_MAX_CURVE_POINTS) ?: 0
        map.putBoolean("supportsToneCurve", toneModes.contains(CaptureRequest.TONEMAP_MODE_CONTRAST_CURVE) && maxCurvePoints >= 2)
        val effects = Arguments.createArray()
        c.get(CameraCharacteristics.CONTROL_AVAILABLE_EFFECTS)?.forEach { mode ->
          when (mode) {
            CaptureRequest.CONTROL_EFFECT_MODE_MONO -> effects.pushString("mono")
            CaptureRequest.CONTROL_EFFECT_MODE_SEPIA -> effects.pushString("sepia")
            CaptureRequest.CONTROL_EFFECT_MODE_AQUA -> effects.pushString("aqua")
            CaptureRequest.CONTROL_EFFECT_MODE_NEGATIVE -> effects.pushString("negative")
            CaptureRequest.CONTROL_EFFECT_MODE_SOLARIZE -> effects.pushString("solarize")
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
      CineCameraPreviewManager.PreviewContainer.activePreview?.applyZoom(factor.toFloat(), durationMs.toInt())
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
      lastEmittedRoll = Double.NaN
      lastEmittedRotation = -1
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

  /** null = follow the sensor; otherwise the UI / recording orientation is pinned (0 or 90/270). */
  @Volatile private var lockedRotation: Int? = null

  @ReactMethod fun setOrientationLock(mode: String, promise: Promise) {
    lockedRotation = when (mode) {
      "portrait" -> 0
      "landscape" -> if (lastUiRotation == 270) 270 else 90 // keep the side the phone is turned to
      else -> null
    }
    lastEmittedRotation = -1 // force a fresh event so the UI updates immediately
    lockedRotation?.let { CineCameraPreviewManager.PreviewContainer.activePreview?.setUiRotation(it) }
    promise.resolve(lockedRotation ?: -1)
  }

  private var lastEmittedRoll = Double.NaN
  private var lastYaw = 0.0
  private var lastEmittedYaw = Double.NaN
  private var lastEmittedPitch = Double.NaN
  private var lastEmittedRotation = -1

  override fun onSensorChanged(event: SensorEvent) {
    if (!horizonUpdatesEnabled) return
    val now = System.currentTimeMillis()
    if (now - lastSensorEmissionTime < 50) return // ~20 Hz is plenty for a level; keeps the JS thread free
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
      // Camera heading (for pan-speed coaching): the lens looks along device -Z; take its
      // horizontal direction in world coordinates.
      val fx = -rotationMatrix[2].toDouble(); val fy = -rotationMatrix[5].toDouble()
      if (fx * fx + fy * fy > 0.04) lastYaw = Math.toDegrees(kotlin.math.atan2(fx, fy))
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
    var uiRotation: Int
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
    lockedRotation?.let { uiRotation = it }
    lastUiRotation = uiRotation
    // Single source of truth for device orientation (recording orientation tag uses it too).
    CineCameraPreviewManager.PreviewContainer.activePreview?.setUiRotation(uiRotation)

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

    // Skip the bridge round-trip entirely when nothing visible changed (phone held still).
    val displayYaw = Math.round(lastYaw * 2.0) / 2.0
    if (displayRoll == lastEmittedRoll && displayPitch == lastEmittedPitch && uiRotation == lastEmittedRotation &&
      displayYaw == lastEmittedYaw) return
    lastEmittedYaw = displayYaw
    lastEmittedRoll = displayRoll
    lastEmittedPitch = displayPitch
    lastEmittedRotation = uiRotation

    val payload = Arguments.createMap().apply {
      putDouble("rollDegrees", displayRoll)
      putDouble("rawRollDegrees", -screenAngle)
      putDouble("pitchDegrees", displayPitch)
      putDouble("yawDegrees", displayYaw)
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
    // Blocks up to 3 s while the session is configured; run off the bridge thread so other calls don't queue up.
    Thread { startRecordingBlocking(options, promise) }.start()
  }

  private fun startRecordingBlocking(options: ReadableMap?, promise: Promise) {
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
    // Finalising + copying the clip into the gallery can take seconds for 4K; never block the bridge on it.
    Thread { stopRecordingBlocking(promise) }.start()
  }

  private fun stopRecordingBlocking(promise: Promise) {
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

  /**
   * Live look thumbnails: grabs what the viewfinder shows right now (stock colour) and renders it
   * through every look's exact tone curves (+ B&W / sepia), so each thumbnail is your real scene.
   * payload = {neutral:{r,g,b}, looks:[{id, r,g,b, effect}]}; curves are flat [linearIn, out, …] arrays.
   */
  @ReactMethod fun renderLookThumbnails(payload: ReadableMap, promise: Promise) {
    Thread {
      try {
        val preview = CineCameraPreviewManager.PreviewContainer.activePreview
          ?: throw IllegalStateException("Live camera preview is not mounted.")
        val src = preview.grabPreviewBitmap(120) ?: throw IllegalStateException("Preview frame not available yet.")
        // centre square crop, 112 px
        val side = minOf(src.width, src.height)
        val sq = android.graphics.Bitmap.createBitmap(src, (src.width - side) / 2, (src.height - side) / 2, side, side)
        val base = android.graphics.Bitmap.createScaledBitmap(sq, 112, 112, true)
        val n = base.width * base.height
        val px = IntArray(n); base.getPixels(px, 0, base.width, 0, 0, base.width, base.height)

        fun curve(m: ReadableMap?, key: String): FloatArray? {
          val a = m?.getArray(key) ?: return null
          return FloatArray(a.size()) { a.getDouble(it).toFloat() }
        }
        fun interp(c: FloatArray, x: Float): Float {
          val cnt = c.size / 2
          if (x <= c[0]) return c[1]
          for (i in 1 until cnt) {
            val x1 = c[i * 2]
            if (x <= x1) {
              val x0 = c[(i - 1) * 2]; val y0 = c[(i - 1) * 2 + 1]; val y1 = c[i * 2 + 1]
              return if (x1 > x0) y0 + (y1 - y0) * (x - x0) / (x1 - x0) else y1
            }
          }
          return c[c.size - 1]
        }
        fun decode(v: Float) = if (v <= 0.04045f) v / 12.92f else Math.pow(((v + 0.055f) / 1.055f).toDouble(), 2.4).toFloat()

        val neutral = payload.getMap("neutral")
        val nR = curve(neutral, "r"); val nG = curve(neutral, "g"); val nB = curve(neutral, "b")
        val dir = java.io.File(ctx.cacheDir, "looks").apply { mkdirs() }
        dir.listFiles()?.forEach { it.delete() }
        val stamp = System.currentTimeMillis()
        val looks = payload.getArray("looks") ?: throw IllegalArgumentException("looks missing")
        val result = Arguments.createMap()
        val out = IntArray(n)
        for (i in 0 until looks.size()) {
          val look = looks.getMap(i) ?: continue
          val id = look.getString("id") ?: continue
          val effect = if (look.hasKey("effect")) look.getString("effect") else null
          val cR = curve(look, "r"); val cG = curve(look, "g"); val cB = curve(look, "b")
          // 256-entry LUT per channel: displayed value -> graded value (delta vs. the neutral curve)
          val lut = Array(3) { IntArray(256) }
          val curves = arrayOf(cR, cG, cB); val neutrals = arrayOf(nR, nG, nB)
          for (ch in 0 until 3) for (v in 0 until 256) {
            val s = v / 255f
            val cc = curves[ch]; val nn = neutrals[ch]
            val y = if (cc != null && nn != null) { val l = decode(s); s + interp(cc, l) - interp(nn, l) } else s
            lut[ch][v] = (y.coerceIn(0f, 1f) * 255f + 0.5f).toInt()
          }
          val tint = when (effect) { "sepia" -> floatArrayOf(1.07f, 0.95f, 0.76f); "mono" -> floatArrayOf(1f, 1f, 1f); else -> null }
          for (p in 0 until n) {
            val c = px[p]
            var r = (c shr 16) and 0xff; var g = (c shr 8) and 0xff; var b = c and 0xff
            if (tint != null) {
              val yv = 0.2126f * r + 0.7152f * g + 0.0722f * b
              r = (yv * tint[0]).toInt().coerceIn(0, 255); g = (yv * tint[1]).toInt().coerceIn(0, 255); b = (yv * tint[2]).toInt().coerceIn(0, 255)
            }
            out[p] = (0xff shl 24) or (lut[0][r] shl 16) or (lut[1][g] shl 8) or lut[2][b]
          }
          val bmp = android.graphics.Bitmap.createBitmap(out, base.width, base.height, android.graphics.Bitmap.Config.ARGB_8888)
          val f = java.io.File(dir, "${id}_$stamp.jpg")
          f.outputStream().use { bmp.compress(android.graphics.Bitmap.CompressFormat.JPEG, 88, it) }
          bmp.recycle()
          result.putString(id, "file://${f.absolutePath}")
        }
        promise.resolve(result)
      } catch (e: Exception) { promise.reject("LOOK_THUMBS_ERROR", e) }
    }.start()
  }

  /**
   * Pose guide: finds the person in a reference photo (ML Kit selfie segmentation, fully on-device)
   * and returns a transparent PNG with a glowing outline of their silhouette, to overlay on the
   * viewfinder so you can match the pose.
   */
  @ReactMethod fun extractPoseOutline(uriString: String, promise: Promise) {
    Thread {
      try {
        val uri = android.net.Uri.parse(uriString)
        // decode, bounded to ~720 px, honouring EXIF rotation
        val bounds = android.graphics.BitmapFactory.Options().apply { inJustDecodeBounds = true }
        ctx.contentResolver.openInputStream(uri)?.use { android.graphics.BitmapFactory.decodeStream(it, null, bounds) }
        var sample = 1
        while (maxOf(bounds.outWidth, bounds.outHeight) / (sample * 2) >= 720) sample *= 2
        val raw = ctx.contentResolver.openInputStream(uri)?.use {
          android.graphics.BitmapFactory.decodeStream(it, null, android.graphics.BitmapFactory.Options().apply { inSampleSize = sample })
        } ?: throw IllegalStateException("Could not open that photo.")
        val rotation = runCatching {
          ctx.contentResolver.openInputStream(uri)?.use {
            when (android.media.ExifInterface(it).getAttributeInt(android.media.ExifInterface.TAG_ORIENTATION, android.media.ExifInterface.ORIENTATION_NORMAL)) {
              android.media.ExifInterface.ORIENTATION_ROTATE_90 -> 90
              android.media.ExifInterface.ORIENTATION_ROTATE_180 -> 180
              android.media.ExifInterface.ORIENTATION_ROTATE_270 -> 270
              else -> 0
            }
          } ?: 0
        }.getOrDefault(0)
        val bmp = if (rotation != 0) android.graphics.Bitmap.createBitmap(raw, 0, 0, raw.width, raw.height,
          android.graphics.Matrix().apply { postRotate(rotation.toFloat()) }, true) else raw

        val segmenter = com.google.mlkit.vision.segmentation.Segmentation.getClient(
          com.google.mlkit.vision.segmentation.selfie.SelfieSegmenterOptions.Builder()
            .setDetectorMode(com.google.mlkit.vision.segmentation.selfie.SelfieSegmenterOptions.SINGLE_IMAGE_MODE)
            .build())
        val mask = com.google.android.gms.tasks.Tasks.await(
          segmenter.process(com.google.mlkit.vision.common.InputImage.fromBitmap(bmp, 0)))
        segmenter.close()
        val w = mask.width; val h = mask.height
        val buf = mask.buffer.apply { rewind() }.asFloatBuffer()
        val inside = BooleanArray(w * h)
        var count = 0
        for (i in 0 until w * h) { if (buf.get(i) > 0.5f) { inside[i] = true; count++ } }
        if (count < w * h / 100) throw IllegalStateException("No person found in that photo. Try one with a clearly visible person.")

        // edge = inside pixel with an outside 4-neighbour
        val edge = BooleanArray(w * h)
        for (y in 1 until h - 1) for (x in 1 until w - 1) {
          val i = y * w + x
          if (inside[i] && (!inside[i - 1] || !inside[i + 1] || !inside[i - w] || !inside[i + w])) edge[i] = true
        }
        val thick = maxOf(2, w / 220) // line width scales with image size
        val px = IntArray(w * h)
        val glow = 0x66000000.toInt()               // dark halo for contrast on bright scenes
        val line = 0xFFFFC53D.toInt()               // CineCraft amber
        val fill = 0x1FFFC53D                        // faint body fill
        for (i in 0 until w * h) if (inside[i]) px[i] = fill
        for (y in 0 until h) for (x in 0 until w) {
          if (!edge[y * w + x]) continue
          for (dy in -thick - 2..thick + 2) for (dx in -thick - 2..thick + 2) {
            val xx = x + dx; val yy = y + dy
            if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue
            val d2 = dx * dx + dy * dy
            val j = yy * w + xx
            if (d2 <= thick * thick) px[j] = line
            else if (d2 <= (thick + 2) * (thick + 2) && px[j] != line) px[j] = glow
          }
        }
        val outBmp = android.graphics.Bitmap.createBitmap(px, w, h, android.graphics.Bitmap.Config.ARGB_8888)
        val dir = java.io.File(ctx.filesDir, "pose").apply { mkdirs() }
        dir.listFiles()?.forEach { it.delete() }
        val stamp = System.currentTimeMillis()
        val f = java.io.File(dir, "pose_$stamp.png")
        f.outputStream().use { outBmp.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, it) }
        outBmp.recycle()

        // "Photo" mode: the whole reference picture, person kept bright, background darkened,
        // with the same amber outline on top.
        val srcScaled = if (bmp.width == w && bmp.height == h) bmp else android.graphics.Bitmap.createScaledBitmap(bmp, w, h, true)
        val orig = IntArray(w * h); srcScaled.getPixels(orig, 0, w, 0, 0, w, h)
        val ghost = IntArray(w * h)
        for (i in 0 until w * h) {
          val c = orig[i]
          ghost[i] = when {
            px[i] == line -> line
            px[i] == glow -> 0xFF000000.toInt()
            inside[i] -> c or (0xff shl 24)
            else -> {
              val r = ((c shr 16) and 0xff) * 30 / 100; val g = ((c shr 8) and 0xff) * 30 / 100; val b = (c and 0xff) * 30 / 100
              (0xff shl 24) or (r shl 16) or (g shl 8) or b
            }
          }
        }
        val ghostBmp = android.graphics.Bitmap.createBitmap(ghost, w, h, android.graphics.Bitmap.Config.ARGB_8888)
        val gf = java.io.File(dir, "ghost_$stamp.jpg")
        gf.outputStream().use { ghostBmp.compress(android.graphics.Bitmap.CompressFormat.JPEG, 90, it) }
        ghostBmp.recycle()

        promise.resolve(Arguments.createMap().apply {
          putString("uri", "file://${f.absolutePath}")
          putString("ghostUri", "file://${gf.absolutePath}")
          putInt("width", w); putInt("height", h)
        })
      } catch (e: Exception) { promise.reject("POSE_ERROR", e.message ?: "Could not read the pose.", e) }
    }.start()
  }

  /** Lens position right now, 0 = infinity … 1 = closest (null on fixed-focus lenses). */
  @ReactMethod fun getFocusPosition(promise: Promise) {
    val v = CineCameraPreviewManager.PreviewContainer.activePreview?.currentFocusNormalized()
    if (v == null) promise.resolve(null) else promise.resolve(v.toDouble())
  }

  @ReactMethod fun rackFocus(from: Double, to: Double, durationMs: Double, promise: Promise) {
    try {
      CineCameraPreviewManager.PreviewContainer.activePreview?.rackFocus(from.toFloat(), to.toFloat(), durationMs.toInt())
        ?: throw IllegalStateException("Live camera preview is not mounted.")
      promise.resolve(true)
    } catch (e: Exception) { promise.reject("RACK_FOCUS_ERROR", e.message, e) }
  }

  /**
   * Every clip and photo this app has captured, newest first, read live from the phone's gallery
   * (Movies/CineCraft, Pictures/CineCraft). Deleting an item in the phone's gallery removes it here.
   */
  @ReactMethod fun listCapturedMedia(promise: Promise) {
    Thread {
      try {
        val out = Arguments.createArray()
        for (m in MediaLibrary.list(ctx)) out.pushMap(mediaToMap(m))
        promise.resolve(out)
      } catch (e: Exception) { promise.reject("MEDIA_LIST_ERROR", e) }
    }.start()
  }

  private fun mediaToMap(m: MediaLibrary.Item) = Arguments.createMap().apply {
    putString("uri", m.uri)
    putString("path", m.uri)
    putString("name", m.name)
    putBoolean("isVideo", m.isVideo)
    putDouble("mtimeMs", m.mtimeMs.toDouble())
    putDouble("bytes", m.bytes.toDouble())
    putDouble("durationMs", m.durationMs.toDouble())
    putInt("width", m.width); putInt("height", m.height)
  }

  private var pendingDelete: Promise? = null
  private val deleteRequestCode = 4711
  private val activityListener = object : BaseActivityEventListener() {
    override fun onActivityResult(activity: android.app.Activity, requestCode: Int, resultCode: Int, data: android.content.Intent?) {
      if (requestCode != deleteRequestCode) return
      pendingDelete?.resolve(resultCode == android.app.Activity.RESULT_OK)
      pendingDelete = null
    }
  }
  init { ctx.addActivityEventListener(activityListener) }

  /**
   * Permanently deletes captured items (from the app AND the phone's gallery). Items the app created
   * are deleted directly; anything else needs the user's confirmation in Android's own dialog.
   */
  @ReactMethod fun deleteMedia(uris: ReadableArray, promise: Promise) {
    val list = (0 until uris.size()).mapNotNull { uris.getString(it) }
    Thread {
      try {
        val needConsent = MediaLibrary.delete(ctx, list)
        list.forEach { u -> java.io.File(ctx.cacheDir, "thumbs").listFiles()?.filter { it.name.startsWith(thumbKey(u)) }?.forEach { it.delete() } }
        if (needConsent.isEmpty()) { promise.resolve(true); return@Thread }
        val activity = currentActivity
        if (Build.VERSION.SDK_INT < 30 || activity == null) { promise.reject("DELETE_DENIED", "Android did not allow deleting this item."); return@Thread }
        val req = android.provider.MediaStore.createDeleteRequest(ctx.contentResolver, needConsent)
        activity.runOnUiThread {
          try {
            pendingDelete = promise
            activity.startIntentSenderForResult(req.intentSender, deleteRequestCode, null, 0, 0, 0)
          } catch (e: Exception) { pendingDelete = null; promise.reject("DELETE_ERROR", e) }
        }
      } catch (e: Exception) { promise.reject("DELETE_ERROR", e) }
    }.start()
  }

  private fun thumbKey(uri: String) = uri.replace(Regex("[^A-Za-z0-9]"), "_").takeLast(60)

  private fun emitGrade(progress: Float) {
    runCatching {
      ctx.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
        .emit("CineMediaGradeProgress", Arguments.createMap().apply { putDouble("progress", progress.toDouble()) })
    }
  }

  /**
   * Applies a look and/or LOG → Rec.709 conversion to a saved photo or video, saving a NEW item next to
   * the original (which is never changed). payload: see Grading.buildLut, plus {uri, isVideo, label}.
   */
  @ReactMethod fun applyLookToMedia(payload: ReadableMap, promise: Promise) {
    if (Build.VERSION.SDK_INT < 29) return promise.reject("GRADE_ERROR", "Needs Android 10 or newer.")
    val uriStr = payload.getString("uri") ?: return promise.reject("GRADE_ERROR", "uri missing")
    val uri = android.net.Uri.parse(uriStr)
    if (uri.scheme != "content" && uri.scheme != "file") return promise.reject("GRADE_ERROR", "Unsupported media location.")
    val isVideo = payload.hasKey("isVideo") && payload.getBoolean("isVideo")
    val name = MediaLibrary.safeName(if (payload.hasKey("name")) payload.getString("name") ?: "CineCraft" else "CineCraft",
      if (payload.hasKey("label")) payload.getString("label") ?: "Graded" else "Graded")
    Thread {
      try {
        val lut = Grading.buildLut(payload)
        if (!isVideo) {
          val item = PostGrade.gradePhoto(ctx, uri, lut, name, progress = { emitGrade(it) })
          promise.resolve(mediaToMap(item))
        } else {
          MediaLibrary.main.post {
            PostGrade.gradeVideo(ctx, uri, lut, name, progress = { emitGrade(it) }, done = { item, err ->
              if (item != null) promise.resolve(mediaToMap(item)) else promise.reject("GRADE_ERROR", err ?: "Export failed.")
            })
          }
        }
      } catch (e: Exception) { promise.reject("GRADE_ERROR", e.message ?: "Could not apply the look.", e) }
    }.start()
  }

  /** Small before/after preview of a look on a saved photo or video frame (cache file, ~720 px). */
  @ReactMethod fun previewLookOnMedia(payload: ReadableMap, promise: Promise) {
    val uriStr = payload.getString("uri") ?: return promise.reject("GRADE_ERROR", "uri missing")
    val isVideo = payload.hasKey("isVideo") && payload.getBoolean("isVideo")
    Thread {
      var bmp: android.graphics.Bitmap? = null
      try {
        val uri = android.net.Uri.parse(uriStr)
        val base = previewBase(uri, isVideo)
        bmp = base.copy(android.graphics.Bitmap.Config.ARGB_8888, true)
        if (base !== bmp) base.recycle()
        Grading.applyToBitmap(bmp!!, Grading.buildLut(payload))
        val dir = java.io.File(ctx.cacheDir, "gradepreview").apply { mkdirs() }
        // Keep the last few: the "before" image and the current preview must both stay on disk.
        dir.listFiles()?.sortedByDescending { it.lastModified() }?.drop(8)?.forEach { it.delete() }
        val f = java.io.File(dir, "p_${System.nanoTime()}.jpg")
        f.outputStream().use { bmp!!.compress(android.graphics.Bitmap.CompressFormat.JPEG, 90, it) }
        promise.resolve("file://${f.absolutePath}")
      } catch (e: Exception) { promise.reject("GRADE_PREVIEW_ERROR", e.message ?: "Preview failed.", e) }
      finally { bmp?.recycle() }
    }.start()
  }

  private fun previewBase(uri: android.net.Uri, isVideo: Boolean): android.graphics.Bitmap {
    val max = 720
    if (isVideo) {
      val r = MediaMetadataRetriever()
      try {
        if (uri.scheme == "file") r.setDataSource(uri.path) else r.setDataSource(ctx, uri)
        val dur = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: 0L
        val at = if (dur > 2000) 1_000_000L else 0L
        return (if (Build.VERSION.SDK_INT >= 27) r.getScaledFrameAtTime(at, MediaMetadataRetriever.OPTION_CLOSEST_SYNC, max, max)
          else r.getFrameAtTime(at)) ?: error("No frame available.")
      } finally { runCatching { r.release() } }
    }
    val resolver = ctx.contentResolver
    val bounds = android.graphics.BitmapFactory.Options().apply { inJustDecodeBounds = true }
    resolver.openInputStream(uri)?.use { android.graphics.BitmapFactory.decodeStream(it, null, bounds) }
    var sample = 1
    while (maxOf(bounds.outWidth, bounds.outHeight) / (sample * 2) >= max) sample *= 2
    val bmp = resolver.openInputStream(uri)?.use {
      android.graphics.BitmapFactory.decodeStream(it, null, android.graphics.BitmapFactory.Options().apply { inSampleSize = sample })
    } ?: error("Could not read the photo.")
    val deg = runCatching {
      resolver.openInputStream(uri)?.use {
        when (android.media.ExifInterface(it).getAttributeInt(android.media.ExifInterface.TAG_ORIENTATION, 1)) {
          android.media.ExifInterface.ORIENTATION_ROTATE_90 -> 90
          android.media.ExifInterface.ORIENTATION_ROTATE_180 -> 180
          android.media.ExifInterface.ORIENTATION_ROTATE_270 -> 270
          else -> 0
        }
      }
    }.getOrNull() ?: 0
    if (deg == 0) return bmp
    val m = android.graphics.Matrix().apply { postRotate(deg.toFloat()) }
    return android.graphics.Bitmap.createBitmap(bmp, 0, 0, bmp.width, bmp.height, m, true).also { if (it !== bmp) bmp.recycle() }
  }

  @ReactMethod fun cancelApplyLook(promise: Promise) {
    MediaLibrary.main.post { PostGrade.cancel(); promise.resolve(true) }
  }

  /** Small cached JPEG thumbnail + duration for a recorded clip (decoded once, off the JS thread). */
  @ReactMethod fun getVideoThumbnail(path: String, promise: Promise) {
    Thread {
      val retriever = MediaMetadataRetriever()
      try {
        val dir = java.io.File(ctx.cacheDir, "thumbs").apply { mkdirs() }
        val key = thumbKey(path)
        val thumb = java.io.File(dir, "$key.jpg")
        val meta = java.io.File(dir, "$key.dur")
        if (!thumb.exists() || !meta.exists()) {
          if (path.startsWith("content://")) retriever.setDataSource(ctx, android.net.Uri.parse(path))
          else retriever.setDataSource(path.removePrefix("file://"))
          val duration = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: 0L
          val atUs = if (duration > 2000) 1_000_000L else 0L
          val frame = if (Build.VERSION.SDK_INT >= 27)
            retriever.getScaledFrameAtTime(atUs, MediaMetadataRetriever.OPTION_CLOSEST_SYNC, 360, 360)
          else retriever.getFrameAtTime(atUs, MediaMetadataRetriever.OPTION_CLOSEST_SYNC)
          frame?.let { bmp -> thumb.outputStream().use { bmp.compress(android.graphics.Bitmap.CompressFormat.JPEG, 80, it) }; bmp.recycle() }
          meta.writeText(duration.toString())
        }
        promise.resolve(Arguments.createMap().apply {
          if (thumb.exists()) putString("uri", "file://${thumb.absolutePath}")
          putDouble("durationMs", meta.readText().toDoubleOrNull() ?: 0.0)
        })
      } catch (e: Exception) {
        promise.reject("THUMBNAIL_ERROR", e)
      } finally {
        runCatching { retriever.release() }
      }
    }.start()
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
