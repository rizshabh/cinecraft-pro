package com.cinecraftpro

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Point
import android.graphics.Rect
import android.graphics.SurfaceTexture
import android.hardware.camera2.*
import android.hardware.camera2.params.MeteringRectangle
import android.hardware.camera2.params.OutputConfiguration
import android.hardware.camera2.params.SessionConfiguration
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.media.MediaRecorder
import android.media.Image
import android.media.ImageReader
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.Environment
import android.util.Size
import android.view.Surface
import android.view.TextureView
import android.widget.FrameLayout
import androidx.core.content.ContextCompat
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.facebook.react.uimanager.SimpleViewManager
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.annotations.ReactProp
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.Semaphore
import java.util.concurrent.TimeUnit
import java.util.concurrent.CountDownLatch

class CineCameraPreviewManager : SimpleViewManager<CineCameraPreviewManager.PreviewContainer>() {
  override fun getName() = "CineCameraPreview"
  override fun createViewInstance(reactContext: ThemedReactContext): PreviewContainer =
    PreviewContainer(reactContext)

  @ReactProp(name = "cameraId")
  fun setCameraId(view: PreviewContainer, cameraId: String?) { view.setCameraId(cameraId) }

  @ReactProp(name = "zebraThreshold", defaultInt = 230)
  fun setZebraThreshold(view: PreviewContainer, threshold: Int) { view.zebraThreshold = threshold.coerceIn(180, 250) }

  @ReactProp(name = "focusThreshold", defaultInt = 36)
  fun setFocusThreshold(view: PreviewContainer, threshold: Int) { view.focusThreshold = threshold.coerceIn(8, 100) }

  /** "16:9" for video, "4:3" for photo: the live preview uses the same shape as what will be saved. */
  @ReactProp(name = "previewAspect")
  fun setPreviewAspect(view: PreviewContainer, aspect: String?) { view.setPreviewAspect(aspect) }

  /** Scopes (histogram / zebra / peaking / false colour) visible in JS. Off = no per-frame analysis work. */
  @ReactProp(name = "analysisEnabled", defaultBoolean = false)
  fun setAnalysisEnabled(view: PreviewContainer, enabled: Boolean) { view.setAnalysisActive(enabled) }

  class PreviewContainer(private val context: ThemedReactContext) :
    FrameLayout(context), TextureView.SurfaceTextureListener, SensorEventListener, com.facebook.react.bridge.LifecycleEventListener {
    private val texture = TextureView(context)
    private val cameraManager = context.getSystemService(Context.CAMERA_SERVICE) as CameraManager
    private val sensorManager = context.getSystemService(Context.SENSOR_SERVICE) as SensorManager
    private val rotationSensor = sensorManager.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR)
      ?: sensorManager.getDefaultSensor(Sensor.TYPE_GAME_ROTATION_VECTOR)
      ?: sensorManager.getDefaultSensor(Sensor.TYPE_GRAVITY)
      ?: sensorManager.getDefaultSensor(Sensor.TYPE_ACCELEROMETER)
    @Volatile private var horizonUpdatesEnabled = false
    private val rotationMatrix = FloatArray(9)
    private val orientationAngles = FloatArray(3)
    private val lock = Semaphore(1)
    private val cameraThread = HandlerThread("CineCraftCamera").apply { start() }
    private val cameraHandler = Handler(cameraThread.looper)
    private var camera: CameraDevice? = null
    private var session: CameraCaptureSession? = null
    private var cameraId: String? = null
    private var recorder: MediaRecorder? = null
    private var recordingFile: File? = null
    private var recordingStartedAt = 0L
    private val audioMeterHandler = Handler(android.os.Looper.getMainLooper())
    private val audioMeterRunnable = object : Runnable {
      override fun run() {
        if (!isRecording) return
        val activeRecorder = recorder
        if (activeRecorder != null) {
          val amplitude = runCatching { activeRecorder.maxAmplitude }.getOrDefault(0)
            .coerceIn(0, 32767)
          val normalized = amplitude / 32767.0
          val dbfs = if (normalized <= 0.00001) -100.0 else (20.0 * kotlin.math.log10(normalized)).coerceAtLeast(-100.0)
          val payload = com.facebook.react.bridge.Arguments.createMap().apply {
            putInt("peakAmplitude", amplitude)
            putDouble("dbfs", dbfs)
            putBoolean("clipping", dbfs >= -1.0)
            putDouble("timestampMs", System.currentTimeMillis().toDouble())
            putString("meterType", "MediaRecorder peak amplitude")
          }
          context.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit("CineCameraAudioMeter", payload)
        }
        if (isRecording) audioMeterHandler.postDelayed(this, 100L)
      }
    }
    @Volatile private var isRecording = false
    @Volatile private var recordingAttemptId = 0L
    @Volatile private var recordingStartError: String? = null
    private var activeBuilder: CaptureRequest.Builder? = null
    private var analysisReader: ImageReader? = null
    private var photoReader: ImageReader? = null
    @Volatile private var photoDisabled = false
    private var lastAnalysisEmitMs = 0L
    @Volatile private var lastTelemetryEmitMs = 0L
    /** Scopes (histogram etc.) are only computed while JS has them switched on. */
    @Volatile private var analysisEnabled = false
    /** True when the analysis ImageReader is one of the current session's outputs. */
    @Volatile private var analysisInSession = false
    private val characteristicsCache = HashMap<String, CameraCharacteristics>()
    private val logCurveCache = HashMap<String, android.hardware.camera2.params.TonemapCurve>()
    /**
     * Camera2 says TONEMAP_CURVE inputs are linear, but some vendor HALs feed the curve an already
     * gamma-encoded signal. Sending a linear-input curve there double-encodes: milky, grey-black,
     * washed-out filters and LOG. When true, every curve is re-indexed by sRGB-decoding its input.
     * Override for testing: adb shell setprop debug.cinecraft.curvegamma 1 (or 0).
     */
    @Volatile private var curveGammaInput = false
    private fun refreshCurveSpaceOverride() {
      val v = runCatching {
        val p = Runtime.getRuntime().exec(arrayOf("getprop", "debug.cinecraft.curvegamma"))
        p.inputStream.bufferedReader().use { it.readLine()?.trim() }.also { p.waitFor() }
      }.getOrNull()
      when (v) { "1" -> curveGammaInput = true; "0" -> curveGammaInput = false }
    }
    /** Maps an evenly spaced HAL curve input to the linear value our curves are defined on. */
    private fun curveInputToLinear(x: Double): Double =
      if (!curveGammaInput) x
      else if (x <= 0.04045) x / 12.92 else Math.pow((x + 0.055) / 1.055, 2.4)
    private fun camChars(id: String): CameraCharacteristics =
      synchronized(characteristicsCache) {
        characteristicsCache.getOrPut(id) { cameraManager.getCameraCharacteristics(id) }
      }
    @Volatile private var lastAwbGains: android.hardware.camera2.params.RggbChannelVector? = null
    @Volatile private var lastAwbTransform: android.hardware.camera2.params.ColorSpaceTransform? = null
    @Volatile private var colorMatrixActive = false

    /**
     * B&W and sepia through the colour-correction matrix instead of CONTROL_EFFECT_MODE.
     * Many HALs (incl. vivo/Qualcomm) list MONO/SEPIA but silently ignore them, so B&W "did nothing".
     * Here the live AWB gains are frozen and the AWB colour matrix is pre-multiplied by a luminance
     * matrix, so every output (preview, video, photo) is truly monochrome. Tone curves still run after
     * the matrix, so Noir / Tri-X contrast grades keep working. Returns false if the device can't do it.
     */
    private fun applyColorMatrixLook(builder: CaptureRequest.Builder, c: CameraCharacteristics): Boolean {
      val mono = filterEffectMode == CaptureRequest.CONTROL_EFFECT_MODE_MONO
      val sepia = filterEffectMode == CaptureRequest.CONTROL_EFFECT_MODE_SEPIA
      val caps = c.get(CameraCharacteristics.REQUEST_AVAILABLE_CAPABILITIES)?.toList().orEmpty()
      val gains = lastAwbGains
      val ccm = lastAwbTransform
      if ((!mono && !sepia) || manualWbKelvin != null || gains == null || ccm == null ||
        !caps.contains(CameraCharacteristics.REQUEST_AVAILABLE_CAPABILITIES_MANUAL_POST_PROCESSING)) {
        colorMatrixActive = false
        return false
      }
      // Rec.709 luma weights; sepia = luma tinted warm.
      val tint = if (sepia) floatArrayOf(1.07f, 0.95f, 0.76f) else floatArrayOf(1f, 1f, 1f)
      val luma = floatArrayOf(0.2126f, 0.7152f, 0.0722f)
      val out = arrayOfNulls<android.util.Rational>(9)
      for (row in 0 until 3) for (col in 0 until 3) {
        // (look × ccm)[row][col] = tint[row] · Σk luma[k]·ccm[k][col]
        var v = 0f
        for (k in 0 until 3) v += luma[k] * ccm.getElement(col, k).toFloat()
        out[row * 3 + col] = android.util.Rational(Math.round(v * tint[row] * 10000f), 10000)
      }
      builder.set(CaptureRequest.CONTROL_EFFECT_MODE, CaptureRequest.CONTROL_EFFECT_MODE_OFF)
      builder.set(CaptureRequest.CONTROL_AWB_MODE, CaptureRequest.CONTROL_AWB_MODE_OFF)
      builder.set(CaptureRequest.COLOR_CORRECTION_MODE, CaptureRequest.COLOR_CORRECTION_MODE_TRANSFORM_MATRIX)
      builder.set(CaptureRequest.COLOR_CORRECTION_GAINS, gains)
      builder.set(CaptureRequest.COLOR_CORRECTION_TRANSFORM, android.hardware.camera2.params.ColorSpaceTransform(out))
      colorMatrixActive = true
      return true
    }

    /** Small snapshot of what the viewfinder shows right now (for live look thumbnails). */
    fun grabPreviewBitmap(width: Int): android.graphics.Bitmap? {
      if (!texture.isAvailable || texture.width <= 0) return null
      val h = (width.toFloat() * texture.height / texture.width).toInt().coerceAtLeast(1)
      if (android.os.Looper.myLooper() == android.os.Looper.getMainLooper()) return texture.getBitmap(width, h)
      var bmp: android.graphics.Bitmap? = null
      val latch = CountDownLatch(1)
      texture.post { bmp = runCatching { texture.getBitmap(width, h) }.getOrNull(); latch.countDown() }
      latch.await(1500, TimeUnit.MILLISECONDS)
      return bmp
    }

    @Volatile var zebraThreshold: Int = 230
    @Volatile var focusThreshold: Int = 36
    private val telemetryCallback = object : CameraCaptureSession.CaptureCallback() {
      override fun onCaptureCompleted(
        session: CameraCaptureSession,
        request: CaptureRequest,
        result: TotalCaptureResult
      ) {
        // Track the live auto-white-balance solution so B&W / sepia can reuse it (see applyColorMatrixLook).
        result.get(CaptureResult.LENS_FOCUS_DISTANCE)?.let { lastFocusDiopters = it }
        if (!colorMatrixActive) {
          result.get(CaptureResult.COLOR_CORRECTION_GAINS)?.let { lastAwbGains = it }
          result.get(CaptureResult.COLOR_CORRECTION_TRANSFORM)?.let { lastAwbTransform = it }
        }
        // PERF: this fires for every frame (30-60/s). Serialising a map across the RN bridge that
        // often floods the JS thread, which is what made the whole UI lag. The HUD only needs ~4 Hz.
        val nowMs = android.os.SystemClock.elapsedRealtime()
        if (nowMs - lastTelemetryEmitMs < TELEMETRY_INTERVAL_MS) return
        lastTelemetryEmitMs = nowMs
        val iso = result.get(CaptureResult.SENSOR_SENSITIVITY)
        val exposureNs = result.get(CaptureResult.SENSOR_EXPOSURE_TIME)
        if (result.get(CaptureResult.CONTROL_AE_MODE) == CaptureResult.CONTROL_AE_MODE_ON) {
          iso?.let { lastAutoIso = it }; exposureNs?.let { lastAutoExposureNs = it }
        }
        val focusDistance = result.get(CaptureResult.LENS_FOCUS_DISTANCE)
        val aeState = result.get(CaptureResult.CONTROL_AE_STATE)
        val payload = com.facebook.react.bridge.Arguments.createMap().apply {
          putString("cameraId", camera?.id)
          if (iso != null) putInt("iso", iso)
          if (exposureNs != null) putDouble("exposureMs", exposureNs / 1_000_000.0)
          if (focusDistance != null) putDouble("focusDistanceDiopters", focusDistance.toDouble())
          if (aeState != null) putString("aeState", when (aeState) {
            CaptureResult.CONTROL_AE_STATE_CONVERGED -> "converged"
            CaptureResult.CONTROL_AE_STATE_SEARCHING -> "searching"
            CaptureResult.CONTROL_AE_STATE_LOCKED -> "locked"
            CaptureResult.CONTROL_AE_STATE_FLASH_REQUIRED -> "flash-required"
            CaptureResult.CONTROL_AE_STATE_INACTIVE -> "inactive"
            else -> "unknown"
          })
          putDouble("timestampNs", (result.get(CaptureResult.SENSOR_TIMESTAMP) ?: 0L).toDouble())
        }
        context.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
          .emit("CineCameraTelemetry", payload)
      }
    }
    private var manualIso: Int? = null
    private var manualExposureNs: Long? = null

    // ── Motion-sharp auto exposure (video) ──
    // Phone AE stretches the shutter to ~1/fps indoors, so any movement smears ("stretched" look while
    // turning the phone). Here the shutter is held at a cinema 180° (1/(2·fps)) and ISO is driven by a
    // small closed loop on the live luma instead. If ISO runs out, the shutter may open up to 1/fps.
    @Volatile private var motionSharpRequested = false
    @Volatile private var motionSharpFps = 30
    @Volatile private var spIso: Int? = null
    @Volatile private var spExposureNs: Long = 16_666_666L
    @Volatile private var lastAutoIso: Int? = null
    @Volatile private var lastAutoExposureNs: Long? = null
    private var lastSpAdjustMs = 0L
    private fun motionSharpActive(): Boolean =
      motionSharpRequested && manualIso == null && manualExposureNs == null && !isRecordingStarting()
    private fun isRecordingStarting() = false
    private fun wantsAnalysis() = analysisEnabled || motionSharpActive()

    /** Called for every analysis frame: nudges ISO (then shutter) towards the target brightness. */
    private fun motionSharpMeter(image: Image) {
      if (!motionSharpActive()) return
      val now = android.os.SystemClock.elapsedRealtime()
      if (now - lastSpAdjustMs < 120) return
      lastSpAdjustMs = now
      val device = camera ?: return
      val c = camChars(device.id)
      val isoRange = c.get(CameraCharacteristics.SENSOR_INFO_SENSITIVITY_RANGE) ?: return
      val plane = image.planes[0]
      val buf = plane.buffer; val rs = plane.rowStride; val ps = plane.pixelStride
      val w = image.width; val h = image.height
      // centre-weighted mean luma on a sparse grid
      var sum = 0.0; var wsum = 0.0
      var y = h / 16
      while (y < h) {
        var x = w / 16
        while (x < w) {
          val v = buf.get(y * rs + x * ps).toInt() and 0xff
          val dx = (x - w / 2f) / (w / 2f); val dy = (y - h / 2f) / (h / 2f)
          val wt = if (dx * dx + dy * dy < 0.36f) 2.0 else 1.0
          sum += v * wt; wsum += wt
          x += w / 16
        }
        y += h / 16
      }
      if (wsum <= 0) return
      motionSharpAdjust((sum / wsum).coerceAtLeast(1.0))
    }

    /** While recording there is no analysis stream: meter from a tiny viewfinder snapshot instead. */
    private val recordingMeter = object : Runnable {
      override fun run() {
        if (!isRecording || !motionSharpActive()) return
        val bmp = runCatching { if (texture.isAvailable) texture.getBitmap(36, 64) else null }.getOrNull()
        if (bmp != null) {
          val px = IntArray(bmp.width * bmp.height); bmp.getPixels(px, 0, bmp.width, 0, 0, bmp.width, bmp.height); bmp.recycle()
          var sum = 0.0
          for (c in px) sum += 0.299 * ((c shr 16) and 0xff) + 0.587 * ((c shr 8) and 0xff) + 0.114 * (c and 0xff)
          val mean = (sum / px.size).coerceAtLeast(1.0)
          cameraHandler.post { lastSpAdjustMs = 0L; motionSharpAdjust(mean) }
        }
        postDelayed(this, 250L)
      }
    }
    fun startRecordingMeter() { removeCallbacks(recordingMeter); post(recordingMeter) }

    private fun motionSharpAdjust(mean: Double) {
      if (!motionSharpActive()) return
      val device = camera ?: return
      val c = camChars(device.id)
      val isoRange = c.get(CameraCharacteristics.SENSOR_INFO_SENSITIVITY_RANGE) ?: return
      val isLog = !activeLogProfile.isNullOrBlank()
      var target = if (isLog) 100.0 else 112.0
      filterExposureComp?.let { target *= Math.pow(2.0, it.toDouble()) }
      target = target.coerceIn(40.0, 200.0)
      val err = target / mean
      if (err in 0.93..1.07) return
      val factor = Math.pow(err, 0.6).coerceIn(0.72, 1.38)
      val capNs = (1_000_000_000L / (2L * motionSharpFps)).coerceAtLeast(1_000_000L)
      val frameNs = 1_000_000_000L / motionSharpFps
      var iso = (spIso ?: 400).toDouble()
      var exp = spExposureNs.toDouble()
      if (factor > 1.0) {
        // darker scene: raise ISO first; only when ISO is maxed, lengthen the shutter (up to 1/fps)
        iso *= factor
        if (iso > isoRange.upper) { exp = (exp * iso / isoRange.upper).coerceAtMost(frameNs.toDouble()); iso = isoRange.upper.toDouble() }
      } else {
        // brighter scene: give back extra shutter first, then lower ISO
        if (exp > capNs) { exp = (exp * factor).coerceAtLeast(capNs.toDouble()) } else iso *= factor
        if (iso < isoRange.lower) iso = isoRange.lower.toDouble()
      }
      val newIso = iso.toInt().coerceIn(isoRange.lower, isoRange.upper)
      val newExp = exp.toLong()
      if (newIso == spIso && newExp == spExposureNs) return
      spIso = newIso; spExposureNs = newExp
      reapplyRepeatingRequest()
    }
    private var manualFocus: Float? = null
    private var manualWbKelvin: Int? = null
    private var videoStabilizationEnabled = false
    private var opticalStabilizationEnabled = false
    private var filterEffectMode: Int = CaptureRequest.CONTROL_EFFECT_MODE_OFF
    private var filterColorGains: android.hardware.camera2.params.RggbChannelVector? = null
    private var filterExposureComp: Double? = null
    /** Per-channel creative tone curves ([in, out] pairs, input in linear sensor space). Null = stock ISP tonemap. */
    private var filterToneCurve: Triple<FloatArray, FloatArray, FloatArray>? = null
    private var currentZoomFactor: Float = 1f
    private var flashMode: String = "off"
    private var aeLocked: Boolean = false
    private var currentUiRotation: Int = 0
    private var previewSize: Size = Size(1920, 1080)
    /** True while recording above 4K (8K): electronic stabilisation is switched off for it. */
    @Volatile private var highResRecording = false
    private var activeLogProfile: String? = null
    private val cachedLumaBins = IntArray(64)
    private val cachedRedBins = IntArray(32)
    private val cachedGreenBins = IntArray(32)
    private val cachedBlueBins = IntArray(32)
    private val cachedWaveform = IntArray(32 * 24)
    private val cachedZebraMask = IntArray(32 * 18)
    private val cachedFocusMask = IntArray(32 * 18)
    private val cachedFalseColorMask = IntArray(32 * 18)

    /**
     * Log encoding using the manufacturers' published transfer functions, so standard
     * "<Log> → Rec.709" LUTs and Resolve/Premiere colour-space transforms land correctly.
     * Input is the ISP's linear signal (AE places 18% grey ≈ 0.18); output is full-range signal.
     */
    private fun logEncode(profileType: String, x: Double): Double = Grading.logEncode(profileType, x)

    /**
     * Curves are always sent with EVENLY spaced inputs. Several Qualcomm HALs (verified on SM7250
     * "lito") ignore the x coordinates and assume x = i/(n-1); non-uniform curves then crush to black.
     * Uniform spacing is correct on both spec-compliant and non-compliant HALs.
     */
    private fun uniformCurvePoints(maxPoints: Int) = maxPoints.coerceIn(2, 128)

    private fun buildLogTonemapCurve(profileType: String, maxPoints: Int): android.hardware.camera2.params.TonemapCurve {
      val points = uniformCurvePoints(maxPoints)
      val key = "${profileType.lowercase()}:$points:$curveGammaInput"
      val cached = synchronized(logCurveCache) { logCurveCache[key] }
      if (cached != null) return cached
      val curve = FloatArray(points * 2)
      for (i in 0 until points) {
        val x = i.toDouble() / (points - 1)
        curve[i * 2] = x.toFloat()
        curve[i * 2 + 1] = logEncode(profileType, curveInputToLinear(x)).toFloat()
      }
      val built = android.hardware.camera2.params.TonemapCurve(curve, curve.copyOf(), curve.copyOf())
      synchronized(logCurveCache) { logCurveCache[key] = built }
      return built
    }

    init {
      refreshCurveSpaceOverride()
      addView(texture, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
      texture.surfaceTextureListener = this
      activePreview = this
      context.addLifecycleEventListener(this)
    }

    override fun onHostResume() {
      hostPaused = false
      activePreview = this
      // Screen back on / app back: the TextureView may be recreating its surface. Refit now and again
      // once the new surface and the first frame exist, then (re)open the camera exactly once.
      transformDirty = true
      configureTransform(texture.width, texture.height)
      if (camera == null && texture.isAvailable) requestOpen()
      if (horizonUpdatesEnabled) {
        startHorizonUpdates()
      }
    }

    override fun onHostPause() {
      // Close on the camera thread (never concurrently with a session being built), wait briefly.
      hostPaused = true
      val latch = java.util.concurrent.CountDownLatch(1)
      val posted = cameraHandler.post { runCatching { closeCamera() }; latch.countDown() }
      if (!posted || !latch.await(1500, TimeUnit.MILLISECONDS)) closeCamera()
      transformDirty = true
    }

    /** Set whenever the buffer or surface may have changed; cleared after the next real frame is fitted. */
    @Volatile private var transformDirty = true
    @Volatile private var openRequested = false

    /** Opens the camera on the camera thread, coalescing duplicate requests (resume + surface-available). */
    private fun requestOpen() {
      if (openRequested) return
      openRequested = true
      cameraHandler.post {
        openRequested = false
        if (camera == null && !cameraOpening && texture.isAvailable) openCamera(texture.width, texture.height)
      }
    }
    @Volatile private var cameraOpening = false
    @Volatile private var hostPaused = false

    override fun onWindowVisibilityChanged(visibility: Int) {
      super.onWindowVisibilityChanged(visibility)
      if (visibility == VISIBLE) { transformDirty = true; configureTransform(width, height) }
    }

    override fun onWindowFocusChanged(hasWindowFocus: Boolean) {
      super.onWindowFocusChanged(hasWindowFocus)
      if (hasWindowFocus) configureTransform(width, height)
    }

    override fun onHostDestroy() {
      runCatching { context.removeLifecycleEventListener(this) }
      onDetachedFromWindow()
    }

    override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) {
      super.onLayout(changed, left, top, right, bottom)
      configureTransform(right - left, bottom - top)
    }

    /**
     * Preview scaling. The window is always portrait (locked in the manifest and MainActivity), and the
     * camera buffer reaches the TextureView already rotated to portrait, so the only job is: FIT the
     * portrait content (short side = previewSize.height, long side = previewSize.width) inside the view
     * with equal X/Y scale — never stretched, never cropped. Display-rotation branches were removed: a
     * transient rotation report while turning the phone used to pick the wrong branch for a frame.
     * Always applied on the UI thread (it was sometimes called from the camera thread mid-draw).
     */
    private fun configureTransform(viewWidth: Int, viewHeight: Int) {
      if (android.os.Looper.myLooper() != android.os.Looper.getMainLooper()) {
        post { configureTransform(texture.width.takeIf { it > 0 } ?: viewWidth, texture.height.takeIf { it > 0 } ?: viewHeight) }
        return
      }
      if (viewWidth <= 0 || viewHeight <= 0) return
      val contentW = minOf(previewSize.width, previewSize.height).toFloat()
      val contentH = maxOf(previewSize.width, previewSize.height).toFloat()
      val vw = viewWidth.toFloat(); val vh = viewHeight.toFloat()
      val s = minOf(vw / contentW, vh / contentH)
      val matrix = android.graphics.Matrix()
      // TextureView already stretches the buffer to the view; rescale each axis to the true fitted size.
      matrix.setScale(contentW * s / vw, contentH * s / vh, vw / 2f, vh / 2f)
      texture.setTransform(matrix)
    }

    private fun getEffectiveDeviceDegrees(): Int {
      val wm = context.getSystemService(Context.WINDOW_SERVICE) as? android.view.WindowManager
      @Suppress("DEPRECATION")
      val rot = wm?.defaultDisplay?.rotation ?: Surface.ROTATION_0
      return when (rot) {
        Surface.ROTATION_90 -> 90
        Surface.ROTATION_180 -> 180
        Surface.ROTATION_270 -> 270
        else -> currentUiRotation
      }
    }

    /**
     * Device orientation now comes from CineCameraModule's single sensor listener (setUiRotation);
     * this view no longer registers a second, overlapping listener.
     */
    fun startHorizonUpdates() {
      horizonUpdatesEnabled = true
    }

    /** Called by CineCameraModule with the hysteresis-filtered UI rotation (0/90/180/270). */
    fun setUiRotation(degrees: Int) {
      currentUiRotation = degrees
    }

    fun stopHorizonUpdates() {
      horizonUpdatesEnabled = false
      sensorManager.unregisterListener(this)
    }

    override fun onSensorChanged(event: SensorEvent) {
      if (!horizonUpdatesEnabled) return
      val windowManager = context.getSystemService(Context.WINDOW_SERVICE) as? android.view.WindowManager
      @Suppress("DEPRECATION")
      val displayRotation = windowManager?.defaultDisplay?.rotation ?: Surface.ROTATION_0

      val upX: Double
      val upY: Double
      val upZ: Double

      if (event.sensor.type == Sensor.TYPE_ROTATION_VECTOR || event.sensor.type == Sensor.TYPE_GAME_ROTATION_VECTOR) {
        SensorManager.getRotationMatrixFromVector(rotationMatrix, event.values)
        upX = rotationMatrix[6].toDouble()
        upY = rotationMatrix[7].toDouble()
        upZ = rotationMatrix[8].toDouble()
      } else if (event.sensor.type == Sensor.TYPE_GRAVITY) {
        upX = -event.values[0].toDouble()
        upY = -event.values[1].toDouble()
        upZ = -event.values[2].toDouble()
      } else {
        upX = event.values[0].toDouble()
        upY = event.values[1].toDouble()
        upZ = event.values[2].toDouble()
      }

      val screenAngle = Math.toDegrees(kotlin.math.atan2(upX, upY))
      val uiRotation = when {
        screenAngle in -135.0..-45.0 -> 270
        screenAngle in 45.0..135.0 -> 90
        kotlin.math.abs(screenAngle) > 135.0 -> 180
        else -> 0
      }
      currentUiRotation = uiRotation
    }

    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {}

    fun setCameraId(id: String?) {
      if (id == cameraId || isRecording || recordingStartError == "RECORDING_STARTING") return
      closeCamera()
      cameraId = id
      currentZoomFactor = 1f
      if (texture.isAvailable) requestOpen()
    }

    override fun onSurfaceTextureAvailable(surface: SurfaceTexture, width: Int, height: Int) {
      transformDirty = true
      configureTransform(width, height)
      requestOpen()
    }
    override fun onSurfaceTextureSizeChanged(surface: SurfaceTexture, width: Int, height: Int) {
      configureTransform(width, height)
    }
    override fun onSurfaceTextureDestroyed(surface: SurfaceTexture): Boolean {
      val latch = java.util.concurrent.CountDownLatch(1)
      if (cameraHandler.post { runCatching { closeCamera() }; latch.countDown() }) latch.await(1500, TimeUnit.MILLISECONDS)
      transformDirty = true
      return true
    }
    override fun onSurfaceTextureUpdated(surface: SurfaceTexture) {
      // First real frame after (re)open / resume / a shape change: fit it with the final sizes.
      if (transformDirty) { transformDirty = false; configureTransform(texture.width, texture.height) }
    }

    private fun openCamera(width: Int, height: Int) {
      val id = cameraId ?: runCatching { cameraManager.cameraIdList.firstOrNull() }.getOrNull() ?: return
      if (ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) return
      try {
        if (!lock.tryAcquire(2500, TimeUnit.MILLISECONDS)) return
        if (camera != null) {
          runCatching { session?.close() }; session = null
          runCatching { camera?.close() }; camera = null
        }
        cameraOpening = true
        cameraManager.openCamera(id, object : CameraDevice.StateCallback() {
          override fun onOpened(device: CameraDevice) {
            cameraOpening = false
            if (hostPaused) { lock.release(); device.close(); return } // screen went off while opening
            camera = device
            lock.release()
            createPreviewSession()
          }
          override fun onDisconnected(device: CameraDevice) {
            cameraOpening = false
            lock.release()
            device.close()
            camera = null
          }
          override fun onError(device: CameraDevice, error: Int) {
            cameraOpening = false
            lock.release()
            device.close()
            camera = null
            if (error == CameraDevice.StateCallback.ERROR_CAMERA_IN_USE || error == CameraDevice.StateCallback.ERROR_MAX_CAMERAS_IN_USE) {
              cameraHandler.postDelayed({
                if (camera == null && texture.isAvailable) {
                  openCamera(texture.width, texture.height)
                }
              }, 500)
            }
          }
        }, cameraHandler)
      } catch (_: Exception) { cameraOpening = false; if (lock.availablePermits() == 0) lock.release() }
    }

    private fun previewSurface(): Surface? {
      val st = texture.surfaceTexture ?: return null
      val sizes = camera?.let { camChars(it.id)
        .get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP)
        ?.getOutputSizes(SurfaceTexture::class.java)?.toList() }.orEmpty()
      // Recording always uses 16:9; photo mode previews 4:3 to match the saved JPEG.
      val targetRatio = if (isRecording || recordingStartError == "RECORDING_STARTING") 16.0 / 9.0 else previewRatio
      val matching = sizes.filter {
        val r = it.width.toDouble() / it.height.toDouble()
        kotlin.math.abs(r - targetRatio) < 0.05
      }
      previewSize = matching.firstOrNull { it.width == 1920 && it.height == 1080 }
        ?: matching.firstOrNull { it.width == 1440 && it.height == 1080 }
        ?: matching.firstOrNull { it.width == 1280 && it.height == 720 }
        ?: matching.filter { it.width <= 1920 }.maxByOrNull { it.width * it.height }
        ?: matching.maxByOrNull { it.width * it.height }
        ?: sizes.firstOrNull { it.width in 1280..1920 }
        ?: sizes.firstOrNull() ?: Size(1920, 1080)
      st.setDefaultBufferSize(previewSize.width, previewSize.height)
      transformDirty = true
      configureTransform(texture.width, texture.height)
      return Surface(st)
    }

    /** Aspect (w/h) of the stream currently feeding the viewfinder. */
    private fun currentStreamRatio(): Double =
      maxOf(previewSize.width, previewSize.height).toDouble() / minOf(previewSize.width, previewSize.height)

    private fun ensureAnalysisReader(device: CameraDevice): ImageReader? {
      // Every stream in a session must share the viewfinder's aspect ratio. Some HALs (incl. vivo/Qualcomm)
      // scale the preview by the widest stream's FOV when shapes are mixed, which squeezed the picture after
      // switching Photo (4:3) → Video (16:9). Rebuild the analysis reader whenever the shape changes.
      val ratio = currentStreamRatio()
      analysisReader?.let { r ->
        if (kotlin.math.abs(r.width.toDouble() / r.height - ratio) < 0.05) return r
        runCatching { r.close() }; analysisReader = null
      }
      val map = camChars(device.id)
        .get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP) ?: return null
      val sizes = map.getOutputSizes(android.graphics.ImageFormat.YUV_420_888)?.toList().orEmpty()
      // Compact (≈320–640 px wide) and the SAME aspect as the viewfinder.
      val sameShape = sizes.filter { kotlin.math.abs(it.width.toDouble() / it.height - ratio) < 0.05 }
      val size = sameShape.filter { it.width in 240..800 }.minByOrNull { it.width * it.height }
        ?: sameShape.minByOrNull { it.width * it.height }
        ?: return null // no matching small YUV size: run without analysis rather than mix shapes
      val reader = ImageReader.newInstance(size.width, size.height,
        android.graphics.ImageFormat.YUV_420_888, 2)
      reader.setOnImageAvailableListener({ source ->
        var image: Image? = null
        try {
          image = source.acquireLatestImage() ?: return@setOnImageAvailableListener
          motionSharpMeter(image)
          if (analysisEnabled) analyzeLumaFrame(image)
        } catch (_: Exception) {
        } finally {
          image?.close()
        }
      }, cameraHandler)
      analysisReader = reader
      return reader
    }

    private fun analyzeLumaFrame(image: Image) {
      val now = android.os.SystemClock.elapsedRealtime()
      if (now - lastAnalysisEmitMs < 350) return
      lastAnalysisEmitMs = now
      if (image.planes.size < 3) return

      val yPlane = image.planes[0]
      val uPlane = image.planes[1]
      val vPlane = image.planes[2]
      val yBuffer = yPlane.buffer
      val uBuffer = uPlane.buffer
      val vBuffer = vPlane.buffer
      val width = image.width
      val height = image.height
      val yRowStride = yPlane.rowStride
      val yPixelStride = yPlane.pixelStride
      val uRowStride = uPlane.rowStride
      val uPixelStride = uPlane.pixelStride
      val vRowStride = vPlane.rowStride
      val vPixelStride = vPlane.pixelStride

      cachedLumaBins.fill(0)
      cachedRedBins.fill(0)
      cachedGreenBins.fill(0)
      cachedBlueBins.fill(0)
      cachedWaveform.fill(0)
      cachedZebraMask.fill(0)
      cachedFocusMask.fill(0)
      cachedFalseColorMask.fill(0)

      val overlayWidth = 32
      val overlayHeight = 18
      var samples = 0
      var shadows = 0
      var highlights = 0
      var sum = 0L
      val stepX = maxOf(1, width / 64)
      val stepY = maxOf(1, height / 36)

      for (y in 0 until height step stepY) {
        var previousLuma = -1
        for (x in 0 until width step stepX) {
          val yi = y * yRowStride + x * yPixelStride
          val ui = (y / 2) * uRowStride + (x / 2) * uPixelStride
          val vi = (y / 2) * vRowStride + (x / 2) * vPixelStride
          if (yi >= yBuffer.limit() || ui >= uBuffer.limit() || vi >= vBuffer.limit()) continue
          val yy = yBuffer.get(yi).toInt() and 0xff
          val uu = (uBuffer.get(ui).toInt() and 0xff) - 128
          val vv = (vBuffer.get(vi).toInt() and 0xff) - 128

          // BT.601 limited-range YUV -> RGB approximation for monitoring only.
          val c = maxOf(0, yy - 16)
          val r = ((298 * c + 409 * vv + 128) shr 8).coerceIn(0, 255)
          val g = ((298 * c - 100 * uu - 208 * vv + 128) shr 8).coerceIn(0, 255)
          val b = ((298 * c + 516 * uu + 128) shr 8).coerceIn(0, 255)

          cachedLumaBins[(yy * 64 / 256).coerceIn(0, 63)]++
          cachedRedBins[r * 32 / 256]++
          cachedGreenBins[g * 32 / 256]++
          cachedBlueBins[b * 32 / 256]++
          val column = (x * 32 / width).coerceIn(0, 31)
          val level = (yy * 24 / 256).coerceIn(0, 23)
          cachedWaveform[level * 32 + column]++
          val overlayColumn = (x * overlayWidth / width).coerceIn(0, overlayWidth - 1)
          val overlayRow = (y * overlayHeight / height).coerceIn(0, overlayHeight - 1)
          val overlayIndex = overlayRow * overlayWidth + overlayColumn
          // Zebra threshold is a preview-luma warning, not a sensor-clipping guarantee.
          if (yy >= zebraThreshold) cachedZebraMask[overlayIndex] = 1
          if (previousLuma >= 0 && kotlin.math.abs(yy - previousLuma) >= focusThreshold) cachedFocusMask[overlayIndex] = 1
          cachedFalseColorMask[overlayIndex] = when {
            yy < 32 -> 1
            yy < 75 -> 2
            yy < 170 -> 3
            yy < 220 -> 4
            else -> 5
          }
          previousLuma = yy
          samples++
          sum += yy
          if (yy <= 16) shadows++
          if (yy >= 235) highlights++
        }
      }
      if (samples == 0) return

      fun intArrayToWritable(values: IntArray): com.facebook.react.bridge.WritableArray {
        val array = com.facebook.react.bridge.Arguments.createArray()
        for (i in 0 until values.size) {
          array.pushInt(values[i])
        }
        return array
      }

      val payload = com.facebook.react.bridge.Arguments.createMap().apply {
        putString("cameraId", camera?.id)
        putArray("histogram", intArrayToWritable(cachedLumaBins))
        putArray("redHistogram", intArrayToWritable(cachedRedBins))
        putArray("greenHistogram", intArrayToWritable(cachedGreenBins))
        putArray("blueHistogram", intArrayToWritable(cachedBlueBins))
        putArray("waveform", intArrayToWritable(cachedWaveform))
        putArray("zebraMask", intArrayToWritable(cachedZebraMask))
        putArray("focusPeakingMask", intArrayToWritable(cachedFocusMask))
        putArray("falseColorMask", intArrayToWritable(cachedFalseColorMask))
        putInt("zebraThreshold", zebraThreshold)
        putInt("focusThreshold", focusThreshold)
        putInt("overlayWidth", overlayWidth)
        putInt("overlayHeight", overlayHeight)
        putInt("waveformWidth", 32)
        putInt("waveformHeight", 24)
        putDouble("meanLuma", sum.toDouble() / samples)
        putDouble("shadowClipPercent", shadows * 100.0 / samples)
        putDouble("highlightClipPercent", highlights * 100.0 / samples)
        putInt("sampleCount", samples)
        putDouble("timestampMs", now.toDouble())
      }
      context.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
        .emit("CineCameraFrameAnalysis", payload)
    }

    /** Largest JPEG output up to ~12.5 MP (keeps still capture memory bounded on low-end devices). */
    private fun ensurePhotoReader(device: CameraDevice): ImageReader? {
      if (photoDisabled) return null
      // Video mode (16:9) never takes stills: no 4:3 JPEG stream in the session (mixed shapes squeeze the
      // preview on some HALs, and it saves bandwidth). The reader is created only for the 4:3 photo session.
      if (kotlin.math.abs(currentStreamRatio() - 4.0 / 3.0) > 0.05) {
        photoReader?.let { runCatching { it.close() } }; photoReader = null
        return null
      }
      photoReader?.let { return it }
      val map = camChars(device.id)
        .get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP) ?: return null
      val sizes = map.getOutputSizes(android.graphics.ImageFormat.JPEG)?.toList().orEmpty()
      val bounded = sizes.filter { it.width.toLong() * it.height <= 12_600_000L }
      // Prefer the sensor's native 4:3 so the photo matches the 4:3 photo-mode viewfinder.
      val size = bounded.filter { kotlin.math.abs(it.width.toDouble() / it.height - 4.0 / 3.0) < 0.02 }
        .maxByOrNull { it.width.toLong() * it.height }
        ?: bounded.maxByOrNull { it.width.toLong() * it.height } ?: sizes.minByOrNull { it.width.toLong() * it.height } ?: return null
      return ImageReader.newInstance(size.width, size.height, android.graphics.ImageFormat.JPEG, 2).also { photoReader = it }
    }

    private fun createPreviewSession() {
      if (!isRecording && recordingStartError != "RECORDING_STARTING") highResRecording = false
      val device = camera ?: return
      // Stop the running session before any stream is rebuilt for a new shape.
      runCatching { session?.stopRepeating() }
      runCatching { session?.close() }
      session = null
      val surface = previewSurface() ?: return
      val reader = ensureAnalysisReader(device)
      val photo = runCatching { ensurePhotoReader(device) }.getOrNull()
      val outputs = mutableListOf(surface)
      reader?.surface?.let { outputs.add(it) }
      photo?.surface?.let { outputs.add(it) }
      try {
        val request = device.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW).apply {
          addTarget(surface)
          // PERF: the YUV analysis stream costs ISP bandwidth on every frame; only feed it while a scope is on.
          if (wantsAnalysis()) reader?.surface?.let { addTarget(it) }
          configureManualControls(this, device.id)
        }
        val readerSurface = reader?.surface
        activeBuilder = request
        runCatching { session?.close() }
        session = null
        analysisInSession = false
        device.openSession(outputs, object : CameraCaptureSession.StateCallback() {
          override fun onConfigured(configured: CameraCaptureSession) {
            if (camera !== device) { runCatching { configured.close() }; return }
            session = configured
            analysisInSession = readerSurface != null
            // Controls (LOG, filter, ISO…) may have changed while the session was being built:
            // re-apply the latest state so a LOG toggle made during a reconfigure is never lost.
            runCatching {
              if (readerSurface != null) {
                if (wantsAnalysis()) request.addTarget(readerSurface) else request.removeTarget(readerSurface)
              }
              configureManualControls(request, device.id)
            }
            runCatching { configured.setRepeatingRequest(request.build(), telemetryCallback, cameraHandler) }
            transformDirty = true
            configureTransform(texture.width, texture.height)
          }
          override fun onConfigureFailed(failed: CameraCaptureSession) {
            failed.close()
            // Some devices reject preview + analysis + JPEG together. Keep the viewfinder alive and report photos as unsupported.
            if (photo != null) {
              photoDisabled = true
              runCatching { photoReader?.close() }; photoReader = null
              createPreviewSession()
            }
          }
        }, cameraHandler)
      } catch (_: Exception) {}
    }

    val photoSupported: Boolean get() = !photoDisabled && photoReader != null && session != null

    /** Captures a full-resolution JPEG using the current manual controls. Blocks up to 8 s; call off the UI thread. */
    @Synchronized fun capturePhoto(options: com.facebook.react.bridge.ReadableMap?): Map<String, Any> {
      check(!isRecording && recordingStartError != "RECORDING_STARTING") { "Stop recording before taking a photo." }
      val device = camera ?: error("Camera preview is not ready.")
      val active = session ?: error("Camera session is not ready.")
      val reader = photoReader?.takeIf { !photoDisabled } ?: error("Still photo capture is not supported by this camera on this device.")
      val characteristics = camChars(device.id)
      val latch = CountDownLatch(1)
      var bytes: ByteArray? = null
      var failure: String? = null
      reader.setOnImageAvailableListener({ source ->
        var image: Image? = null
        try {
          image = source.acquireLatestImage()
          if (image != null) {
            val buffer = image.planes[0].buffer
            val data = ByteArray(buffer.remaining()); buffer.get(data)
            bytes = data; latch.countDown()
          }
        } catch (e: Exception) { failure = e.message ?: "Unable to read the captured image."; latch.countDown() }
        finally { image?.close() }
      }, cameraHandler)
      try {
        val sensorOrientation = characteristics.get(CameraCharacteristics.SENSOR_ORIENTATION) ?: 90
        val facingFront = characteristics.get(CameraCharacteristics.LENS_FACING) == CameraCharacteristics.LENS_FACING_FRONT
        val deviceDegrees = getEffectiveDeviceDegrees()
        val jpegOrientation = if (facingFront) (sensorOrientation + deviceDegrees) % 360
          else (sensorOrientation - deviceDegrees + 360) % 360
        val builder = device.createCaptureRequest(CameraDevice.TEMPLATE_STILL_CAPTURE).apply {
          addTarget(reader.surface)
          configureManualControls(this, device.id, still = true)
          val afModes = characteristics.get(CameraCharacteristics.CONTROL_AF_AVAILABLE_MODES)?.toList().orEmpty()
          if (manualFocus == null && afModes.contains(CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_PICTURE)) {
            set(CaptureRequest.CONTROL_AF_MODE, CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_PICTURE)
          }
          set(CaptureRequest.JPEG_ORIENTATION, jpegOrientation)
          set(CaptureRequest.JPEG_QUALITY, 95.toByte())
        }
        active.capture(builder.build(), object : CameraCaptureSession.CaptureCallback() {
          override fun onCaptureFailed(session: CameraCaptureSession, request: CaptureRequest, f: CaptureFailure) {
            failure = "Camera failed to capture the photo (reason ${f.reason})."; latch.countDown()
          }
        }, cameraHandler)
        if (!latch.await(8, TimeUnit.SECONDS)) error("Timed out waiting for the photo. Try again.")
        failure?.let { error(it) }
        val data = bytes ?: error("No image data was produced.")
        val dir = context.getExternalFilesDir(Environment.DIRECTORY_PICTURES) ?: context.filesDir
        val name = "CineCraft_${SimpleDateFormat("yyyyMMdd_HHmmss_SSS", Locale.US).format(Date())}.jpg"
        val file = File(dir, name)
        file.writeBytes(data)
        val bounds = android.graphics.BitmapFactory.Options().apply { inJustDecodeBounds = true }
        android.graphics.BitmapFactory.decodeByteArray(data, 0, data.size, bounds)
        val result = mutableMapOf<String, Any>(
          "uri" to "file://${file.absolutePath}", "width" to bounds.outWidth, "height" to bounds.outHeight,
          "bytes" to data.size.toLong(), "rotationDegrees" to jpegOrientation, "format" to "jpeg",
        )
        val shouldSaveGallery = options == null || !options.hasKey("saveToGallery") || options.getBoolean("saveToGallery")
        if (shouldSaveGallery) {
          if (Build.VERSION.SDK_INT >= 29) {
            try {
              val values = android.content.ContentValues().apply {
                put(android.provider.MediaStore.Images.Media.DISPLAY_NAME, name)
                put(android.provider.MediaStore.Images.Media.MIME_TYPE, "image/jpeg")
                put(android.provider.MediaStore.Images.Media.RELATIVE_PATH, "Pictures/CineCraft")
              }
              val resolver = context.contentResolver
              val target = resolver.insert(android.provider.MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values)
              if (target != null) {
                resolver.openOutputStream(target)?.use { it.write(data) }
                result["galleryUri"] = target.toString()
              }
            } catch (e: Exception) { result["galleryError"] = e.message ?: "Gallery save failed." }
          }
        }
        // One copy only: once the photo is in the phone's gallery the app's private copy is deleted, so
        // the gallery is the single source of truth (deleting it there removes it from the app too).
        (result["galleryUri"] as? String)?.let { g ->
          if (file.delete()) result["uri"] = g
        }
        return result
      } finally {
        reader.setOnImageAvailableListener(null, null)
      }
    }

    private fun configureManualControls(builder: CaptureRequest.Builder, id: String, still: Boolean = false) {
      val c = camChars(id)
      val isoRange = c.get(CameraCharacteristics.SENSOR_INFO_SENSITIVITY_RANGE)
      val exposureRange = c.get(CameraCharacteristics.SENSOR_INFO_EXPOSURE_TIME_RANGE)
      val minFocus = c.get(CameraCharacteristics.LENS_INFO_MINIMUM_FOCUS_DISTANCE) ?: 0f
      val manualSensor = (c.get(CameraCharacteristics.REQUEST_AVAILABLE_CAPABILITIES)
        ?.contains(CameraCharacteristics.REQUEST_AVAILABLE_CAPABILITIES_MANUAL_SENSOR) == true)
      builder.set(CaptureRequest.CONTROL_MODE, CameraMetadata.CONTROL_MODE_AUTO)
      val eisModes = c.get(CameraCharacteristics.CONTROL_AVAILABLE_VIDEO_STABILIZATION_MODES)?.toList().orEmpty()
      val oisModes = c.get(CameraCharacteristics.LENS_INFO_AVAILABLE_OPTICAL_STABILIZATION)?.toList().orEmpty()
      if (eisModes.isNotEmpty()) {
        builder.set(CaptureRequest.CONTROL_VIDEO_STABILIZATION_MODE,
          if (videoStabilizationEnabled && !highResRecording && eisModes.contains(CaptureRequest.CONTROL_VIDEO_STABILIZATION_MODE_ON))
            CaptureRequest.CONTROL_VIDEO_STABILIZATION_MODE_ON else CaptureRequest.CONTROL_VIDEO_STABILIZATION_MODE_OFF)
      }
      if (oisModes.isNotEmpty()) {
        builder.set(CaptureRequest.LENS_OPTICAL_STABILIZATION_MODE,
          if (opticalStabilizationEnabled && oisModes.contains(CaptureRequest.LENS_OPTICAL_STABILIZATION_MODE_ON))
            CaptureRequest.LENS_OPTICAL_STABILIZATION_MODE_ON else CaptureRequest.LENS_OPTICAL_STABILIZATION_MODE_OFF)
      }
      if (manualSensor && !still && motionSharpActive() && isoRange != null && exposureRange != null) {
        val capNs = 1_000_000_000L / (2L * motionSharpFps)
        if (spIso == null) {
          // Start from what auto exposure was doing, traded into ISO at the 180° shutter.
          val aIso = lastAutoIso ?: 400; val aExp = lastAutoExposureNs ?: capNs
          spIso = (aIso.toDouble() * aExp / capNs).toInt().coerceIn(isoRange.lower, isoRange.upper)
          spExposureNs = capNs
        }
        builder.set(CaptureRequest.CONTROL_AE_MODE, CaptureRequest.CONTROL_AE_MODE_OFF)
        builder.set(CaptureRequest.SENSOR_SENSITIVITY, spIso!!.coerceIn(isoRange.lower, isoRange.upper))
        builder.set(CaptureRequest.SENSOR_EXPOSURE_TIME, spExposureNs.coerceIn(exposureRange.lower, exposureRange.upper))
        builder.set(CaptureRequest.SENSOR_FRAME_DURATION, 1_000_000_000L / motionSharpFps)
      } else if (manualSensor && (manualIso != null || manualExposureNs != null)) {
        builder.set(CaptureRequest.CONTROL_AE_MODE, CaptureRequest.CONTROL_AE_MODE_OFF)
        val effectiveIso = manualIso ?: 400
        val effectiveExposure = manualExposureNs ?: 16_666_666L
        isoRange?.let { builder.set(CaptureRequest.SENSOR_SENSITIVITY, effectiveIso.coerceIn(it.lower, it.upper)) }
        exposureRange?.let { builder.set(CaptureRequest.SENSOR_EXPOSURE_TIME, effectiveExposure.coerceIn(it.lower, it.upper)) }
      } else {
        builder.set(CaptureRequest.CONTROL_AE_MODE, CaptureRequest.CONTROL_AE_MODE_ON)
      }
      if (minFocus > 0f && manualFocus != null) {
        builder.set(CaptureRequest.CONTROL_AF_MODE, CaptureRequest.CONTROL_AF_MODE_OFF)
        builder.set(CaptureRequest.LENS_FOCUS_DISTANCE, (manualFocus!! * minFocus).coerceIn(0f, minFocus))
      } else {
        builder.set(CaptureRequest.CONTROL_AF_MODE, CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_VIDEO)
      }
      // CapCut filter effects & color grading
      val availableEffects = c.get(CameraCharacteristics.CONTROL_AVAILABLE_EFFECTS)?.toList().orEmpty()
      if (filterEffectMode != CaptureRequest.CONTROL_EFFECT_MODE_OFF && availableEffects.contains(filterEffectMode)) {
        builder.set(CaptureRequest.CONTROL_EFFECT_MODE, filterEffectMode)
      } else {
        builder.set(CaptureRequest.CONTROL_EFFECT_MODE, CaptureRequest.CONTROL_EFFECT_MODE_OFF)
      }

      // White Balance & Color Correction
      // When in Log mode or default/auto mode, use factory-calibrated hardware AWB for pure color neutrality (zero green tint).
      val isLog = !activeLogProfile.isNullOrBlank() && activeLogProfile != "off" && activeLogProfile != "none"
      if (manualWbKelvin != null) {
        val kelvin = manualWbKelvin!!.coerceIn(2500, 8000)
        val awbModes = c.get(CameraCharacteristics.CONTROL_AWB_AVAILABLE_MODES)?.toList().orEmpty()
        val targetMode = when {
          kelvin <= 3400 && awbModes.contains(CaptureRequest.CONTROL_AWB_MODE_INCANDESCENT) -> CaptureRequest.CONTROL_AWB_MODE_INCANDESCENT
          kelvin in 3401..4400 && awbModes.contains(CaptureRequest.CONTROL_AWB_MODE_WARM_FLUORESCENT) -> CaptureRequest.CONTROL_AWB_MODE_WARM_FLUORESCENT
          kelvin in 4401..5100 && awbModes.contains(CaptureRequest.CONTROL_AWB_MODE_FLUORESCENT) -> CaptureRequest.CONTROL_AWB_MODE_FLUORESCENT
          kelvin in 5101..6100 && awbModes.contains(CaptureRequest.CONTROL_AWB_MODE_DAYLIGHT) -> CaptureRequest.CONTROL_AWB_MODE_DAYLIGHT
          kelvin in 6101..7200 && awbModes.contains(CaptureRequest.CONTROL_AWB_MODE_CLOUDY_DAYLIGHT) -> CaptureRequest.CONTROL_AWB_MODE_CLOUDY_DAYLIGHT
          kelvin > 7200 && awbModes.contains(CaptureRequest.CONTROL_AWB_MODE_SHADE) -> CaptureRequest.CONTROL_AWB_MODE_SHADE
          else -> CaptureRequest.CONTROL_AWB_MODE_AUTO
        }
        builder.set(CaptureRequest.CONTROL_AWB_MODE, targetMode)
      } else {
        // Factory-calibrated AWB stays on for every look: creative colour comes from tone curves,
        // never from overriding sensor gains (which produced device-dependent green/magenta casts).
        builder.set(CaptureRequest.CONTROL_AWB_MODE, CaptureRequest.CONTROL_AWB_MODE_AUTO)
      }
      // FAST / HIGH_QUALITY are supported by every Camera2 device; explicitly set so a stale
      // TRANSFORM_MATRIX from older builds of this request can never leak into the pipeline.
      builder.set(CaptureRequest.COLOR_CORRECTION_MODE,
        if (still) CaptureRequest.COLOR_CORRECTION_MODE_HIGH_QUALITY else CaptureRequest.COLOR_CORRECTION_MODE_FAST)
      // B&W / sepia: colour matrix path (works even where the ISP ignores CONTROL_EFFECT_MODE).
      applyColorMatrixLook(builder, c)

      if (aeLocked) {
        builder.set(CaptureRequest.CONTROL_AE_LOCK, true)
      } else {
        builder.set(CaptureRequest.CONTROL_AE_LOCK, false)
      }
      val flashSupported = c.get(CameraCharacteristics.FLASH_INFO_AVAILABLE) ?: false
      if (flashSupported) {
        when (flashMode) {
          "torch" -> {
            builder.set(CaptureRequest.FLASH_MODE, CaptureRequest.FLASH_MODE_TORCH)
          }
          "on" -> {
            builder.set(CaptureRequest.CONTROL_AE_MODE, CaptureRequest.CONTROL_AE_MODE_ON_ALWAYS_FLASH)
          }
          "auto" -> {
            builder.set(CaptureRequest.CONTROL_AE_MODE, CaptureRequest.CONTROL_AE_MODE_ON_AUTO_FLASH)
          }
          else -> {
            builder.set(CaptureRequest.FLASH_MODE, CaptureRequest.FLASH_MODE_OFF)
          }
        }
      }
      if (filterExposureComp != null && (manualIso == null && manualExposureNs == null)) {
        val compRange = c.get(CameraCharacteristics.CONTROL_AE_COMPENSATION_RANGE)
        val compStep = c.get(CameraCharacteristics.CONTROL_AE_COMPENSATION_STEP)?.toDouble() ?: 0.0
        if (compRange != null && compStep > 0.0) {
          // JS speaks EV stops; the ISP speaks compensation steps (typically 1/3 or 1/6 EV).
          val steps = Math.round(filterExposureComp!! / compStep).toInt()
          builder.set(CaptureRequest.CONTROL_AE_EXPOSURE_COMPENSATION, steps.coerceIn(compRange.lower, compRange.upper))
        }
      }
      // ── Tone pipeline: LOG curve > creative filter curve > stock ISP tonemap ──
      // Builders are reused for the repeating preview request, so every branch must explicitly
      // restore the modes it does not use (otherwise LOG's flat curve / disabled sharpening leaks).
      val toneModes = c.get(CameraCharacteristics.TONEMAP_AVAILABLE_TONE_MAP_MODES)?.toList().orEmpty()
      val maxCurvePoints = c.get(CameraCharacteristics.TONEMAP_MAX_CURVE_POINTS) ?: 0
      val curveSupported = toneModes.contains(CaptureRequest.TONEMAP_MODE_CONTRAST_CURVE) && maxCurvePoints >= 2
      val edgeModes = c.get(CameraCharacteristics.EDGE_AVAILABLE_EDGE_MODES)?.toList().orEmpty()
      val nrModes = c.get(CameraCharacteristics.NOISE_REDUCTION_AVAILABLE_NOISE_REDUCTION_MODES)?.toList().orEmpty()
      val qualityEdge = if (still && edgeModes.contains(CaptureRequest.EDGE_MODE_HIGH_QUALITY)) CaptureRequest.EDGE_MODE_HIGH_QUALITY
        else if (edgeModes.contains(CaptureRequest.EDGE_MODE_FAST)) CaptureRequest.EDGE_MODE_FAST else null
      val qualityNr = if (still && nrModes.contains(CaptureRequest.NOISE_REDUCTION_MODE_HIGH_QUALITY)) CaptureRequest.NOISE_REDUCTION_MODE_HIGH_QUALITY
        else if (nrModes.contains(CaptureRequest.NOISE_REDUCTION_MODE_FAST)) CaptureRequest.NOISE_REDUCTION_MODE_FAST else null
      val stockTonemap = when {
        still && toneModes.contains(CaptureRequest.TONEMAP_MODE_HIGH_QUALITY) -> CaptureRequest.TONEMAP_MODE_HIGH_QUALITY
        toneModes.contains(CaptureRequest.TONEMAP_MODE_FAST) -> CaptureRequest.TONEMAP_MODE_FAST
        toneModes.contains(CaptureRequest.TONEMAP_MODE_HIGH_QUALITY) -> CaptureRequest.TONEMAP_MODE_HIGH_QUALITY
        else -> null
      }
      val creativeCurve = filterToneCurve
      if (isLog) {
        if (curveSupported) {
          builder.set(CaptureRequest.TONEMAP_MODE, CaptureRequest.TONEMAP_MODE_CONTRAST_CURVE)
          builder.set(CaptureRequest.TONEMAP_CURVE, buildLogTonemapCurve(activeLogProfile!!, maxCurvePoints))
        } else {
          stockTonemap?.let { builder.set(CaptureRequest.TONEMAP_MODE, it) }
        }
        if (edgeModes.contains(CaptureRequest.EDGE_MODE_OFF)) {
          builder.set(CaptureRequest.EDGE_MODE, CaptureRequest.EDGE_MODE_OFF)
        }
        if (nrModes.contains(CaptureRequest.NOISE_REDUCTION_MODE_MINIMAL)) {
          builder.set(CaptureRequest.NOISE_REDUCTION_MODE, CaptureRequest.NOISE_REDUCTION_MODE_MINIMAL)
        }
      } else {
        if (creativeCurve != null && curveSupported) {
          builder.set(CaptureRequest.TONEMAP_MODE, CaptureRequest.TONEMAP_MODE_CONTRAST_CURVE)
          builder.set(CaptureRequest.TONEMAP_CURVE, android.hardware.camera2.params.TonemapCurve(
            fitCurve(creativeCurve.first, maxCurvePoints),
            fitCurve(creativeCurve.second, maxCurvePoints),
            fitCurve(creativeCurve.third, maxCurvePoints)))
        } else {
          stockTonemap?.let { builder.set(CaptureRequest.TONEMAP_MODE, it) }
        }
        qualityEdge?.let { builder.set(CaptureRequest.EDGE_MODE, it) }
        qualityNr?.let { builder.set(CaptureRequest.NOISE_REDUCTION_MODE, it) }
      }
      applyZoomTo(builder, c)
    }

    /** Resamples an arbitrary [in,out,...] curve onto evenly spaced inputs (see uniformCurvePoints). */
    private fun fitCurve(curve: FloatArray, maxPoints: Int): FloatArray {
      val n = uniformCurvePoints(maxPoints)
      val count = curve.size / 2
      val out = FloatArray(n * 2)
      var seg = 0
      for (i in 0 until n) {
        val xOut = i.toFloat() / (n - 1)
        // JS curves are defined on linear input; look them up at the linear value this HAL input means.
        val x = curveInputToLinear(xOut.toDouble()).toFloat()
        while (seg < count - 2 && curve[(seg + 1) * 2] < x) seg++
        val x0 = curve[seg * 2]; val y0 = curve[seg * 2 + 1]
        val x1 = curve[(seg + 1) * 2]; val y1 = curve[(seg + 1) * 2 + 1]
        val t = if (x1 > x0) ((x - x0) / (x1 - x0)).coerceIn(0f, 1f) else 0f
        out[i * 2] = xOut
        out[i * 2 + 1] = y0 + (y1 - y0) * t
      }
      return out
    }

    /** Parses and sanitises a JS tone curve: monotonic inputs from 0 to 1, outputs clamped to [0,1]. */
    private fun parseCurveChannel(array: com.facebook.react.bridge.ReadableArray?): FloatArray? {
      if (array == null || array.size() < 4 || array.size() % 2 != 0) return null
      val out = FloatArray(array.size())
      var lastIn = -1f
      for (i in 0 until array.size() / 2) {
        val x = array.getDouble(i * 2).toFloat().coerceIn(0f, 1f)
        if (x <= lastIn) return null
        lastIn = x
        out[i * 2] = x
        out[i * 2 + 1] = array.getDouble(i * 2 + 1).toFloat().coerceIn(0f, 1f)
      }
      if (out[0] != 0f || out[out.size - 2] != 1f) return null
      return out
    }

    private fun kelvinToGains(k: Int): android.hardware.camera2.params.RggbChannelVector {
      val t = k / 100.0
      val red = if (t <= 66) 1.0 else (1.292936186 * Math.pow(t - 60, -0.1332047592))
      val blue = if (t >= 66) 1.0 else (0.543206789 * Math.log(t - 10) - 1.196254089)
      val green = 1.0
      return android.hardware.camera2.params.RggbChannelVector(
        red.toFloat().coerceIn(1f, 8f), green.toFloat(),
        green.toFloat(), blue.toFloat().coerceIn(1f, 8f))
    }



    @Synchronized fun applyStabilization(videoEnabled: Boolean, opticalEnabled: Boolean) {
      val device = camera ?: error("Camera preview is not ready.")
      val characteristics = camChars(device.id)
      val builder = activeBuilder ?: error("Capture request is not ready.")
      val eisModes = characteristics.get(CameraCharacteristics.CONTROL_AVAILABLE_VIDEO_STABILIZATION_MODES)?.toList().orEmpty()
      val oisModes = characteristics.get(CameraCharacteristics.LENS_INFO_AVAILABLE_OPTICAL_STABILIZATION)?.toList().orEmpty()
      if (videoEnabled && !eisModes.contains(CaptureRequest.CONTROL_VIDEO_STABILIZATION_MODE_ON)) {
        throw IllegalArgumentException("Electronic video stabilization is not supported by this camera.")
      }
      if (opticalEnabled && !oisModes.contains(CaptureRequest.LENS_OPTICAL_STABILIZATION_MODE_ON)) {
        throw IllegalArgumentException("Optical stabilization is not supported by this camera.")
      }
      videoStabilizationEnabled = videoEnabled
      opticalStabilizationEnabled = opticalEnabled
      if (eisModes.isNotEmpty()) {
        builder.set(CaptureRequest.CONTROL_VIDEO_STABILIZATION_MODE,
          if (videoStabilizationEnabled) CaptureRequest.CONTROL_VIDEO_STABILIZATION_MODE_ON else CaptureRequest.CONTROL_VIDEO_STABILIZATION_MODE_OFF)
      }
      if (oisModes.isNotEmpty()) {
        builder.set(CaptureRequest.LENS_OPTICAL_STABILIZATION_MODE,
          if (opticalStabilizationEnabled) CaptureRequest.LENS_OPTICAL_STABILIZATION_MODE_ON else CaptureRequest.LENS_OPTICAL_STABILIZATION_MODE_OFF)
      }
      val current = session ?: error("Capture session is not ready.")
      current.setRepeatingRequest(builder.build(), telemetryCallback, cameraHandler)
    }

    private var zoomRamp: Runnable? = null
    private var focusRamp: Runnable? = null
    @Volatile private var lastFocusDiopters: Float? = null

    /** Current lens position as 0 (infinity) … 1 (closest), whether AF or MF is driving it. */
    fun currentFocusNormalized(): Float? {
      val device = camera ?: return null
      val minFocus = camChars(device.id).get(CameraCharacteristics.LENS_INFO_MINIMUM_FOCUS_DISTANCE) ?: 0f
      val d = lastFocusDiopters ?: return null
      return if (minFocus > 0f) (d / minFocus).coerceIn(0f, 1f) else null
    }

    /**
     * Rack focus: glides the lens from A to B (0 = ∞ … 1 = closest) with an ease-in-out curve,
     * ~60 steps/s on the camera thread. Works in preview and while recording. Leaves the lens in MF at B.
     */
    fun rackFocus(from: Float, to: Float, durationMs: Int) {
      val device = camera ?: error("Camera preview is not ready.")
      val minFocus = camChars(device.id).get(CameraCharacteristics.LENS_INFO_MINIMUM_FOCUS_DISTANCE) ?: 0f
      check(minFocus > 0f) { "This lens has fixed focus." }
      cameraHandler.post {
        focusRamp?.let { cameraHandler.removeCallbacks(it) }
        val a = from.coerceIn(0f, 1f); val b = to.coerceIn(0f, 1f)
        val startedAt = android.os.SystemClock.uptimeMillis()
        val ramp = object : Runnable {
          override fun run() {
            val t = if (durationMs <= 0) 1f else ((android.os.SystemClock.uptimeMillis() - startedAt).toFloat() / durationMs).coerceIn(0f, 1f)
            val eased = t * t * t * (t * (t * 6f - 15f) + 10f) // smootherstep: gentle start and landing
            manualFocus = a + (b - a) * eased
            val builder = activeBuilder; val current = session
            if (builder != null && current != null) {
              runCatching {
                builder.set(CaptureRequest.CONTROL_AF_MODE, CaptureRequest.CONTROL_AF_MODE_OFF)
                builder.set(CaptureRequest.LENS_FOCUS_DISTANCE, manualFocus!! * minFocus)
                current.setRepeatingRequest(builder.build(), telemetryCallback, cameraHandler)
              }
            }
            if (t < 1f) cameraHandler.postDelayed(this, 33L) else focusRamp = null
          }
        }
        focusRamp = ramp
        ramp.run()
      }
    }

    /**
     * Sets zoom. With durationMs > 0 the zoom glides natively on the camera thread (~60 steps/s,
     * ease-out, log-space so 1x→2x feels the same as 2x→4x) — smooth like a cinema lens, zero JS work.
     */
    fun applyZoom(requestedFactor: Float, durationMs: Int = 0) {
      camera ?: error("Camera preview is not ready.")
      cameraHandler.post {
        zoomRamp?.let { cameraHandler.removeCallbacks(it) }
        zoomRamp = null
        val start = currentZoomFactor.coerceAtLeast(0.1f)
        val target = requestedFactor.coerceAtLeast(0.1f)
        if (durationMs <= 0 || kotlin.math.abs(target - start) < 0.01f) {
          currentZoomFactor = target
          pushZoom()
          return@post
        }
        val startedAt = android.os.SystemClock.uptimeMillis()
        val ramp = object : Runnable {
          override fun run() {
            val t = ((android.os.SystemClock.uptimeMillis() - startedAt).toFloat() / durationMs).coerceIn(0f, 1f)
            // Short taps: quick ease-out. Long cinematic pushes (≥1.5 s): smootherstep S-curve, like a dolly
            // that starts and lands gently with no visible jerk.
            val eased = if (durationMs >= 1500) t * t * t * (t * (t * 6f - 15f) + 10f)
              else 1f - (1f - t) * (1f - t) * (1f - t)
            currentZoomFactor = (start * Math.pow((target / start).toDouble(), eased.toDouble())).toFloat()
            pushZoom()
            // Step at ~frame cadence: faster updates only queue extra requests in the HAL and cause judder.
            if (t < 1f) cameraHandler.postDelayed(this, if (durationMs >= 1500) 33L else 16L) else zoomRamp = null
          }
        }
        zoomRamp = ramp
        ramp.run()
      }
    }

    /** Camera thread only. */
    private fun pushZoom() {
      val device = camera ?: return
      val builder = activeBuilder ?: return
      val current = session ?: return
      try {
        applyZoomTo(builder, camChars(device.id))
        current.setRepeatingRequest(builder.build(), telemetryCallback, cameraHandler)
      } catch (_: Exception) {}
    }

    /** Applies the persisted zoom to any request (preview, record, still) so every output matches the viewfinder. */
    private fun applyZoomTo(builder: CaptureRequest.Builder, characteristics: CameraCharacteristics) {
      val maxZoom = (characteristics.get(CameraCharacteristics.SCALER_AVAILABLE_MAX_DIGITAL_ZOOM) ?: 1f).coerceAtLeast(1f)
      val ratioRange = if (Build.VERSION.SDK_INT >= 30) characteristics.get(CameraCharacteristics.CONTROL_ZOOM_RATIO_RANGE) else null
      if (Build.VERSION.SDK_INT >= 30 && ratioRange != null) {
        // Full hardware range — includes sub-1x ultra-wide on supported devices
        builder.set(CaptureRequest.CONTROL_ZOOM_RATIO, currentZoomFactor.coerceIn(ratioRange.lower, ratioRange.upper))
      } else if (currentZoomFactor > 1f) {
        applyCropZoom(builder, characteristics, currentZoomFactor.coerceIn(1f, maxZoom))
      } else {
        characteristics.get(CameraCharacteristics.SENSOR_INFO_ACTIVE_ARRAY_SIZE)?.let {
          builder.set(CaptureRequest.SCALER_CROP_REGION, android.graphics.Rect(it))
        }
      }
    }

    private fun applyCropZoom(builder: CaptureRequest.Builder, characteristics: CameraCharacteristics, factor: Float) {
      val active = characteristics.get(CameraCharacteristics.SENSOR_INFO_ACTIVE_ARRAY_SIZE)
        ?: error("Camera does not report an active sensor array for zoom.")
      val cropWidth = (active.width() / factor).toInt().coerceAtLeast(1)
      val cropHeight = (active.height() / factor).toInt().coerceAtLeast(1)
      val left = active.left + (active.width() - cropWidth) / 2
      val top = active.top + (active.height() - cropHeight) / 2
      builder.set(CaptureRequest.SCALER_CROP_REGION,
        android.graphics.Rect(left, top, left + cropWidth, top + cropHeight))
    }

    /**
     * Maps a tap on the (portrait, fitted) preview to sensor coordinates.
     * - Uses the DISPLAY rotation (the window never rotates), not how the phone is held: the old code used
     *   the device tilt, so holding the phone sideways sent focus to the wrong place.
     * - Front camera preview is mirrored, so x is mirrored first.
     * - The preview stream only covers a centred crop of the sensor (e.g. 16:9 of a 4:3 sensor); taps are
     *   mapped into that visible region, not the whole array (which pushed points towards the edges).
     */
    private fun mapNormalizedToSensor(normX: Float, normY: Float, cropRect: Rect, sensorOrientation: Int, isFront: Boolean): Point {
      var nx = normX.coerceIn(0f, 1f)
      val ny = normY.coerceIn(0f, 1f)
      if (isFront) nx = 1f - nx
      val wm = context.getSystemService(Context.WINDOW_SERVICE) as? android.view.WindowManager
      @Suppress("DEPRECATION")
      val displayDeg = when (wm?.defaultDisplay?.rotation ?: Surface.ROTATION_0) {
        Surface.ROTATION_90 -> 90; Surface.ROTATION_180 -> 180; Surface.ROTATION_270 -> 270; else -> 0
      }
      val rotation = if (isFront) (sensorOrientation + displayDeg) % 360 else (sensorOrientation - displayDeg + 360) % 360
      val (sx, sy) = when (rotation) {
        90 -> ny to (1f - nx)
        180 -> (1f - nx) to (1f - ny)
        270 -> (1f - ny) to nx
        else -> nx to ny
      }
      // Region of the sensor the preview actually shows (centre crop to the preview stream's aspect).
      val streamAspect = maxOf(previewSize.width, previewSize.height).toFloat() / minOf(previewSize.width, previewSize.height)
      val cropAspect = cropRect.width().toFloat() / cropRect.height()
      var vw = cropRect.width().toFloat(); var vh = cropRect.height().toFloat()
      if (cropAspect > streamAspect) vw = vh * streamAspect else vh = vw / streamAspect
      val vl = cropRect.left + (cropRect.width() - vw) / 2f
      val vt = cropRect.top + (cropRect.height() - vh) / 2f
      val px = (vl + sx * vw).toInt().coerceIn(cropRect.left, cropRect.right)
      val py = (vt + sy * vh).toInt().coerceIn(cropRect.top, cropRect.bottom)
      return Point(px, py)
    }

    @Synchronized fun triggerTapToFocus(normX: Float, normY: Float) {
      val device = camera ?: return
      val builder = activeBuilder ?: return
      val current = session ?: return
      val characteristics = camChars(device.id)

      val active = characteristics.get(CameraCharacteristics.SENSOR_INFO_ACTIVE_ARRAY_SIZE)
        ?: Rect(0, 0, 1920, 1080)
      val cropRect = if (Build.VERSION.SDK_INT >= 30 && builder.get(CaptureRequest.CONTROL_ZOOM_RATIO) != null) {
        active
      } else {
        builder.get(CaptureRequest.SCALER_CROP_REGION) ?: active
      }

      val sensorOrientation = characteristics.get(CameraCharacteristics.SENSOR_ORIENTATION) ?: 90
      val isFront = characteristics.get(CameraCharacteristics.LENS_FACING) == CameraCharacteristics.LENS_FACING_FRONT

      val point = mapNormalizedToSensor(normX, normY, cropRect, sensorOrientation, isFront)
      val boxW = (cropRect.width() * 0.10f).toInt().coerceAtLeast(50)
      val boxH = (cropRect.height() * 0.10f).toInt().coerceAtLeast(50)
      val left = (point.x - boxW / 2).coerceIn(cropRect.left, (cropRect.right - boxW).coerceAtLeast(cropRect.left))
      val top = (point.y - boxH / 2).coerceIn(cropRect.top, (cropRect.bottom - boxH).coerceAtLeast(cropRect.top))
      val right = (left + boxW).coerceAtMost(cropRect.right)
      val bottom = (top + boxH).coerceAtMost(cropRect.bottom)
      val meteringRect = MeteringRectangle(left, top, right - left, bottom - top, MeteringRectangle.METERING_WEIGHT_MAX)

      val maxAf = characteristics.get(CameraCharacteristics.CONTROL_MAX_REGIONS_AF) ?: 0
      val maxAe = characteristics.get(CameraCharacteristics.CONTROL_MAX_REGIONS_AE) ?: 0

      if (maxAf > 0) {
        builder.set(CaptureRequest.CONTROL_AF_REGIONS, arrayOf(meteringRect))
      }
      if (maxAe > 0) {
        builder.set(CaptureRequest.CONTROL_AE_REGIONS, arrayOf(meteringRect))
      }

      manualFocus = null
      // A tap / reset always wins over a running rack-focus pull.
      focusRamp?.let { cameraHandler.removeCallbacks(it) }; focusRamp = null
      val afModes = characteristics.get(CameraCharacteristics.CONTROL_AF_AVAILABLE_MODES)?.toList().orEmpty()
      if (afModes.contains(CaptureRequest.CONTROL_AF_MODE_AUTO)) {
        builder.set(CaptureRequest.CONTROL_AF_MODE, CaptureRequest.CONTROL_AF_MODE_AUTO)
      }
      builder.set(CaptureRequest.CONTROL_AF_TRIGGER, CaptureRequest.CONTROL_AF_TRIGGER_START)
      current.capture(builder.build(), null, cameraHandler)

      builder.set(CaptureRequest.CONTROL_AF_TRIGGER, CaptureRequest.CONTROL_AF_TRIGGER_IDLE)
      current.setRepeatingRequest(builder.build(), telemetryCallback, cameraHandler)
    }

    @Synchronized fun resetFocus() {
      val device = camera ?: return
      val builder = activeBuilder ?: return
      val current = session ?: return
      val characteristics = camChars(device.id)
      val maxAf = characteristics.get(CameraCharacteristics.CONTROL_MAX_REGIONS_AF) ?: 0
      val maxAe = characteristics.get(CameraCharacteristics.CONTROL_MAX_REGIONS_AE) ?: 0

      builder.set(CaptureRequest.CONTROL_AF_TRIGGER, CaptureRequest.CONTROL_AF_TRIGGER_CANCEL)
      current.capture(builder.build(), null, cameraHandler)

      builder.set(CaptureRequest.CONTROL_AF_TRIGGER, CaptureRequest.CONTROL_AF_TRIGGER_IDLE)
      if (maxAf > 0) builder.set(CaptureRequest.CONTROL_AF_REGIONS, null)
      if (maxAe > 0) builder.set(CaptureRequest.CONTROL_AE_REGIONS, null)

      manualFocus = null
      // A tap / reset always wins over a running rack-focus pull.
      focusRamp?.let { cameraHandler.removeCallbacks(it) }; focusRamp = null
      val afModes = characteristics.get(CameraCharacteristics.CONTROL_AF_AVAILABLE_MODES)?.toList().orEmpty()
      if (afModes.contains(CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_VIDEO)) {
        builder.set(CaptureRequest.CONTROL_AF_MODE, CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_VIDEO)
      } else if (afModes.contains(CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_PICTURE)) {
        builder.set(CaptureRequest.CONTROL_AF_MODE, CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_PICTURE)
      }
      current.setRepeatingRequest(builder.build(), telemetryCallback, cameraHandler)
    }

    @Synchronized fun applyControls(controls: com.facebook.react.bridge.ReadableMap) {
      if (controls.hasKey("resetFocus") && controls.getBoolean("resetFocus")) {
        camera ?: error("Camera preview is not ready.")
        resetFocus()
        return
      }
      if (controls.hasKey("tapFocusX") && controls.hasKey("tapFocusY")) {
        camera ?: error("Camera preview is not ready.")
        val tapX = controls.getDouble("tapFocusX").toFloat()
        val tapY = controls.getDouble("tapFocusY").toFloat()
        triggerTapToFocus(tapX, tapY)
        return
      }
      // State is stored FIRST, even if the camera is still opening / reconfiguring. Previously a
      // LOG (or filter) change made while the session was being rebuilt threw before it was saved,
      // so the button showed LOG but the camera kept recording standard Rec.709.
      if (controls.hasKey("iso")) {
        val isoVal = controls.getInt("iso")
        manualIso = if (isoVal <= 0) null else isoVal.coerceIn(50, 12800)
      }
      if (controls.hasKey("shutterMs")) {
        val shutterVal = controls.getDouble("shutterMs")
        manualExposureNs = if (shutterVal <= 0) null else (shutterVal * 1_000_000.0).toLong()
      }
      if (controls.hasKey("focus")) {
        val focusVal = controls.getDouble("focus")
        manualFocus = if (focusVal < 0) null else focusVal.toFloat().coerceIn(0f, 1f)
      }
      if (controls.hasKey("whiteBalanceKelvin")) {
        val wbVal = controls.getInt("whiteBalanceKelvin")
        manualWbKelvin = if (wbVal <= 0) null else wbVal
      }
      if (controls.hasKey("filterEffect")) {
        val effect = controls.getString("filterEffect") ?: "none"
        filterEffectMode = when (effect.lowercase()) {
          "mono" -> CaptureRequest.CONTROL_EFFECT_MODE_MONO
          "sepia" -> CaptureRequest.CONTROL_EFFECT_MODE_SEPIA
          "aqua" -> CaptureRequest.CONTROL_EFFECT_MODE_AQUA
          "negative" -> CaptureRequest.CONTROL_EFFECT_MODE_NEGATIVE
          "solarize" -> CaptureRequest.CONTROL_EFFECT_MODE_SOLARIZE
          else -> CaptureRequest.CONTROL_EFFECT_MODE_OFF
        }
      }
      if (controls.hasKey("colorGains")) {
        val gainsArray = controls.getArray("colorGains")
        if (gainsArray != null && gainsArray.size() >= 3) {
          val r = gainsArray.getDouble(0).toFloat().coerceIn(0.2f, 6.0f)
          val g = gainsArray.getDouble(1).toFloat().coerceIn(0.2f, 6.0f)
          val b = gainsArray.getDouble(2).toFloat().coerceIn(0.2f, 6.0f)
          filterColorGains = android.hardware.camera2.params.RggbChannelVector(r, g, g, b)
        } else {
          filterColorGains = null
        }
      }
      if (controls.hasKey("toneCurve")) {
        // Creative filters now grade through ISP tone curves and keep AWB running, so drop legacy raw gains.
        filterColorGains = null
        filterToneCurve = if (controls.isNull("toneCurve")) null else controls.getMap("toneCurve")?.let { map ->
          val r = parseCurveChannel(if (map.hasKey("r")) map.getArray("r") else null)
          val g = parseCurveChannel(if (map.hasKey("g")) map.getArray("g") else null)
          val b = parseCurveChannel(if (map.hasKey("b")) map.getArray("b") else null)
          if (r != null && g != null && b != null) Triple(r, g, b) else null
        }
      }
      if (controls.hasKey("exposureComp")) {
        filterExposureComp = controls.getDouble("exposureComp")
      }
      if (controls.hasKey("flashMode")) {
        flashMode = controls.getString("flashMode") ?: "off"
      }
      if (controls.hasKey("aeLocked")) {
        aeLocked = controls.getBoolean("aeLocked")
      }
      if (controls.hasKey("logProfile")) {
        val log = controls.getString("logProfile")
        activeLogProfile = if (log.isNullOrBlank() || log == "off" || log == "none") null else log
      }
      if (controls.hasKey("analysisEnabled")) {
        analysisEnabled = controls.getBoolean("analysisEnabled")
      }
      if (controls.hasKey("motionSharp")) {
        val on = controls.getBoolean("motionSharp")
        if (on != motionSharpRequested) spIso = null // re-seed from auto exposure next time
        motionSharpRequested = on
      }
      if (controls.hasKey("motionSharpFps")) motionSharpFps = controls.getInt("motionSharpFps").coerceIn(1, 240)
      if (manualIso != null || manualExposureNs != null) spIso = null
      // Apply on the camera thread: the same thread that builds sessions, so the request builder is
      // never mutated from two threads at once (that race made LOG apply only some of the time).
      cameraHandler.post { reapplyRepeatingRequest() }
    }

    @Volatile private var previewRatio = 16.0 / 9.0

    fun setPreviewAspect(aspect: String?) {
      val next = if (aspect == "4:3") 4.0 / 3.0 else 16.0 / 9.0
      if (kotlin.math.abs(next - previewRatio) < 0.01) return
      previewRatio = next
      // A new buffer shape needs a new session (never while recording; the recorder keeps 16:9).
      cameraHandler.post {
        if (camera != null && !isRecording && recordingStartError != "RECORDING_STARTING") createPreviewSession()
      }
    }

    fun setAnalysisActive(enabled: Boolean) {
      if (analysisEnabled == enabled) return
      analysisEnabled = enabled
      cameraHandler.post { reapplyRepeatingRequest() }
    }

    /** Rebuilds the repeating request from the current control state. Camera thread only. */
    private fun reapplyRepeatingRequest() {
      val device = camera ?: return
      val builder = activeBuilder ?: return
      val current = session ?: return
      try {
        val readerSurface = analysisReader?.surface
        if (!isRecording && analysisInSession && readerSurface != null) {
          if (wantsAnalysis()) builder.addTarget(readerSurface) else builder.removeTarget(readerSurface)
        }
        configureManualControls(builder, device.id)
        current.setRepeatingRequest(builder.build(), telemetryCallback, cameraHandler)
      } catch (e: Exception) {
        android.util.Log.w("CineCraft", "Could not apply camera controls: ${e.message}")
      }
    }

    @Synchronized fun startRecording(options: com.facebook.react.bridge.ReadableMap?): String {
      check(!isRecording && recordingStartError != "RECORDING_STARTING") { "A recording is already active or starting." }
      val attemptId = ++recordingAttemptId
      val startLatch = CountDownLatch(1)
      recordingStartError = "RECORDING_STARTING"
      val device = camera ?: run {
        recordingStartError = null
        error("Camera preview is not ready. Wait for the live preview before recording.")
      }
      val audioEnabled = options?.let { !it.hasKey("audioEnabled") || it.getBoolean("audioEnabled") } ?: true
      if (options != null) {
        if (options.hasKey("filterEffect")) {
          val effect = options.getString("filterEffect") ?: "none"
          filterEffectMode = when (effect.lowercase()) {
            "mono" -> CaptureRequest.CONTROL_EFFECT_MODE_MONO
            "sepia" -> CaptureRequest.CONTROL_EFFECT_MODE_SEPIA
            "aqua" -> CaptureRequest.CONTROL_EFFECT_MODE_AQUA
            "negative" -> CaptureRequest.CONTROL_EFFECT_MODE_NEGATIVE
            "solarize" -> CaptureRequest.CONTROL_EFFECT_MODE_SOLARIZE
            else -> CaptureRequest.CONTROL_EFFECT_MODE_OFF
          }
        }
        if (options.hasKey("logProfile")) {
          val log = options.getString("logProfile")
          activeLogProfile = if (log.isNullOrBlank() || log == "off" || log == "none") null else log
        }
        val isLogRec = !activeLogProfile.isNullOrBlank()
        if (!isLogRec && options.hasKey("colorGains")) {
          val gainsArray = options.getArray("colorGains")
          if (gainsArray != null && gainsArray.size() >= 3) {
            val r = gainsArray.getDouble(0).toFloat().coerceIn(0.2f, 6.0f)
            val g = gainsArray.getDouble(1).toFloat().coerceIn(0.2f, 6.0f)
            val b = gainsArray.getDouble(2).toFloat().coerceIn(0.2f, 6.0f)
            filterColorGains = android.hardware.camera2.params.RggbChannelVector(r, g, g, b)
          }
        } else if (isLogRec) {
          filterColorGains = null
        }
        if (options.hasKey("exposureComp")) {
          filterExposureComp = options.getDouble("exposureComp")
        }
      }
      if (audioEnabled && ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
        recordingStartError = null
        error("Microphone permission is required when audio recording is enabled.")
      }
      val characteristics = try {
        camChars(device.id)
      } catch (e: Exception) {
        recordingStartError = null
        throw e
      }
      val sizes = characteristics.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP)
        ?.getOutputSizes(MediaRecorder::class.java)?.toList().orEmpty()
      val requestedW = if (options?.hasKey("width") == true) options.getInt("width") else 1920
      val requestedH = if (options?.hasKey("height") == true) options.getInt("height") else 1080
      val exact = sizes.firstOrNull { it.width == requestedW && it.height == requestedH }
      if (exact == null && requestedW.toLong() * requestedH > 3840L * 2160) {
        recordingStartError = null
        error("This camera does not offer ${requestedW}×${requestedH} recording to apps. Try the main (1×) camera or 4K.")
      }
      val size = exact
        ?: sizes.filter { it.width <= requestedW && it.height <= requestedH }
          .maxByOrNull { it.width.toLong() * it.height }
        ?: sizes.minByOrNull { kotlin.math.abs(it.width.toLong() * it.height - requestedW.toLong() * requestedH) }
        ?: run { recordingStartError = null; error("This camera exposes no MediaRecorder output size.") }
      val requestedFps = if (options?.hasKey("fps") == true) options.getInt("fps").coerceIn(1, 120) else 30
      val supportedRanges = characteristics.get(CameraCharacteristics.CONTROL_AE_AVAILABLE_TARGET_FPS_RANGES)
        ?.toList().orEmpty()
      val fpsRange = supportedRanges.firstOrNull { it.lower == requestedFps && it.upper == requestedFps }
        ?: supportedRanges.filter { requestedFps in it.lower..it.upper }
          .minByOrNull { it.upper - it.lower }
        ?: supportedRanges.minByOrNull { kotlin.math.abs(it.upper - requestedFps) }
      val actualFps = if (fpsRange != null) requestedFps.coerceIn(fpsRange.lower, fpsRange.upper)
        else requestedFps.coerceIn(1, 30)
      var bitrate = if (options?.hasKey("bitrate") == true) options.getInt("bitrate").coerceIn(2_000_000, 150_000_000) else 12_000_000
      // Pick a codec the encoder can really run at this size and frame rate (8K is often HEVC-only).
      val wantHevc = options?.hasKey("codec") == true && options.getString("codec") == "HEVC"
      val hevcOk = VideoEncoders.supports(VideoEncoders.HEVC, size.width, size.height, actualFps)
      val avcOk = VideoEncoders.supports(VideoEncoders.H264, size.width, size.height, actualFps)
      val useHevc = when {
        wantHevc && hevcOk -> true
        !wantHevc && avcOk -> false
        hevcOk -> true
        avcOk -> false
        else -> {
          recordingStartError = null
          error("This phone's video encoder cannot record ${size.width}×${size.height} at $actualFps fps. Pick a lower frame rate or resolution.")
        }
      }
      val encMax = VideoEncoders.maxBitrate(if (useHevc) VideoEncoders.HEVC else VideoEncoders.H264, size.width, size.height)
      if (encMax > 0 && bitrate > encMax) bitrate = encMax
      // Electronic stabilisation is usually unavailable above 4K and makes the session fail on some phones.
      highResRecording = size.width.toLong() * size.height > 3840L * 2160
      val dir = context.getExternalFilesDir(Environment.DIRECTORY_MOVIES) ?: context.filesDir
      val file = File(dir, "CineCraft_${SimpleDateFormat("yyyyMMdd_HHmmss", Locale.US).format(Date())}.mp4")
      val mr = if (Build.VERSION.SDK_INT >= 31) MediaRecorder(context) else @Suppress("DEPRECATION") MediaRecorder()
      try {
        if (audioEnabled) mr.setAudioSource(MediaRecorder.AudioSource.MIC)
        mr.setVideoSource(MediaRecorder.VideoSource.SURFACE)
        mr.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
        mr.setOutputFile(file.absolutePath)
        if (useHevc && Build.VERSION.SDK_INT >= 24) {
          mr.setVideoEncoder(MediaRecorder.VideoEncoder.HEVC)
        } else {
          mr.setVideoEncoder(MediaRecorder.VideoEncoder.H264)
        }
        if (audioEnabled) {
          val requestedAudioInputId = options?.let { if (it.hasKey("audioInputId")) it.getString("audioInputId") else null }
          if (!requestedAudioInputId.isNullOrBlank()) {
            if (Build.VERSION.SDK_INT < 28) error("Explicit microphone routing requires Android 9 (API 28) or later.")
            val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as android.media.AudioManager
            val selectedInput = audioManager.getDevices(android.media.AudioManager.GET_DEVICES_INPUTS)
              .firstOrNull { it.id.toString() == requestedAudioInputId }
              ?: error("The selected audio input is no longer available. Refresh the input list.")
            if (!mr.setPreferredDevice(selectedInput)) error("Android rejected the preferred microphone route. Choose System default.")
          }
          val audioBitrate = options?.let { if (it.hasKey("audioBitrate")) it.getInt("audioBitrate") else 128_000 }
            ?.coerceIn(32_000, 320_000) ?: 128_000
          val audioSampleRate = options?.let { if (it.hasKey("audioSampleRate")) it.getInt("audioSampleRate") else 48_000 }
            ?.let { if (it == 44_100 || it == 48_000) it else 48_000 } ?: 48_000
          val audioChannels = options?.let { if (it.hasKey("audioChannels")) it.getInt("audioChannels") else 2 }
            ?.coerceIn(1, 2) ?: 2
          mr.setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
          mr.setAudioEncodingBitRate(audioBitrate)
          mr.setAudioSamplingRate(audioSampleRate)
          // MediaRecorder.setAudioChannels is available from API 29.
          if (Build.VERSION.SDK_INT >= 29) mr.setAudioChannels(audioChannels)
        }
        mr.setVideoSize(size.width, size.height)
        mr.setVideoFrameRate(actualFps)
        mr.setVideoEncodingBitRate(bitrate)
        val sensorOrientation = characteristics.get(CameraCharacteristics.SENSOR_ORIENTATION) ?: 90
        val facingFront = characteristics.get(CameraCharacteristics.LENS_FACING) == CameraCharacteristics.LENS_FACING_FRONT
        val deviceDegrees = getEffectiveDeviceDegrees()
        val totalRotation = if (facingFront) {
          (sensorOrientation + deviceDegrees) % 360
        } else {
          (sensorOrientation - deviceDegrees + 360) % 360
        }
        mr.setOrientationHint(totalRotation)
        mr.prepare()
        val preview = previewSurface() ?: error("Preview surface is unavailable.")
        val recordSurface = mr.surface
        val outputs = mutableListOf(preview, recordSurface)
        val request = device.createCaptureRequest(CameraDevice.TEMPLATE_RECORD).apply {
          addTarget(preview); addTarget(recordSurface)
          configureManualControls(this, device.id)
          if (fpsRange != null) set(CaptureRequest.CONTROL_AE_TARGET_FPS_RANGE, fpsRange)
        }
        activeBuilder = request
        session?.close()
        session = null
        analysisInSession = false
        device.openSession(outputs, object : CameraCaptureSession.StateCallback() {
          override fun onConfigured(configured: CameraCaptureSession) {
            if (attemptId != recordingAttemptId || recordingStartError != "RECORDING_STARTING") {
              configured.close()
              runCatching { mr.reset() }; runCatching { mr.release() }; file.delete()
              startLatch.countDown()
              return
            }
            try {
              configureManualControls(request, device.id)
              if (fpsRange != null) request.set(CaptureRequest.CONTROL_AE_TARGET_FPS_RANGE, fpsRange)
              configured.setRepeatingRequest(request.build(), telemetryCallback, cameraHandler)
              mr.start()
              startRecordingMeter()
              audioMeterHandler.removeCallbacks(audioMeterRunnable)
              if (audioEnabled) audioMeterHandler.post(audioMeterRunnable)
              session = configured
              recorder = mr
              recordingFile = file
              recordingStartedAt = System.currentTimeMillis()
              isRecording = true
              recordingStartError = null
            } catch (e: Exception) {
              recordingStartError = e.message ?: "Unable to start the media recorder."
              configured.close()
              runCatching { mr.reset() }; runCatching { mr.release() }; file.delete()
              createPreviewSession()
            } finally {
              startLatch.countDown()
            }
          }
          override fun onConfigureFailed(failed: CameraCaptureSession) {
            recordingStartError = "Camera rejected the requested recording output combination."
            failed.close()
            runCatching { mr.reset() }; runCatching { mr.release() }; file.delete()
            createPreviewSession()
            startLatch.countDown()
          }
        }, cameraHandler)
        // Wait for the camera thread to either start the recorder or report failure.
        val completed = startLatch.await(3, TimeUnit.SECONDS)
        if (!completed) {
          recordingAttemptId++
          recordingStartError = null
          isRecording = false; highResRecording = false
          runCatching { session?.close() }; session = null
          runCatching { mr.reset() }; runCatching { mr.release() }
          file.delete()
          createPreviewSession()
          error("Timed out configuring the recording session. Try a lower resolution or frame rate.")
        }
        val startError = recordingStartError
        check(isRecording && startError == null) {
          startError ?: "Camera could not start the recording session. Try a lower resolution or frame rate."
        }
        return file.absolutePath
      } catch (e: Exception) {
        if (!isRecording) {
          recordingAttemptId++
          recordingStartError = null
          runCatching { session?.close() }; session = null
          runCatching { createPreviewSession() }
        }
        runCatching { mr.reset() }; runCatching { mr.release() }
        if (!isRecording) file.delete()
        throw e
      }
    }

    @Synchronized fun stopRecording(): Map<String, Any> {
      check(isRecording) { "No active recording session." }
      audioMeterHandler.removeCallbacks(audioMeterRunnable)
      val mr = recorder ?: error("Recorder state was lost.")
      val file = recordingFile ?: error("Recording file was not created.")
      val duration = System.currentTimeMillis() - recordingStartedAt
      try { mr.stop() } catch (e: RuntimeException) {
        file.delete()
        isRecording = false; highResRecording = false
        recorder = null
        recordingFile = null
        runCatching { mr.reset() }; runCatching { mr.release() }
        runCatching { session?.close() }; session = null
        recordingStartError = null
        createPreviewSession()
        throw IllegalStateException("Recording failed to finalise. Record for at least one second and check available storage.", e)
      }
      mr.reset(); mr.release()
      recorder = null; recordingFile = null; isRecording = false; highResRecording = false
      recordingStartError = null
      // Camera2 requires session reconfiguration to detach the MediaRecorder surface.
      // The preview surface is then reattached immediately in the preview-only session.
      runCatching { session?.close() }; session = null
      createPreviewSession()

      // DIRECT NATIVE GALLERY SAVING: Save video immediately to MediaStore so it appears in Photos/Gallery
      var galleryUriString: String? = null
      if (Build.VERSION.SDK_INT >= 29) {
        try {
          val values = android.content.ContentValues().apply {
            put(android.provider.MediaStore.Video.Media.DISPLAY_NAME, file.name)
            put(android.provider.MediaStore.Video.Media.MIME_TYPE, "video/mp4")
            put(android.provider.MediaStore.Video.Media.RELATIVE_PATH, "Movies/CineCraft")
            put(android.provider.MediaStore.Video.Media.IS_PENDING, 1)
          }
          val resolver = context.contentResolver
          val itemUri = resolver.insert(android.provider.MediaStore.Video.Media.EXTERNAL_CONTENT_URI, values)
          if (itemUri != null) {
            resolver.openOutputStream(itemUri)?.use { out ->
              file.inputStream().use { input -> input.copyTo(out) }
            }
            values.clear()
            values.put(android.provider.MediaStore.Video.Media.IS_PENDING, 0)
            resolver.update(itemUri, values, null, null)
            galleryUriString = itemUri.toString()
          }
        } catch (e: Exception) {
          android.util.Log.e("CineCraft", "Direct gallery save failed: ${e.message}")
        }
      }
      // One copy only (see capturePhoto): the gallery item becomes the clip.
      val published = galleryUriString
      val localUri = if (published != null && file.delete()) published else "file://${file.absolutePath}"

      val result = mutableMapOf<String, Any>(
        "uri" to localUri,
        "durationMs" to duration,
        "name" to file.name
      )
      if (galleryUriString != null) {
        result["galleryUri"] = galleryUriString
      }
      return result
    }

    private fun closeCamera() {
      audioMeterHandler.removeCallbacks(audioMeterRunnable)
      zoomRamp?.let { cameraHandler.removeCallbacks(it) }; zoomRamp = null
      focusRamp?.let { cameraHandler.removeCallbacks(it) }; focusRamp = null
      if (isRecording) {
        // Screen turned off / app left while recording: finish the clip and tell JS so the UI
        // doesn't stay stuck in "recording" when the user comes back.
        val saved = runCatching { stopRecording() }.getOrNull()
        runCatching {
          val payload = com.facebook.react.bridge.Arguments.createMap().apply {
            putBoolean("saved", saved != null)
            (saved?.get("uri") as? String)?.let { putString("uri", it) }
            (saved?.get("galleryUri") as? String)?.let { putString("galleryUri", it) }
            (saved?.get("durationMs") as? Long)?.let { putDouble("durationMs", it.toDouble()) }
          }
          context.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit("CineCameraRecordingInterrupted", payload)
        }
      }
      runCatching { session?.close() }; session = null
      runCatching { analysisReader?.close() }; analysisReader = null
      runCatching { photoReader?.close() }; photoReader = null
      photoDisabled = false
      runCatching { camera?.close() }; camera = null
    }

    override fun onDetachedFromWindow() {
      runCatching { context.removeLifecycleEventListener(this) }
      stopHorizonUpdates()
      if (activePreview === this) activePreview = null
      closeCamera()
      cameraThread.quitSafely()
      super.onDetachedFromWindow()
    }

    companion object {
      @Volatile var activePreview: PreviewContainer? = null
      private const val TELEMETRY_INTERVAL_MS = 250L
    }
  }
}

/**
 * Opens a capture session with the current API (Android 9+), or the older call on Android 7 and 8.
 * Callbacks run on [handler] either way.
 */
internal fun CameraDevice.openSession(outputs: List<Surface>, cb: CameraCaptureSession.StateCallback, handler: android.os.Handler?) {
  if (Build.VERSION.SDK_INT >= 28) {
    val exec = java.util.concurrent.Executor { r -> if (handler != null) handler.post(r) else r.run() }
    createCaptureSession(SessionConfiguration(SessionConfiguration.SESSION_REGULAR, outputs.map { OutputConfiguration(it) }, exec, cb))
  } else {
    @Suppress("DEPRECATION") createCaptureSession(outputs, cb, handler)
  }
}
