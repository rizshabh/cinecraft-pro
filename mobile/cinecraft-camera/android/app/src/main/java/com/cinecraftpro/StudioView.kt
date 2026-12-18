package com.cinecraftpro

import kotlin.math.abs
import android.annotation.SuppressLint
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.graphics.SurfaceTexture
import android.media.ExifInterface
import android.media.MediaMetadataRetriever
import android.media.MediaPlayer
import android.net.Uri
import android.opengl.GLES11Ext
import android.opengl.GLES20
import android.opengl.GLES30
import android.opengl.GLSurfaceView
import android.opengl.GLUtils
import android.os.Handler
import android.os.Looper
import android.view.Surface
import android.widget.FrameLayout
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.facebook.react.uimanager.SimpleViewManager
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.annotations.ReactProp
import org.json.JSONObject
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicReference
import javax.microedition.khronos.egl.EGLConfig
import javax.microedition.khronos.opengles.GL10

/** Native view for LUT Studio: GPU preview of a photo or video with the baked grade + film effects. */
class StudioViewManager : SimpleViewManager<StudioView>() {
  override fun getName() = "CineStudioView"
  override fun createViewInstance(ctx: ThemedReactContext) = StudioView(ctx)
  override fun onDropViewInstance(view: StudioView) { view.release(); super.onDropViewInstance(view) }

  @ReactProp(name = "source") fun setSource(v: StudioView, src: ReadableMap?) {
    v.setSource(src?.getString("uri"), src?.hasKey("isVideo") == true && src.getBoolean("isVideo"))
  }
  @ReactProp(name = "grade") fun setGrade(v: StudioView, json: String?) { v.setGrade(json ?: "{}") }
  @ReactProp(name = "split", defaultFloat = -1f) fun setSplit(v: StudioView, x: Float) { v.split = x; v.requestRender() }
  @ReactProp(name = "showOriginal", defaultBoolean = false) fun setOriginal(v: StudioView, b: Boolean) { v.original = b; v.requestRender() }
  @ReactProp(name = "playing", defaultBoolean = false) fun setPlaying(v: StudioView, b: Boolean) { v.setPlaying(b) }
  @ReactProp(name = "muted", defaultBoolean = false) fun setMuted(v: StudioView, b: Boolean) { v.setMuted(b) }
  @ReactProp(name = "seek") fun setSeek(v: StudioView, s: ReadableMap?) { if (s != null && s.hasKey("ms")) v.seekTo(s.getDouble("ms").toInt()) }
  @ReactProp(name = "scopes", defaultBoolean = false) fun setScopes(v: StudioView, b: Boolean) { v.scopes = b; v.scopeNow() }
  /** hist | wave | parade | vector */
  @ReactProp(name = "scopeMode") fun setScopeMode(v: StudioView, m: String?) { v.scopeMode = m ?: "hist"; v.scopeNow() }
  /** 0 normal, 1 false colour (exposure), 2 zebras (clipping) */
  @ReactProp(name = "viewMode", defaultInt = 0) fun setViewMode(v: StudioView, m: Int) { v.viewMode = m; v.requestRender() }
  @ReactProp(name = "zebra", defaultFloat = 0.95f) fun setZebra(v: StudioView, z: Float) { v.zebra = z; v.requestRender() }
}

@SuppressLint("ViewConstructor")
class StudioView(private val ctx: ThemedReactContext) : FrameLayout(ctx) {
  private val gl = GLSurfaceView(ctx)
  private val renderer = R()
  private val main = Handler(Looper.getMainLooper())
  private val bakeExec = Executors.newSingleThreadExecutor()
  private val pendingGrade = AtomicReference<String?>(null)
  @Volatile private var baking = false
  @Volatile var split = -1f
  @Volatile var original = false
  @Volatile var scopes = false
  @Volatile var scopeMode = "hist"
  @Volatile var viewMode = 0
  @Volatile var zebra = 0.95f
  private var uri: String? = null
  private var isVideo = false
  private var player: MediaPlayer? = null
  private var wantPlaying = false
  private var muted = false
  private var released = false

  init {
    gl.setEGLContextClientVersion(3)
    gl.setEGLConfigChooser(8, 8, 8, 8, 0, 0)
    gl.preserveEGLContextOnPause = true
    gl.setRenderer(renderer)
    gl.renderMode = GLSurfaceView.RENDERMODE_WHEN_DIRTY
    addView(gl, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
  }

  override fun requestLayout() {
    super.requestLayout()
    // RN does not re-layout native children on its own.
    post { measure(MeasureSpec.makeMeasureSpec(width, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(height, MeasureSpec.EXACTLY)); layout(left, top, right, bottom) }
  }

  fun requestRender() { gl.requestRender() }
  /** Measure the scopes on the next frame (also when paused: redraws the current frame). */
  @Volatile var scopeDue = false
  fun scopeNow() { scopeDue = true; gl.requestRender() }
  private val scopeAfterGrade = Runnable { scopeNow() }

  private fun emit(name: String, map: com.facebook.react.bridge.WritableMap) {
    runCatching { ctx.reactApplicationContext.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java).emit(name, map) }
  }

  // ─────────── source ───────────
  fun setSource(u: String?, video: Boolean) {
    if (u == uri && video == isVideo) return
    uri = u; isVideo = video
    releasePlayer()
    if (u == null) return
    if (!video) {
      bakeExec.execute {
        val bmp = runCatching { decodeImage(Uri.parse(u), 2048) }.getOrNull() ?: return@execute
        imageAspect = bmp.width.toFloat() / bmp.height
        subjectSource = Bitmap.createScaledBitmap(bmp, maxOf(1, bmp.width / 2), maxOf(1, bmp.height / 2), true)
        lastMaskKeys = emptyList()  // re-rasterise masks for the new image
        gl.queueEvent { renderer.whenReady { renderer.setImage(bmp) } }
        rebake()
        gl.requestRender()
        main.post { emit("CineStudioInfo", Arguments.createMap().apply { putInt("width", bmp.width); putInt("height", bmp.height); putBoolean("isVideo", false) }) }
      }
    } else {
      var rot = 0; var w = 0; var h = 0
      runCatching {
        val r = MediaMetadataRetriever()
        if (u.startsWith("file://")) r.setDataSource(Uri.parse(u).path) else r.setDataSource(ctx, Uri.parse(u))
        rot = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION)?.toIntOrNull() ?: 0
        w = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)?.toIntOrNull() ?: 0
        h = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)?.toIntOrNull() ?: 0
        r.release()
      }
      val dw = if (rot % 180 != 0) h else w; val dh = if (rot % 180 != 0) w else h
      imageAspect = if (dh > 0) dw.toFloat() / dh else 16f / 9f
      subjectSource = null; lastMaskKeys = emptyList(); subjectMap = null; frameMap = null
      rebake()
      gl.queueEvent {
        renderer.whenReady {
          val st = renderer.prepareVideo(if (dh > 0) dw.toFloat() / dh else 16f / 9f)
          st.setOnFrameAvailableListener { gl.requestRender() }
          main.post { startPlayer(u, Surface(st), dw, dh) }
        }
      }
    }
  }

  /** [shownW] × [shownH]: the clip's size as it plays, rotation applied (MediaPlayer reports it before rotation). */
  private fun startPlayer(u: String, surface: Surface, shownW: Int = 0, shownH: Int = 0) {
    if (released || u != uri) { surface.release(); return }
    val mp = MediaPlayer()
    player = mp
    try {
      mp.setDataSource(ctx, Uri.parse(u))
      mp.setSurface(surface)
      surface.release()
      mp.isLooping = true
      mp.setOnPreparedListener {
        if (player !== it) return@setOnPreparedListener
        it.setVolume(if (muted) 0f else 1f, if (muted) 0f else 1f)
        it.seekTo(0)
        if (wantPlaying) it.start()
        emit("CineStudioInfo", Arguments.createMap().apply {
          val rotated = shownW > 0 && shownH > 0
          putInt("width", if (rotated) shownW else it.videoWidth); putInt("height", if (rotated) shownH else it.videoHeight)
          putBoolean("isVideo", true); putInt("durationMs", it.duration)
        })
        main.post(progressTick)
      }
      mp.prepareAsync()
    } catch (e: Exception) {
      releasePlayer()
    }
  }

  private val progressTick = object : Runnable {
    override fun run() {
      val mp = player ?: return
      runCatching {
        emit("CineStudioPlayback", Arguments.createMap().apply {
          putInt("positionMs", mp.currentPosition); putInt("durationMs", mp.duration); putBoolean("playing", mp.isPlaying)
        })
      }
      main.postDelayed(this, 250)
    }
  }

  fun setPlaying(b: Boolean) {
    wantPlaying = b
    val mp = player ?: return
    runCatching { if (b && !mp.isPlaying) mp.start() else if (!b && mp.isPlaying) mp.pause() }
  }
  fun setMuted(b: Boolean) { muted = b; runCatching { player?.setVolume(if (b) 0f else 1f, if (b) 0f else 1f) } }
  fun seekTo(ms: Int) {
    runCatching {
      val mp = player ?: return
      if (android.os.Build.VERSION.SDK_INT >= 26) mp.seekTo(ms.toLong(), MediaPlayer.SEEK_CLOSEST) else mp.seekTo(ms)
    }
  }

  private fun releasePlayer() {
    main.removeCallbacks(progressTick)
    player?.let { runCatching { it.stop() }; runCatching { it.release() } }
    player = null
  }

  fun release() {
    released = true
    releasePlayer()
    gl.queueEvent { renderer.releaseGl() }
    bakeExec.shutdown()
  }

  override fun onDetachedFromWindow() { super.onDetachedFromWindow(); if (player?.isPlaying == true) runCatching { player?.pause() } }

  private fun decodeImage(u: Uri, max: Int): Bitmap {
    val r = ctx.contentResolver
    val b = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    r.openInputStream(u)?.use { BitmapFactory.decodeStream(it, null, b) }
    var sample = 1
    while (maxOf(b.outWidth, b.outHeight) / sample > max) sample *= 2
    val bmp = r.openInputStream(u)?.use { BitmapFactory.decodeStream(it, null, BitmapFactory.Options().apply { inSampleSize = sample }) }
      ?: error("decode failed")
    val deg = runCatching {
      r.openInputStream(u)?.use {
        when (ExifInterface(it).getAttributeInt(ExifInterface.TAG_ORIENTATION, 1)) {
          ExifInterface.ORIENTATION_ROTATE_90 -> 90; ExifInterface.ORIENTATION_ROTATE_180 -> 180; ExifInterface.ORIENTATION_ROTATE_270 -> 270; else -> 0
        }
      }
    }.getOrNull() ?: 0
    if (deg == 0) return bmp
    return Bitmap.createBitmap(bmp, 0, 0, bmp.width, bmp.height, Matrix().apply { postRotate(deg.toFloat()) }, true).also { if (it !== bmp) bmp.recycle() }
  }

  // ─────────── grade ───────────
  @Volatile private var imageAspect = 16f / 9f
  @Volatile private var subjectSource: Bitmap? = null
  private var subjectMap: Pair<String, Bitmap?>? = null
  private var lastColorKey: String? = null
  @Volatile private var lastMaskKeys: List<String> = emptyList()

  /** AI person mask for the photo, or for the chosen video frame (computed once, on-device). */
  private var frameMap: Pair<String, Bitmap?>? = null
  private fun sourcesFor(m: FxParams.MaskDef): MaskRaster.Sources {
    val key = if (isVideo) "v:${m.subjectFrameMs}" else "img"
    val frame = frameMap?.takeIf { it.first == key }?.second ?: frameAt(m).also { frameMap = key to it }
    return MaskRaster.Sources(frame) { subjectFor(m, frame) }
  }
  private fun frameAt(m: FxParams.MaskDef): Bitmap? = if (!isVideo) subjectSource else runCatching {
    val r = MediaMetadataRetriever()
    val u = uri ?: return@runCatching null
    if (u.startsWith("file://")) r.setDataSource(Uri.parse(u).path) else r.setDataSource(ctx, Uri.parse(u))
    val f = if (android.os.Build.VERSION.SDK_INT >= 27) r.getScaledFrameAtTime(m.subjectFrameMs * 1000, MediaMetadataRetriever.OPTION_CLOSEST_SYNC, 1024, 1024)
      else r.getFrameAtTime(m.subjectFrameMs * 1000)
    r.release(); f
  }.getOrNull()
  private fun subjectFor(m: FxParams.MaskDef, frame: Bitmap?): Bitmap? {
    val key = if (isVideo) "v:${m.subjectFrameMs}" else "img"
    subjectMap?.let { if (it.first == key) return it.second }
    val mask = frame?.let { MaskRaster.personMask(it) }
    subjectMap = key to mask
    main.post { emit("CineStudioSubject", Arguments.createMap().apply { putBoolean("found", mask != null) }) }
    return mask
  }
  @Volatile private var latestJson = "{}"
  private fun rebake() { pendingGrade.set(latestJson); main.post { if (!baking) bakeNext() } }

  fun setGrade(json: String) {
    latestJson = json
    pendingGrade.set(json)
    if (!baking) bakeNext()
  }

  private fun bakeNext() {
    val json = pendingGrade.getAndSet(null) ?: return
    baking = true
    bakeExec.execute {
      try {
        val j = runCatching { JSONObject(json) }.getOrElse { JSONObject() }
        val fxJ = j.optJSONObject("fx")
        val fx = FxParams(fxJ)
        j.remove("fx")
        val colorKey = j.toString()
        var bytes: ByteBuffer? = null
        if (colorKey != lastColorKey) {
          val p = GradeEngine.Params(j)
          val rgb = GradeEngine.bake(p, GradeEngine.lookFrom(p) { LutLibrary.load(ctx, it) }, GradeEngine.N, GradeEngine.look2From(p) { LutLibrary.load(ctx, it) })
          // half-float LUT: the preview interpolates with the same precision as the 16-bit export (no banding)
          bytes = ByteBuffer.allocateDirect(rgb.size * 2).order(ByteOrder.nativeOrder())
          for (v in rgb) bytes.putShort(HalfFloat.of(v.coerceIn(0f, 1f)))
          bytes.position(0)
          lastColorKey = colorKey
        }
        val keys = fx.masks.map { it.key }
        var rasters: List<StudioFxShader.Raster?>? = null
        if (keys != lastMaskKeys) {
          rasters = StudioGl.rasters(fx, 512, imageAspect) { m -> sourcesFor(m) }
          lastMaskKeys = keys
        }
        gl.queueEvent {
          bytes?.let { renderer.setLut(it, GradeEngine.N) }
          rasters?.let { renderer.setMasks(it) }
          renderer.fx = fx
        }
        gl.requestRender()
        // re-measure the scopes once the grade settles (paused frames are not redrawn otherwise)
        if (scopes) main.post { main.removeCallbacks(scopeAfterGrade); main.postDelayed(scopeAfterGrade, 300) }
      } catch (_: Exception) {
      } finally {
        baking = false
        if (pendingGrade.get() != null) main.post { bakeNext() }
      }
    }
  }

  // ─────────── renderer ───────────
  private inner class R : GLSurfaceView.Renderer {
    private var program = 0
    private var vbo = 0
    private var tex2d = 0
    private var texOes = 0
    private var texLut = 0
    private val maskTex = IntArray(FxParams.MAX_MASKS)
    private var lutSize = GradeEngine.N
    private var st: SurfaceTexture? = null
    private var useOes = false
    private var contentAspect = 1f
    private var vw = 1; private var vh = 1
    private val texMatrix = FloatArray(16)
    @Volatile var fx = FxParams(null)
    private var seed = 0f
    private var lastScope = 0L

    /** True once the GL context exists. Only touched on the GL thread. */
    private var ready = false
    private var waiting: (() -> Unit)? = null
    /**
     * GLSurfaceView runs queued events even before the context exists, where every GL call is silently ignored: a photo that
     * decoded quickly was lost and the preview stayed black. Holds the newest source until the surface is created.
     */
    fun whenReady(block: () -> Unit) { if (ready) block() else waiting = block }

    /** The photo on screen, kept so a recreated GL surface gets it back. */
    private var image: Bitmap? = null

    fun setImage(bmp: Bitmap) {
      if (image !== bmp) { image?.recycle(); image = bmp }
      if (tex2d == 0) tex2d = genTex(GLES20.GL_TEXTURE_2D)
      GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, tex2d)
      GLUtils.texImage2D(GLES20.GL_TEXTURE_2D, 0, bmp, 0)
      contentAspect = bmp.width.toFloat() / bmp.height
      useOes = false
      // Bitmap row 0 is the top → flip v.
      android.opengl.Matrix.setIdentityM(texMatrix, 0)
      android.opengl.Matrix.translateM(texMatrix, 0, 0f, 1f, 0f)
      android.opengl.Matrix.scaleM(texMatrix, 0, 1f, -1f, 1f)
    }

    fun prepareVideo(aspect: Float): SurfaceTexture {
      st?.release()
      if (texOes == 0) texOes = genTex(GLES11Ext.GL_TEXTURE_EXTERNAL_OES)
      val s = SurfaceTexture(texOes)
      st = s; useOes = true; contentAspect = aspect
      android.opengl.Matrix.setIdentityM(texMatrix, 0)
      return s
    }

    /** The last LUT uploaded (half floats), kept so a recreated GL surface gets the grade back. */
    private var lastLut: ByteBuffer? = null
    private var lastLutN = 0

    fun setLut(bytes: ByteBuffer, n: Int) {
      lastLut = bytes; lastLutN = n
      bytes.position(0)
      if (texLut == 0) {
        val t = IntArray(1); GLES30.glGenTextures(1, t, 0); texLut = t[0]
      }
      GLES30.glBindTexture(GLES30.GL_TEXTURE_3D, texLut)
      GLES30.glTexParameteri(GLES30.GL_TEXTURE_3D, GLES30.GL_TEXTURE_MIN_FILTER, GLES30.GL_LINEAR)
      GLES30.glTexParameteri(GLES30.GL_TEXTURE_3D, GLES30.GL_TEXTURE_MAG_FILTER, GLES30.GL_LINEAR)
      GLES30.glTexParameteri(GLES30.GL_TEXTURE_3D, GLES30.GL_TEXTURE_WRAP_S, GLES30.GL_CLAMP_TO_EDGE)
      GLES30.glTexParameteri(GLES30.GL_TEXTURE_3D, GLES30.GL_TEXTURE_WRAP_T, GLES30.GL_CLAMP_TO_EDGE)
      GLES30.glTexParameteri(GLES30.GL_TEXTURE_3D, GLES30.GL_TEXTURE_WRAP_R, GLES30.GL_CLAMP_TO_EDGE)
      GLES30.glPixelStorei(GLES30.GL_UNPACK_ALIGNMENT, 1)
      GLES30.glPixelStorei(GLES30.GL_UNPACK_ALIGNMENT, 2)
      GLES30.glTexImage3D(GLES30.GL_TEXTURE_3D, 0, GLES30.GL_RGB16F, n, n, n, 0, GLES30.GL_RGB, GLES30.GL_HALF_FLOAT, bytes)
      lutSize = n
    }

    private var lastMasks: List<StudioFxShader.Raster?>? = null
    fun setMasks(r: List<StudioFxShader.Raster?>) {
      lastMasks = r
      if (maskTex[0] == 0) GLES20.glGenTextures(FxParams.MAX_MASKS, maskTex, 0)
      for (i in 0 until FxParams.MAX_MASKS) StudioGl.uploadMask(maskTex[i], r.getOrNull(i))
    }

    private fun genTex(target: Int): Int {
      val t = IntArray(1); GLES20.glGenTextures(1, t, 0)
      GLES20.glBindTexture(target, t[0])
      GLES20.glTexParameteri(target, GLES20.GL_TEXTURE_MIN_FILTER, GLES20.GL_LINEAR)
      GLES20.glTexParameteri(target, GLES20.GL_TEXTURE_MAG_FILTER, GLES20.GL_LINEAR)
      GLES20.glTexParameteri(target, GLES20.GL_TEXTURE_WRAP_S, GLES20.GL_CLAMP_TO_EDGE)
      GLES20.glTexParameteri(target, GLES20.GL_TEXTURE_WRAP_T, GLES20.GL_CLAMP_TO_EDGE)
      return t[0]
    }

    override fun onSurfaceCreated(unused: GL10?, config: EGLConfig?) {
      program = buildProgram(VS, FS)
      val quad = floatArrayOf(-1f, -1f, 0f, 0f, 1f, -1f, 1f, 0f, -1f, 1f, 0f, 1f, 1f, 1f, 1f, 1f)
      val fb = ByteBuffer.allocateDirect(quad.size * 4).order(ByteOrder.nativeOrder()).asFloatBuffer().put(quad).also { it.position(0) }
      val b = IntArray(1); GLES20.glGenBuffers(1, b, 0); vbo = b[0]
      GLES20.glBindBuffer(GLES20.GL_ARRAY_BUFFER, vbo)
      GLES20.glBufferData(GLES20.GL_ARRAY_BUFFER, quad.size * 4, fb, GLES20.GL_STATIC_DRAW)
      // a new surface has no textures: re-upload the current grade, or an identity LUT until the first bake arrives
      texLut = 0
      maskTex.fill(0)
      lastMasks?.let { setMasks(it) }
      val keep = lastLut
      if (keep != null) setLut(keep, lastLutN) else {
        val n = 2; val id = ByteBuffer.allocateDirect(n * n * n * 3 * 2).order(ByteOrder.nativeOrder())
        val one = HalfFloat.of(1f); val zero = HalfFloat.of(0f)
        for (bb in 0 until n) for (g in 0 until n) for (r in 0 until n) { id.putShort(if (r == 1) one else zero); id.putShort(if (g == 1) one else zero); id.putShort(if (bb == 1) one else zero) }
        id.position(0); setLut(id, n); lastLut = null
      }
      ready = true
      tex2d = 0
      val next = waiting; waiting = null
      if (next != null) next() else if (!useOes) image?.let { setImage(it) }
    }

    override fun onSurfaceChanged(unused: GL10?, width: Int, height: Int) { vw = width; vh = height }

    /** Display time (CLOCK_MONOTONIC ns) of the video frame now in the texture, set by the decoder. */
    private var frameNs = 0L
    /**
     * Media time of the frame being drawn. The player's position is "now"; the frame is due at its surface timestamp,
     * which can be a few frames ahead or behind, so shift by the difference (exact enough to pick the right frame).
     */
    private fun frameTimeMs(): Float {
      val pos = (runCatching { player?.currentPosition }.getOrNull() ?: 0).toFloat()
      if (frameNs == 0L) return pos
      val diffMs = (frameNs - System.nanoTime()) / 1e6f
      return if (abs(diffMs) < 400f) (pos + diffMs).coerceAtLeast(0f) else pos
    }

    override fun onDrawFrame(unused: GL10?) {
      GLES20.glViewport(0, 0, vw, vh)
      GLES20.glClearColor(0f, 0f, 0f, 1f)
      GLES20.glClear(GLES20.GL_COLOR_BUFFER_BIT)
      if (useOes) {
        val s = st ?: return
        runCatching { s.updateTexImage(); s.getTransformMatrix(texMatrix); frameNs = s.timestamp }
      } else if (tex2d == 0) return
      // fit content
      val va = vw.toFloat() / vh
      val ca = outAspect()
      val (w, h) = if (ca > va) vw to (vw / ca).toInt() else (vh * ca).toInt() to vh
      val x = (vw - w) / 2; val y = (vh - h) / 2
      GLES20.glViewport(x, y, w, h)
      GLES20.glUseProgram(program)
      GLES20.glBindBuffer(GLES20.GL_ARRAY_BUFFER, vbo)
      val aPos = GLES20.glGetAttribLocation(program, "aPos"); val aUv = GLES20.glGetAttribLocation(program, "aUv")
      GLES20.glEnableVertexAttribArray(aPos); GLES20.glVertexAttribPointer(aPos, 2, GLES20.GL_FLOAT, false, 16, 0)
      GLES20.glEnableVertexAttribArray(aUv); GLES20.glVertexAttribPointer(aUv, 2, GLES20.GL_FLOAT, false, 16, 8)
      fun u(n: String) = GLES20.glGetUniformLocation(program, n)
      GLES20.glActiveTexture(GLES20.GL_TEXTURE0); GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, tex2d)
      GLES20.glUniform1i(u("uTex"), 0)
      GLES20.glActiveTexture(GLES20.GL_TEXTURE1); GLES20.glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, texOes)
      GLES20.glUniform1i(u("uOes"), 1)
      GLES20.glActiveTexture(GLES20.GL_TEXTURE2); GLES30.glBindTexture(GLES30.GL_TEXTURE_3D, texLut)
      GLES20.glUniform1i(u("uLut"), 2)
      if (maskTex[0] == 0) setMasks(emptyList())
      for (i in 0 until FxParams.MAX_MASKS) {
        GLES20.glActiveTexture(GLES20.GL_TEXTURE3 + i); GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, maskTex[i])
        GLES20.glUniform1i(u("uMk$i"), 3 + i)
      }
      GLES20.glUniform1i(u("uIsOes"), if (useOes) 1 else 0)
      GLES20.glUniformMatrix4fv(u("uTexMatrix"), 1, false, texMatrix, 0)
      GLES20.glUniform1f(u("uLutSize"), lutSize.toFloat())
      GLES20.glUniform1f(u("uSplit"), split)
      GLES20.glUniform1f(u("uOriginal"), if (original) 1f else 0f)
      val timeMs = if (useOes) frameTimeMs() else 0f
      for ((k, v) in fx.uniforms(outAspect(), timeMs, contentAspect)) {
        val loc = u(k); if (loc < 0) continue
        when (v.size) { 1 -> GLES20.glUniform1f(loc, v[0]); 2 -> GLES20.glUniform2fv(loc, 1, v, 0); else -> GLES20.glUniform4fv(loc, 1, v, 0) }
      }
      GLES20.glUniform1f(u("uView"), viewMode.toFloat())
      GLES20.glUniform1f(u("uZebra"), zebra)
      if (useOes) seed = (seed + 1f) % 997f
      GLES20.glUniform1f(u("uSeed"), seed)
      GLES20.glUniform2f(u("uRes"), w.toFloat(), h.toFloat())
      GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP, 0, 4)
      if (scopes && viewMode == 0) maybeScope(x, y, w, h)  // scopes measure the picture, not the false-colour / zebra view
    }

    private fun outAspect() = fx.geo?.outAspect(contentAspect) ?: contentAspect

    /** RGB + luma histogram of what is on screen (graded), ~3x per second, for the scopes panel. */
    private fun maybeScope(x: Int, y: Int, w: Int, h: Int) {
      val now = System.currentTimeMillis()
      if ((now - lastScope < 330 && !scopeDue) || w <= 0 || h <= 0) return
      scopeDue = false
      lastScope = now
      val buf = ByteBuffer.allocateDirect(w * h * 4).order(ByteOrder.nativeOrder())
      GLES20.glReadPixels(x, y, w, h, GLES20.GL_RGBA, GLES20.GL_UNSIGNED_BYTE, buf)
      val bins = 64
      val hr = IntArray(bins); val hg = IntArray(bins); val hb = IntArray(bins); val hl = IntArray(bins)
      var i = 0; val step = 4 * 5
      val total = w * h * 4
      while (i < total) {
        val r = buf.get(i).toInt() and 0xff; val g = buf.get(i + 1).toInt() and 0xff; val b = buf.get(i + 2).toInt() and 0xff
        hr[r shr 2]++; hg[g shr 2]++; hb[b shr 2]++; hl[((r * 54 + g * 183 + b * 19) shr 8) shr 2]++
        i += step
      }
      val mx = maxOf(hr.max(), hg.max(), hb.max(), hl.max()).coerceAtLeast(1)
      val img = if (scopeMode != "hist") runCatching { Scopes.render(scopeMode, buf, w, h) }.getOrNull() else null
      main.post {
        emit("CineStudioScope", Arguments.createMap().apply {
          putArray("r", Arguments.fromList(hr.map { it.toDouble() / mx }))
          putArray("g", Arguments.fromList(hg.map { it.toDouble() / mx }))
          putArray("b", Arguments.fromList(hb.map { it.toDouble() / mx }))
          putArray("l", Arguments.fromList(hl.map { it.toDouble() / mx }))
          img?.let { putString("image", it) }
        })
      }
    }

    fun releaseGl() {
      waiting = null
      image?.recycle(); image = null
      st?.release(); st = null
      val t = (intArrayOf(tex2d, texOes, texLut) + maskTex).filter { it != 0 }.toIntArray()
      if (t.isNotEmpty()) GLES20.glDeleteTextures(t.size, t, 0)
      if (program != 0) GLES20.glDeleteProgram(program)
    }

    private fun buildProgram(vs: String, fs: String): Int {
      fun sh(type: Int, src: String): Int {
        val s = GLES20.glCreateShader(type); GLES20.glShaderSource(s, src); GLES20.glCompileShader(s)
        val ok = IntArray(1); GLES20.glGetShaderiv(s, GLES20.GL_COMPILE_STATUS, ok, 0)
        if (ok[0] == 0) android.util.Log.e("CineStudio", "shader: " + GLES20.glGetShaderInfoLog(s))
        return s
      }
      val p = GLES20.glCreateProgram()
      GLES20.glAttachShader(p, sh(GLES20.GL_VERTEX_SHADER, vs)); GLES20.glAttachShader(p, sh(GLES20.GL_FRAGMENT_SHADER, fs))
      GLES20.glLinkProgram(p)
      return p
    }
  }

  companion object {
    private const val VS = """#version 300 es
      in vec2 aPos; in vec2 aUv; out vec2 vUv;
      void main(){ gl_Position = vec4(aPos, 0.0, 1.0); vUv = aUv; }
    """
    private val FS = """#version 300 es
      #extension GL_OES_EGL_image_external_essl3 : require
      precision highp float;
      precision mediump sampler3D;
      #define texture2D texture
      in vec2 vUv; out vec4 fragColor;
      uniform sampler2D uTex; uniform samplerExternalOES uOes; uniform int uIsOes; uniform mat4 uTexMatrix;
      uniform sampler3D uLut; uniform float uLutSize;
      uniform float uSplit; uniform float uOriginal;
      uniform vec2 uRes; uniform float uView; uniform float uZebra;
      ${StudioFxShader.DECLS}
      vec3 srcAt(vec2 uv){
        vec2 t = (uTexMatrix * vec4(clamp(uv, 0.0, 1.0), 0.0, 1.0)).xy;
        return uIsOes == 1 ? texture(uOes, t).rgb : texture(uTex, t).rgb;
      }
      vec3 grade(vec3 c){ return texture(uLut, clamp(c, 0.0, 1.0) * ((uLutSize - 1.0) / uLutSize) + 0.5 / uLutSize).rgb; }
      ${StudioFxShader.FX}
      void main(){
        vec2 uv = vUv;
        vec3 c;
        if (uOriginal > 0.5 || (uSplit >= 0.0 && uv.x < uSplit)) c = srcAt(uv);
        else c = fxAll(uv);
        if (uView > 0.5 && uView < 1.5) {
          // false colour: exposure zones from deep blue (crushed) through grey/green (mid) to red (clipped)
          float y = dot(c, vec3(0.2126, 0.7152, 0.0722));
          c = y < 0.02 ? vec3(0.35, 0.0, 0.5) : y < 0.1 ? vec3(0.0, 0.2, 0.85) : y < 0.2 ? vec3(0.1, 0.5, 0.95) :
              y < 0.38 ? vec3(y) : y < 0.48 ? vec3(0.2, 0.75, 0.25) : y < 0.55 ? vec3(0.95, 0.6, 0.7) :
              y < 0.8 ? vec3(y) : y < 0.93 ? vec3(1.0, 0.85, 0.0) : y < 0.98 ? vec3(1.0, 0.45, 0.0) : vec3(1.0, 0.0, 0.0);
        } else if (uView > 1.5) {
          // zebras: diagonal stripes over anything at or above the level
          float y = max(c.r, max(c.g, c.b));
          float st = step(0.5, fract((gl_FragCoord.x + gl_FragCoord.y) / 12.0));
          if (y >= uZebra) c = mix(c, vec3(st), 0.75);
        }
        if (uSplit >= 0.0 && abs(uv.x - uSplit) < 1.5 / uRes.x) c = vec3(1.0);
        fragColor = vec4(c, 1.0);
      }
    """
  }
}
