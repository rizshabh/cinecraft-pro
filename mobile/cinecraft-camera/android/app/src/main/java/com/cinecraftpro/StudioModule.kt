package com.cinecraftpro

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.concurrent.Executors

/** LUT Studio: LUT library, look thumbnails, .cube export and graded photo / video export. All on-device. */
class StudioModule(private val ctx: ReactApplicationContext) : ReactContextBaseJavaModule(ctx) {
  override fun getName() = "CineStudio"
  private val exec = Executors.newSingleThreadExecutor()
  private val thumbExec = Executors.newSingleThreadExecutor()

  private fun entryMap(o: JSONObject) = Arguments.createMap().apply {
    putString("id", o.optString("id")); putString("name", o.optString("name")); putInt("size", o.optInt("size"))
    putString("source", o.optString("source")); putDouble("created", o.optDouble("created", 0.0))
  }
  private fun jsonToArray(a: JSONArray) = Arguments.createArray().also { out ->
    for (i in 0 until a.length()) out.pushMap(entryMap(a.getJSONObject(i)))
  }

  /** The full editor needs its engine in the build, Android 8 and a 64-bit process. */
  private fun hasFullEditor() = app.concat.editor.BuildConfig.ENGINE_BINDINGS &&
    android.os.Build.VERSION.SDK_INT >= 26 && android.os.Process.is64Bit()

  @ReactMethod fun fullEditorAvailable(promise: Promise) = promise.resolve(hasFullEditor())

  @ReactMethod fun openFullEditor(promise: Promise) {
    val from = currentActivity
    if (!hasFullEditor() || from == null) { promise.reject("EDITOR", "The full editor is not available on this phone."); return }
    from.runOnUiThread {
      runCatching { from.startActivity(android.content.Intent(from, app.concat.editor.MainActivity::class.java)) }
        .onSuccess { promise.resolve(true) }.onFailure { promise.reject("EDITOR", it) }
    }
  }

  @ReactMethod fun lutList(promise: Promise) { exec.execute { runCatching { promise.resolve(jsonToArray(LutLibrary.list(ctx))) }.onFailure { promise.reject("LUT_ERROR", it) } } }

  @ReactMethod fun lutImport(uri: String, name: String?, promise: Promise) {
    exec.execute {
      try {
        val e = LutLibrary.import(ctx, Uri.parse(uri), name)
        promise.resolve(entryMap(e))
      } catch (e: Exception) { promise.reject("LUT_IMPORT", e.message ?: "Import failed.", e) }
    }
  }

  @ReactMethod fun lutDelete(id: String, promise: Promise) { exec.execute { LutLibrary.delete(ctx, id); promise.resolve(true) } }
  @ReactMethod fun lutRename(id: String, name: String, promise: Promise) { exec.execute { LutLibrary.rename(ctx, id, name); promise.resolve(true) } }

  @ReactMethod fun saveGradeAsLut(grade: String, name: String, promise: Promise) {
    exec.execute {
      try {
        val rgb = GradeEngine.bakeJson(ctx, grade)
        val e = LutLibrary.addBaked(ctx, rgb, GradeEngine.N, name)
        promise.resolve(entryMap(e))
      } catch (e: Exception) { promise.reject("LUT_SAVE", e.message ?: "Could not save.", e) }
    }
  }

  @ReactMethod fun exportCube(grade: String, name: String, size: Int, promise: Promise) {
    exec.execute {
      val n = if (size >= 64) 65 else GradeEngine.N
      try { promise.resolve(LutLibrary.exportCube(ctx, GradeEngine.bakeJson(ctx, grade, n), n, name)) }
      catch (e: Exception) { promise.reject("CUBE_EXPORT", e.message ?: "Could not export.", e) }
    }
  }

  /** Base frame for thumbnails (~220 px), cached per source. */
  private var thumbBase: Pair<String, Bitmap>? = null
  private fun base(uri: String, isVideo: Boolean): Bitmap {
    thumbBase?.let { if (it.first == uri) return it.second }
    val max = 320
    val u = Uri.parse(uri)
    val bmp: Bitmap = if (isVideo) {
      val r = MediaMetadataRetriever()
      try {
        if (u.scheme == "file") r.setDataSource(u.path) else r.setDataSource(ctx, u)
        val d = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: 0L
        (if (Build.VERSION.SDK_INT >= 27) r.getScaledFrameAtTime(if (d > 2000) 1_000_000 else 0, MediaMetadataRetriever.OPTION_CLOSEST_SYNC, max, max)
        else r.getFrameAtTime(0)) ?: error("No frame")
      } finally { runCatching { r.release() } }
    } else {
      val b = BitmapFactory.Options().apply { inJustDecodeBounds = true }
      ctx.contentResolver.openInputStream(u)?.use { BitmapFactory.decodeStream(it, null, b) }
      var s = 1; while (maxOf(b.outWidth, b.outHeight) / (s * 2) >= max) s *= 2
      ctx.contentResolver.openInputStream(u)?.use { BitmapFactory.decodeStream(it, null, BitmapFactory.Options().apply { inSampleSize = s }) } ?: error("decode")
    }
    val scaled = if (maxOf(bmp.width, bmp.height) > max) {
      val k = max.toFloat() / maxOf(bmp.width, bmp.height)
      Bitmap.createScaledBitmap(bmp, (bmp.width * k).toInt().coerceAtLeast(1), (bmp.height * k).toInt().coerceAtLeast(1), true).also { if (it !== bmp) bmp.recycle() }
    } else bmp
    thumbBase?.second?.recycle()
    thumbBase = uri to scaled
    return scaled
  }

  /**
   * "Peek" thumbnails: the current photo / video frame through each LUT or look.
   * variants: [{key, lut, lut2?}] merged into the base grade, or [{key, grade}] = a complete grade (film looks,
   * saved looks). Film effects (grain, halation, glow…) are drawn too, so previews match the export.
   * Resolves {key: fileUri}. Thumbnails already rendered for the same source and grade are reused.
   */
  @ReactMethod fun thumbs(uri: String, isVideo: Boolean, baseGrade: String, variants: ReadableArray, promise: Promise) {
    class V(val key: String, val lut: String?, val lut2: String?, val grade: String?)
    val list = (0 until variants.size()).mapNotNull { variants.getMap(it) }.map { m ->
      V(m.getString("key") ?: "", if (m.hasKey("lut")) m.getString("lut") else null, if (m.hasKey("lut2")) m.getString("lut2") else null,
        if (m.hasKey("grade")) m.getString("grade") else null)
    }
    thumbExec.execute {
      try {
        val src = base(uri, isVideo)
        val dir = File(ctx.cacheDir, "studiothumbs").apply { mkdirs() }
        val out = Arguments.createMap()
        val baseJ = runCatching { JSONObject(baseGrade) }.getOrElse { JSONObject() }
        val n = 17
        for (v in list) {
          val j = if (v.grade != null) runCatching { JSONObject(v.grade) }.getOrElse { JSONObject() } else JSONObject(baseJ.toString()).also { j ->
            if (v.lut != null) j.put("lut", JSONObject(v.lut)) else j.remove("lut")
            if (v.lut2 != null) j.put("lut2", JSONObject(v.lut2))
          }
          j.optJSONObject("fx")?.let { it.remove("showMask"); it.put("masks", JSONArray()) }  // masks are per-photo, not part of a look preview
          val f = File(dir, "t_${(uri + v.key + j.toString()).hashCode().toUInt()}.jpg")
          if (!f.exists()) {
            val rgb = GradeEngine.bakeJson(ctx, j.toString(), n)
            val bmp = src.copy(Bitmap.Config.ARGB_8888, true)
            Grading.applyToBitmap(bmp, GradeEngine.toArgb(rgb, n), n)
            val fx = FxParams(j.optJSONObject("fx"))
            if (fx.any) StudioFxShader.applyCpu(bmp, fx)
            f.outputStream().use { bmp.compress(Bitmap.CompressFormat.JPEG, 88, it) }
            bmp.recycle()
          } else f.setLastModified(System.currentTimeMillis())
          out.putString(v.key, "file://${f.absolutePath}")
        }
        // keep the cache small
        dir.listFiles()?.sortedByDescending { it.lastModified() }?.drop(400)?.forEach { it.delete() }
        promise.resolve(out)
      } catch (e: Exception) { promise.reject("THUMBS", e.message ?: "Thumbnails failed.", e) }
    }
  }

  private fun emitProgress(p: Float) {
    runCatching {
      ctx.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
        .emit("CineMediaGradeProgress", Arguments.createMap().apply { putDouble("progress", p.toDouble()) })
    }
  }

  private fun itemMap(m: MediaLibrary.Item) = Arguments.createMap().apply {
    putString("uri", m.uri); putString("path", m.uri); putString("name", m.name); putBoolean("isVideo", m.isVideo)
    putDouble("mtimeMs", m.mtimeMs.toDouble()); putDouble("bytes", m.bytes.toDouble()); putDouble("durationMs", m.durationMs.toDouble())
    putInt("width", m.width); putInt("height", m.height)
  }

  /** Exports a graded copy. payload: {uri, isVideo, name, label, grade (JSON string), bitrateScale}. */
  @ReactMethod fun exportMedia(payload: ReadableMap, promise: Promise) {
    if (Build.VERSION.SDK_INT < 29) return promise.reject("EXPORT", "Needs Android 10 or newer.")
    val uri = payload.getString("uri") ?: return promise.reject("EXPORT", "uri missing")
    val isVideo = payload.hasKey("isVideo") && payload.getBoolean("isVideo")
    val grade = payload.getString("grade") ?: "{}"
    val scale = if (payload.hasKey("bitrateScale")) payload.getDouble("bitrateScale").toFloat() else 1f
    val keepHdr = !payload.hasKey("keepHdr") || payload.getBoolean("keepHdr")
    val codec = (if (payload.hasKey("codec")) payload.getString("codec") else null) ?: "auto"
    val format = (if (payload.hasKey("format")) payload.getString("format") else null) ?: "jpeg"
    val name = MediaLibrary.safeName(payload.getString("name") ?: "CineCraft", payload.getString("label") ?: "Studio")
    // frameMs ≥ 0 on a video = save that frame as a graded photo (Ultra HDR when the clip is HDR).
    val frameMs = if (isVideo && payload.hasKey("frameMs")) payload.getDouble("frameMs").toLong() else -1L
    exec.execute {
      var frameFile: java.io.File? = null
      try {
        val j = runCatching { JSONObject(grade) }.getOrElse { JSONObject() }
        j.optJSONObject("fx")?.remove("showMask")
        val fx = FxParams(j.optJSONObject("fx"))
        val hdrTools = PostGrade.HdrTools.from(j.optJSONObject("hdr"))
        val keepDate = payload.hasKey("keepDate") && payload.getBoolean("keepDate")
        // a saved frame is a new photo, so it keeps today's date; a full export keeps the original's
        val dateMs = if (keepDate && frameMs < 0) MediaLibrary.sourceDate(ctx, Uri.parse(uri)) else null
        var frameNote: String? = null
        val asPhoto = !isVideo || frameMs >= 0
        val src = if (frameMs >= 0) {
          val fr = FrameGrab.grab(ctx, Uri.parse(uri), frameMs)
          frameFile = fr.file; frameNote = fr.note ?: if (fr.hdr) "Ultra HDR frame" else null
          Uri.fromFile(fr.file)
        } else Uri.parse(uri)
        // Display P3 is a photo option: photos are graded in P3 (display = false); videos stay Rec.709.
        val p3 = asPhoto && j.optString("outSpace") == "p3"
        val rgb = GradeEngine.bakeJson(ctx, j.toString(), display = !p3)
        val lut = GradeEngine.toArgb(rgb)
        val isVideo = !asPhoto
        val aspect = mediaAspect(src, isVideo)
        val rasters = if (fx.masks.any { it.active }) StudioGl.rasters(fx, if (isVideo) 768 else 1536, aspect) { m -> subjectFrame(src, isVideo, m.subjectFrameMs).let { f -> MaskRaster.Sources(f) { f?.let { MaskRaster.personMask(it) } } } } else emptyList()
        val vcr = j.optJSONObject("fx")?.optJSONObject("vcr")?.takeIf { it.optBoolean("on", false) }
        val osd = vcr?.let { Timeline.TitleOverlay(JSONObject().put("vcr", it)) }
        if (!isVideo) {
          val post: ((Bitmap) -> Unit)? = if (fx.any || osd != null) ({ b: Bitmap ->
            if (fx.any) StudioFxShader.applyCpu(b, fx, rasters)
            osd?.let { o -> o.configure(androidx.media3.common.util.Size(b.width, b.height)); android.graphics.Canvas(b).drawBitmap(o.getBitmap(0), 0f, 0f, null) }
          }) else null
          val item = PostGrade.gradePhoto(ctx, src, lut, name, { emitProgress(it) }, post,
            PostGrade.PhotoOpts(format, keepHdr, rgb = rgb, p3 = p3, hdr = hdrTools, geo = fx.geo, dateMs = dateMs))
          promise.resolve(itemMap(item).apply { frameNote?.let { putString("note", it) } })
        } else {
          var note: String? = null
          MediaLibrary.main.post {
            PostGrade.gradeVideo(ctx, src, lut, name, { emitProgress(it) }, { item, err ->
              if (item != null) promise.resolve(itemMap(item).apply { note?.let { putString("note", it) } })
              else promise.reject("EXPORT", err ?: "Export failed.")
            }, (if (fx.any) listOf(StudioFxEffect(fx, rasters)) else emptyList()) + listOfNotNull(osd?.let { androidx.media3.effect.OverlayEffect(listOf(it)) }), scale, PostGrade.VideoOpts(codec, keepHdr, rgb, hdrTools, if (payload.hasKey("bitrateMbps")) payload.getDouble("bitrateMbps").toFloat() else 0f, dateMs)) { note = it }
          }
        }
      } catch (e: Exception) { promise.reject("EXPORT", e.message ?: "Export failed.", e) }
      finally { frameFile?.delete() }
    }
  }

  /**
   * True HDR preview: grades the photo (or the video frame at frameMs) into a ~2 MP Ultra HDR JPEG in the cache, for
   * [HdrImageViewManager] to show with the screen in HDR mode. Resolves {uri, hdr, note?}. Android 14+.
   */
  @ReactMethod fun hdrPreview(payload: ReadableMap, promise: Promise) {
    if (Build.VERSION.SDK_INT < 34) return promise.reject("HDR_PREVIEW", "HDR preview needs Android 14 or newer.")
    val uri = payload.getString("uri") ?: return promise.reject("HDR_PREVIEW", "uri missing")
    val isVideo = payload.hasKey("isVideo") && payload.getBoolean("isVideo")
    val frameMs = if (payload.hasKey("frameMs")) payload.getDouble("frameMs").toLong() else 0L
    val grade = payload.getString("grade") ?: "{}"
    exec.execute {
      var frameFile: java.io.File? = null
      try {
        val j = runCatching { JSONObject(grade) }.getOrElse { JSONObject() }
        j.optJSONObject("fx")?.remove("showMask")
        j.put("outSpace", "srgb")
        val fx = FxParams(j.optJSONObject("fx"))
        val src = if (isVideo) FrameGrab.grab(ctx, Uri.parse(uri), frameMs, 2048).let { frameFile = it.file; Uri.fromFile(it.file) } else Uri.parse(uri)
        val rgb = GradeEngine.bakeJson(ctx, j.toString())
        val dir = java.io.File(ctx.cacheDir, "hdrpreview").apply { mkdirs(); listFiles()?.forEach { it.delete() } }
        val out = java.io.File(dir, "p_${System.nanoTime()}.jpg")
        val rasters = if (fx.masks.any { it.active }) StudioGl.rasters(fx, 1024, mediaAspect(src, false)) { m -> subjectFrame(src, false, m.subjectFrameMs).let { f -> MaskRaster.Sources(f) { f?.let { MaskRaster.personMask(it) } } } } else emptyList()
        PostGrade.gradePhoto(ctx, src, GradeEngine.toArgb(rgb), "preview", {}, if (fx.any) ({ b: Bitmap -> StudioFxShader.applyCpu(b, fx, rasters) }) else null,
          PostGrade.PhotoOpts("jpeg", true, 92, rgb, hdr = PostGrade.HdrTools.from(j.optJSONObject("hdr")), outFile = out, maxPixels = 2_400_000, geo = fx.geo))
        val hdr = runCatching { BitmapFactory.decodeFile(out.absolutePath)?.let { b -> b.hasGainmap().also { b.recycle() } } }.getOrNull() == true
        promise.resolve(Arguments.createMap().apply {
          putString("uri", Uri.fromFile(out).toString()); putBoolean("hdr", hdr)
          if (!hdr) putString("note", "This picture has no HDR range: it looks the same in HDR.")
        })
      } catch (e: Exception) { promise.reject("HDR_PREVIEW", e.message ?: "HDR preview failed.", e) }
      finally { frameFile?.delete() }
    }
  }

  /** Displayed aspect (rotation / EXIF applied). */
  private fun mediaAspect(u: Uri, isVideo: Boolean): Float = runCatching {
    if (isVideo) {
      val r = MediaMetadataRetriever()
      if (u.scheme == "file") r.setDataSource(u.path) else r.setDataSource(ctx, u)
      val w = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)!!.toFloat()
      val h = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)!!.toFloat()
      val rot = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION)?.toIntOrNull() ?: 0
      r.release()
      if (rot % 180 != 0) h / w else w / h
    } else {
      val b = BitmapFactory.Options().apply { inJustDecodeBounds = true }
      ctx.contentResolver.openInputStream(u)?.use { BitmapFactory.decodeStream(it, null, b) }
      val o = ctx.contentResolver.openInputStream(u)?.use { android.media.ExifInterface(it).getAttributeInt(android.media.ExifInterface.TAG_ORIENTATION, 1) } ?: 1
      val swap = o == android.media.ExifInterface.ORIENTATION_ROTATE_90 || o == android.media.ExifInterface.ORIENTATION_ROTATE_270
      if (swap) b.outHeight.toFloat() / b.outWidth else b.outWidth.toFloat() / b.outHeight
    }
  }.getOrDefault(16f / 9f)

  /** Frame used for the AI subject mask (photo itself, or the chosen video frame), ~1024 px. */
  private fun subjectFrame(u: Uri, isVideo: Boolean, ms: Long): Bitmap? = runCatching {
    if (isVideo) {
      val r = MediaMetadataRetriever()
      if (u.scheme == "file") r.setDataSource(u.path) else r.setDataSource(ctx, u)
      val f = if (Build.VERSION.SDK_INT >= 27) r.getScaledFrameAtTime(ms * 1000, MediaMetadataRetriever.OPTION_CLOSEST_SYNC, 1024, 1024) else r.getFrameAtTime(ms * 1000)
      r.release(); f
    } else {
      val b = BitmapFactory.Options().apply { inJustDecodeBounds = true }
      ctx.contentResolver.openInputStream(u)?.use { BitmapFactory.decodeStream(it, null, b) }
      var sm = 1; while (maxOf(b.outWidth, b.outHeight) / (sm * 2) >= 1024) sm *= 2
      val bmp = ctx.contentResolver.openInputStream(u)?.use { BitmapFactory.decodeStream(it, null, BitmapFactory.Options().apply { inSampleSize = sm }) } ?: return@runCatching null
      val o = ctx.contentResolver.openInputStream(u)?.use { android.media.ExifInterface(it).getAttributeInt(android.media.ExifInterface.TAG_ORIENTATION, 1) } ?: 1
      val deg = when (o) { android.media.ExifInterface.ORIENTATION_ROTATE_90 -> 90; android.media.ExifInterface.ORIENTATION_ROTATE_180 -> 180; android.media.ExifInterface.ORIENTATION_ROTATE_270 -> 270; else -> 0 }
      if (deg == 0) bmp else Bitmap.createBitmap(bmp, 0, 0, bmp.width, bmp.height, android.graphics.Matrix().apply { postRotate(deg.toFloat()) }, true)
    }
  }.getOrNull()

  /**
   * The built-in sample photo used to preview looks and LUTs everywhere in the app (camera look drawer,
   * LUT library, film looks). Copied once from the APK's assets to a file. Resolves its file:// uri.
   */
  @ReactMethod fun sampleImage(promise: Promise) {
    exec.execute {
      runCatching {
        val f = File(ctx.filesDir, "sample_preview_v1.jpg")
        if (!f.exists() || f.length() == 0L) ctx.assets.open("sample_preview.jpg").use { input -> f.outputStream().use { input.copyTo(it) } }
        promise.resolve(Uri.fromFile(f).toString())
      }.onFailure { promise.reject("SAMPLE", it.message ?: "Sample photo missing.", it) }
    }
  }

  /** What the source is (HDR / transfer / codec / bit depth), so the export sheet can offer the right options. */
  @ReactMethod fun probeMedia(uri: String, isVideo: Boolean, promise: Promise) {
    exec.execute {
      runCatching {
        val m = PostGrade.probe(ctx, Uri.parse(uri), isVideo)
        promise.resolve(Arguments.createMap().apply {
          putBoolean("hdr", m["hdr"] as Boolean); putString("transfer", m["transfer"] as String)
          putString("codec", m["codec"] as String); putInt("bitDepth", m["bitDepth"] as Int)
        })
      }.onFailure { promise.reject("PROBE", it.message ?: "Could not read the file.", it) }
    }
  }

  /** Imports a picture to use as an image mask (upright, ≤ 1024 px, transparency kept). Resolves {id, w, h, uri}. */
  @ReactMethod fun maskImageImport(uri: String, promise: Promise) {
    exec.execute {
      try {
        val bmp = subjectFrame(Uri.parse(uri), false, 0) ?: error("Could not read that picture.")
        val (id, w, h) = MaskRaster.importImage(bmp)
        bmp.recycle()
        promise.resolve(Arguments.createMap().apply {
          putString("id", id); putInt("w", w); putInt("h", h)
          putString("uri", Uri.fromFile(File(MaskRaster.imageDir, "$id.png")).toString())
        })
      } catch (e: Exception) { promise.reject("MASK_IMAGE", e.message ?: "Could not import the picture.", e) }
    }
  }

  @ReactMethod fun cancelExport(promise: Promise) { MediaLibrary.main.post { if (!Timeline.cancel()) PostGrade.cancel(); promise.resolve(true) } }

  // ─────────── analysis: stabilise, motion tracking, auto upright ───────────
  private val analysisExec = Executors.newSingleThreadExecutor()
  @Volatile private var analysisCancelled = false
  private fun emitAnalysis(p: Float) = runCatching {
    ctx.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
      .emit("CineStudioAnalysis", Arguments.createMap().apply { putDouble("progress", p.toDouble()) })
  }
  @ReactMethod fun cancelAnalysis(promise: Promise) { analysisCancelled = true; promise.resolve(true) }

  /** Measures camera shake in a video; resolves the id of the smoothed path (grade fx.stabId). */
  @ReactMethod fun stabilize(uri: String, promise: Promise) {
    analysisCancelled = false
    analysisExec.execute {
      try { promise.resolve(Stabilizer.analyze(ctx, Uri.parse(uri), { emitAnalysis(it) }, { analysisCancelled })) }
      catch (e: Exception) { promise.reject("STABILIZE", e.message ?: "Could not stabilise this clip.", e) }
    }
  }

  /** Follows a mask's area through the clip; resolves [ms, dx, dy, …] keyframes. */
  @ReactMethod fun trackMask(uri: String, x: Double, y: Double, rx: Double, ry: Double, startMs: Double, promise: Promise) {
    analysisCancelled = false
    analysisExec.execute {
      try {
        val k = Tracker.track(ctx, Uri.parse(uri), x.toFloat(), y.toFloat(), rx.toFloat(), ry.toFloat(), startMs.toLong(), { emitAnalysis(it) }, { analysisCancelled })
        promise.resolve(Arguments.fromList(k.map { it.toDouble() }))
      } catch (e: Exception) { promise.reject("TRACK", e.message ?: "Could not track this area.", e) }
    }
  }

  /** Suggested straighten angle (degrees) from the picture's strong lines. */
  @ReactMethod fun autoUpright(uri: String, isVideo: Boolean, frameMs: Double, promise: Promise) {
    analysisExec.execute {
      try {
        val f = subjectFrame(Uri.parse(uri), isVideo, frameMs.toLong()) ?: error("Could not read the picture.")
        val a = Geometry.autoAngle(f)
        if (a.isNaN()) promise.reject("UPRIGHT", "No clear straight lines found. Set the angle by hand.") else promise.resolve(a.toDouble())
      } catch (e: Exception) { promise.reject("UPRIGHT", e.message ?: "Could not straighten automatically.", e) }
    }
  }

  // ─────────── backup ───────────
  /** Writes looks + groups (JSON from the app) and every LUT (as .cube text) to one backup file in Download/CineCraft. */
  @ReactMethod fun backupExport(appJson: String, promise: Promise) {
    exec.execute {
      try {
        val j = JSONObject(appJson).put("luts", LutLibrary.backupLuts(ctx)).put("format", "cinecraft-backup-1")
        val name = "CineCraft backup ${java.text.SimpleDateFormat("yyyy-MM-dd HHmm", java.util.Locale.US).format(java.util.Date())}.json"
        promise.resolve(LutLibrary.saveDownload(ctx, name, j.toString().toByteArray(), "application/json"))
      } catch (e: Exception) { promise.reject("BACKUP", e.message ?: "Could not write the backup.", e) }
    }
  }
  /** Reads a backup file: restores its LUTs and resolves {app (JSON string), lutIds (old → new)}. */
  @ReactMethod fun backupImport(uri: String, promise: Promise) {
    exec.execute {
      try {
        val text = ctx.contentResolver.openInputStream(Uri.parse(uri))?.use { it.readBytes().decodeToString() } ?: error("Could not read the file.")
        if (text.length > 64_000_000) error("This file is too large.")
        val j = JSONObject(text)
        if (j.optString("format") != "cinecraft-backup-1") error("This is not a CineCraft backup.")
        val map = LutLibrary.restoreLuts(ctx, j.optJSONArray("luts") ?: JSONArray())
        j.remove("luts")
        promise.resolve(Arguments.createMap().apply { putString("app", j.toString()); putString("lutIds", map.toString()) })
      } catch (e: Exception) { promise.reject("BACKUP", e.message ?: "Could not read the backup.", e) }
    }
  }

  // ─────────── timeline ───────────
  @ReactMethod fun exportTimeline(project: String, name: String, promise: Promise) {
    val j = runCatching { JSONObject(project) }.getOrElse { promise.reject("TIMELINE", "Bad project."); return }
    MediaLibrary.main.post {
      Timeline.export(ctx, j, name, { emitProgress(it) }) { item, err ->
        if (item != null) promise.resolve(itemMap(item)) else promise.reject("TIMELINE", err ?: "Export failed.")
      }
    }
  }

  private var recorder: android.media.MediaRecorder? = null
  private var voiceFile: File? = null
  /** Records a voiceover (AAC in .m4a) until voiceStop. */
  @ReactMethod fun voiceStart(promise: Promise) {
    try {
      voiceStopQuiet()
      val f = File(File(ctx.filesDir, "voice").apply { mkdirs() }, "vo_${System.currentTimeMillis()}.m4a")
      val r = (if (Build.VERSION.SDK_INT >= 31) android.media.MediaRecorder(ctx) else @Suppress("DEPRECATION") android.media.MediaRecorder()).apply {
        setAudioSource(android.media.MediaRecorder.AudioSource.MIC)
        setOutputFormat(android.media.MediaRecorder.OutputFormat.MPEG_4)
        setAudioEncoder(android.media.MediaRecorder.AudioEncoder.AAC)
        setAudioEncodingBitRate(128_000); setAudioSamplingRate(48_000)
        setOutputFile(f.absolutePath)
        prepare(); start()
      }
      recorder = r; voiceFile = f
      promise.resolve(true)
    } catch (e: Exception) { voiceStopQuiet(); promise.reject("VOICE", e.message ?: "Could not start recording (microphone permission?).", e) }
  }
  @ReactMethod fun voiceStop(promise: Promise) {
    val f = voiceFile
    val ok = runCatching { recorder?.stop() }.isSuccess
    runCatching { recorder?.release() }; recorder = null; voiceFile = null
    if (ok && f != null && f.length() > 0) promise.resolve("file://${f.absolutePath}") else { f?.delete(); promise.reject("VOICE", "Nothing was recorded.") }
  }
  private fun voiceStopQuiet() { runCatching { recorder?.stop() }; runCatching { recorder?.release() }; recorder = null }

  @ReactMethod fun addListener(eventName: String) {}
  @ReactMethod fun removeListeners(count: Int) {}
}
