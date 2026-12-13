package com.cinecraftpro

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.net.Uri
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.audio.ChannelMixingAudioProcessor
import androidx.media3.common.audio.ChannelMixingMatrix
import androidx.media3.common.util.Size
import androidx.media3.common.util.UnstableApi
import androidx.media3.effect.BitmapOverlay
import androidx.media3.effect.MatrixTransformation
import androidx.media3.effect.OverlayEffect
import androidx.media3.effect.Presentation
import androidx.media3.transformer.Composition
import androidx.media3.transformer.DefaultEncoderFactory
import androidx.media3.transformer.EditedMediaItem
import androidx.media3.transformer.EditedMediaItemSequence
import androidx.media3.transformer.Effects
import androidx.media3.transformer.ExportException
import androidx.media3.transformer.ExportResult
import androidx.media3.transformer.ProgressHolder
import androidx.media3.transformer.Transformer
import androidx.media3.transformer.VideoEncoderSettings
import org.json.JSONObject
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Timeline export (multi-clip edit). Project JSON:
 * {clips:[{uri, isVideo, inMs, outMs, durMs (photos), grade (grade JSON object), mute, move: none|in|out|left|right}],
 *  titles:[{text, startMs, endMs, x, y (0..1), size (fraction of height), color, bg, font: sans|serif|mono}],
 *  music:{uri, volume, inMs}, voice:{uri, volume, atMs}, aspect: 0 = first clip, else width/height, height (px),
 *  vcr:{on, text, date} (camcorder-style date / time stamp), bitrateMbps}
 */
@androidx.annotation.OptIn(markerClass = [UnstableApi::class])
object Timeline {
  @Volatile private var job: PostGrade.VideoJob? = null

  /** Main thread. */
  fun export(ctx: Context, project: JSONObject, name: String, progress: (Float) -> Unit, done: (MediaLibrary.Item?, String?) -> Unit) {
    if (job != null || PostGrade.current != null) { done(null, "Another export is already running."); return }
    val clips = project.optJSONArray("clips") ?: run { done(null, "The timeline is empty."); return }
    if (clips.length() == 0) { done(null, "The timeline is empty."); return }
    val preview = project.optBoolean("preview", false)
    val height = if (preview) 480 else project.optInt("height", 1080).coerceIn(360, 2160)
    var aspect = project.optDouble("aspect", 0.0).toFloat()
    val items = ArrayList<EditedMediaItem>()
    var totalMs = 0L
    for (i in 0 until clips.length()) {
      val c = clips.getJSONObject(i)
      val uri = Uri.parse(c.getString("uri"))
      val isVideo = c.optBoolean("isVideo", true)
      if (aspect <= 0f) aspect = runCatching { mediaAspect(ctx, uri, isVideo) }.getOrDefault(16f / 9f)
      val mi = MediaItem.Builder().setUri(uri)
      val durMs: Long
      if (isVideo) {
        val inMs = c.optLong("inMs", 0L); val outMs = c.optLong("outMs", 0L)
        val cfg = MediaItem.ClippingConfiguration.Builder().setStartPositionMs(inMs)
        if (outMs > inMs) cfg.setEndPositionMs(outMs)
        mi.setClippingConfiguration(cfg.build())
        durMs = if (outMs > inMs) outMs - inMs else 0L
      } else {
        durMs = c.optLong("durMs", 3000L).coerceIn(300L, 60_000L)
        val path = (uri.lastPathSegment ?: "").lowercase()
        val type = runCatching { ctx.contentResolver.getType(uri) }.getOrNull()
          ?: when { path.endsWith(".png") -> MimeTypes.IMAGE_PNG; path.endsWith(".webp") -> MimeTypes.IMAGE_WEBP
            path.endsWith(".heic") || path.endsWith(".heif") -> MimeTypes.IMAGE_HEIF; else -> MimeTypes.IMAGE_JPEG }
        mi.setImageDurationMs(durMs).setMimeType(type)
      }
      totalMs += durMs
      // per-clip grade + film effects, camera move, then fit to the project frame
      val video = ArrayList<androidx.media3.common.Effect>()
      val g = c.optJSONObject("grade")
      if (g != null) {
        val rgb = GradeEngine.bakeJson(ctx, g.toString())
        video.add(HdrGradeEffect(GradeEngine.toArgb(rgb), Grading.LUT_SIZE, rgb, PostGrade.HdrTools.from(g.optJSONObject("hdr"))))
        val fx = FxParams(g.optJSONObject("fx")?.apply { remove("showMask"); put("masks", org.json.JSONArray()) })
        if (fx.any) video.add(StudioFxEffect(fx))
      }
      val move = c.optString("move", "none")
      if (move != "none") video.add(KenBurns(move, durMs * 1000L))
      video.add(Presentation.createForWidthAndHeight(even((height * aspect).toInt()), even(height), Presentation.LAYOUT_SCALE_TO_FIT_WITH_CROP))
      val b = EditedMediaItem.Builder(mi.build()).setEffects(Effects(emptyList(), video))
      if (!isVideo) b.setFrameRate(30)
      if (c.optBoolean("mute", false)) b.setRemoveAudio(true)
      items.add(b.build())
    }
    val sequences = ArrayList<EditedMediaItemSequence>()
    sequences.add(EditedMediaItemSequence.Builder(items).experimentalSetForceAudioTrack(true).build())
    project.optJSONObject("music")?.takeIf { it.optString("uri").isNotEmpty() }?.let { m ->
      val clip = MediaItem.ClippingConfiguration.Builder().setStartPositionMs(m.optLong("inMs", 0L)).build()
      val it = EditedMediaItem.Builder(MediaItem.Builder().setUri(m.getString("uri")).setClippingConfiguration(clip).build())
        .setRemoveVideo(true).setEffects(Effects(listOf(volume(m.optDouble("volume", 0.6).toFloat())), emptyList())).build()
      sequences.add(EditedMediaItemSequence.Builder(it).setIsLooping(true).build())
    }
    project.optJSONObject("voice")?.takeIf { it.optString("uri").isNotEmpty() }?.let { v ->
      val it = EditedMediaItem.Builder(MediaItem.fromUri(v.getString("uri")))
        .setRemoveVideo(true).setEffects(Effects(listOf(volume(v.optDouble("volume", 1.0).toFloat())), emptyList())).build()
      val at = v.optLong("atMs", 0L)
      sequences.add((if (at > 0) EditedMediaItemSequence.Builder(emptyList<EditedMediaItem>()).addGap(at * 1000L).addItem(it) else EditedMediaItemSequence.Builder(it)).build())
    }
    val overlays = TitleOverlay(project)
    val composition = Composition.Builder(sequences)
      .setHdrMode(Composition.HDR_MODE_TONE_MAP_HDR_TO_SDR_USING_OPEN_GL)
      .setEffects(Effects(emptyList(), if (overlays.any) listOf(OverlayEffect(listOf(overlays))) else emptyList()))
      .build()

    val tmp = File(ctx.cacheDir, "timeline_${System.nanoTime()}.mp4")
    val w = even((height * aspect).toInt())
    val mbps = project.optDouble("bitrateMbps", 0.0).toFloat()
    val br = if (mbps > 0f) (mbps * 1_000_000).toInt() else (w.toLong() * height * 30 * 0.12).toInt().coerceIn(4_000_000, 120_000_000)
    val mime = if (VideoEncoders.supports(MimeTypes.VIDEO_H265, w, height, 30)) MimeTypes.VIDEO_H265 else MimeTypes.VIDEO_H264
    val cap = VideoEncoders.maxBitrate(mime, w, height)
    val settings = VideoEncoderSettings.Builder().setBitrate(if (cap > 0) minOf(br, cap) else br).build()
    lateinit var j: PostGrade.VideoJob
    val poll = object : Runnable {
      val holder = ProgressHolder()
      override fun run() {
        if (job !== j) return
        if (j.transformer.getProgress(holder) == Transformer.PROGRESS_STATE_AVAILABLE) progress(holder.progress / 100f * 0.95f)
        MediaLibrary.main.postDelayed(this, 300)
      }
    }
    val transformer = Transformer.Builder(ctx)
      .setVideoMimeType(mime)
      .setEncoderFactory(DefaultEncoderFactory.Builder(ctx).setRequestedVideoEncoderSettings(settings).setEnableFallback(true).build())
      .addListener(object : Transformer.Listener {
        override fun onCompleted(composition: Composition, exportResult: ExportResult) {
          job = null
          Thread {
            try {
              val file = "$name.mp4"
              if (preview) {
                // quick low-resolution render for playback in the editor (kept in the cache, replaced each time)
                val dir = File(ctx.cacheDir, "timeline_preview").apply { mkdirs(); listFiles()?.forEach { it.delete() } }
                val out = File(dir, "p_${System.nanoTime()}.mp4"); tmp.renameTo(out)
                progress(1f)
                done(MediaLibrary.Item(Uri.fromFile(out).toString(), file, true, System.currentTimeMillis(), out.length(), exportResult.durationMs, w, height), null)
              } else {
                val uri = MediaLibrary.insertInto(ctx, tmp, file, video = true)
                progress(1f)
                done(MediaLibrary.Item(uri.toString(), file, true, System.currentTimeMillis(), tmp.length(), exportResult.durationMs, w, height), null)
              }
            } catch (e: Exception) { done(null, e.message ?: "Could not save the video.") } finally { tmp.delete() }
          }.start()
        }
        override fun onError(composition: Composition, exportResult: ExportResult, exportException: ExportException) {
          if (j.cancelled) return
          job = null; tmp.delete()
          done(null, exportException.message ?: "Export failed.")
        }
      }).build()
    j = PostGrade.VideoJob(transformer, tmp, done)
    job = j
    try { transformer.start(composition, tmp.absolutePath); MediaLibrary.main.post(poll) }
    catch (e: Exception) { job = null; tmp.delete(); done(null, e.message ?: "Export could not start.") }
  }

  fun cancel(): Boolean {
    val j = job ?: return false
    j.cancelled = true; runCatching { j.transformer.cancel() }; job = null; j.tmp.delete(); j.done(null, "Cancelled.")
    return true
  }

  private fun even(v: Int) = (v - v % 2).coerceAtLeast(2)

  private fun mediaAspect(ctx: Context, uri: Uri, isVideo: Boolean): Float {
    if (isVideo) {
      val r = android.media.MediaMetadataRetriever()
      try {
        if (uri.scheme == "file") r.setDataSource(uri.path) else r.setDataSource(ctx, uri)
        val w = r.extractMetadata(android.media.MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)!!.toFloat()
        val h = r.extractMetadata(android.media.MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)!!.toFloat()
        val rot = r.extractMetadata(android.media.MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION)?.toIntOrNull() ?: 0
        return if (rot % 180 != 0) h / w else w / h
      } finally { r.release() }
    }
    val o = android.graphics.BitmapFactory.Options().apply { inJustDecodeBounds = true }
    ctx.contentResolver.openInputStream(uri)?.use { android.graphics.BitmapFactory.decodeStream(it, null, o) }
    return o.outWidth.toFloat() / o.outHeight
  }

  private fun volume(v: Float): ChannelMixingAudioProcessor = ChannelMixingAudioProcessor().apply {
    val k = v.coerceIn(0f, 2f)
    putChannelMixingMatrix(ChannelMixingMatrix.createForConstantGain(1, 1).scaleBy(k))
    putChannelMixingMatrix(ChannelMixingMatrix.createForConstantGain(2, 2).scaleBy(k))
  }

  /** Slow camera move over a clip: zoom in / out, or pan left / right (on a slightly zoomed frame). */
  private class KenBurns(private val kind: String, private val durUs: Long) : MatrixTransformation {
    private var t0 = -1L
    override fun getMatrix(presentationTimeUs: Long): android.graphics.Matrix {
      if (t0 < 0) t0 = presentationTimeUs
      val p = if (durUs > 0) ((presentationTimeUs - t0).toFloat() / durUs).coerceIn(0f, 1f) else 0f
      val e = p * p * (3 - 2 * p) * 0.6f + p * 0.4f   // gentle ease
      val m = android.graphics.Matrix()
      when (kind) {
        "in" -> { val s = 1f + 0.15f * e; m.setScale(s, s) }
        "out" -> { val s = 1.15f - 0.15f * e; m.setScale(s, s) }
        "left" -> { m.setScale(1.12f, 1.12f); m.postTranslate(0.1f - 0.2f * e, 0f) }
        "right" -> { m.setScale(1.12f, 1.12f); m.postTranslate(-0.1f + 0.2f * e, 0f) }
      }
      return m
    }
  }

  /** Titles and the camcorder date stamp, drawn as one overlay the size of the frame (redrawn only when text changes). */
  class TitleOverlay(project: JSONObject) : BitmapOverlay() {
    private class T(val text: String, val s: Long, val e: Long, val x: Float, val y: Float, val size: Float, val color: Int, val bg: Boolean, val font: String)
    private val titles = (0 until (project.optJSONArray("titles")?.length() ?: 0)).mapNotNull { i ->
      project.optJSONArray("titles")?.optJSONObject(i)?.let {
        T(it.optString("text"), it.optLong("startMs", 0L) * 1000, it.optLong("endMs", 3000L) * 1000,
          it.optDouble("x", 0.5).toFloat(), it.optDouble("y", 0.8).toFloat(), it.optDouble("size", 0.07).toFloat().coerceIn(0.02f, 0.3f),
          runCatching { Color.parseColor(it.optString("color", "#ffffff")) }.getOrDefault(Color.WHITE), it.optBoolean("bg", false), it.optString("font", "sans"))
      }?.takeIf { it.text.isNotBlank() }
    }
    private val vcr = project.optJSONObject("vcr")?.takeIf { it.optBoolean("on", false) }
    private val vcrText = vcr?.optString("text", "PLAY ▶")?.ifBlank { null }
    private val vcrDate: Long = vcr?.optLong("date", 0L)?.takeIf { it > 0 } ?: System.currentTimeMillis()
    val any get() = titles.isNotEmpty() || vcr != null
    private var size = Size(1920, 1080)
    private var bmp: Bitmap? = null
    private var lastKey = ""

    override fun configure(videoSize: Size) { size = videoSize; lastKey = "" }

    override fun getBitmap(presentationTimeUs: Long): Bitmap {
      val active = titles.filter { presentationTimeUs in it.s until it.e }
      val clock = if (vcr != null) SimpleDateFormat("h:mm:ss a\nMMM. dd yyyy", Locale.US).format(Date(vcrDate + presentationTimeUs / 1000)).uppercase(Locale.US) else ""
      val key = active.joinToString("|") { it.text } + clock + size
      val b = bmp?.takeIf { it.width == size.width && it.height == size.height } ?: Bitmap.createBitmap(size.width, size.height, Bitmap.Config.ARGB_8888).also { bmp = it; lastKey = "" }
      if (key == lastKey) return b
      lastKey = key
      b.eraseColor(Color.TRANSPARENT)
      val cv = Canvas(b)
      val p = Paint(Paint.ANTI_ALIAS_FLAG)
      for (t in active) {
        p.typeface = when (t.font) { "serif" -> Typeface.create(Typeface.SERIF, Typeface.BOLD); "mono" -> Typeface.MONOSPACE; else -> Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD) }
        p.textSize = t.size * size.height; p.textAlign = Paint.Align.CENTER
        val lines = t.text.split('\n')
        val lh = p.textSize * 1.2f
        var y = t.y * size.height - (lines.size - 1) * lh / 2
        for (ln in lines) {
          val x = t.x * size.width
          if (t.bg) {
            val tw = p.measureText(ln)
            val bp = Paint().apply { color = 0x99000000.toInt() }
            cv.drawRect(x - tw / 2 - p.textSize * 0.3f, y - p.textSize, x + tw / 2 + p.textSize * 0.3f, y + p.textSize * 0.3f, bp)
          }
          p.color = 0x88000000.toInt(); cv.drawText(ln, x + p.textSize * 0.04f, y + p.textSize * 0.04f, p)
          p.color = t.color; cv.drawText(ln, x, y, p)
          y += lh
        }
      }
      if (vcr != null) {
        // camcorder on-screen display: mode top-left, date / time bottom-left, monospaced with a soft shadow
        p.typeface = Typeface.create(Typeface.MONOSPACE, Typeface.BOLD); p.textAlign = Paint.Align.LEFT
        p.textSize = size.height * 0.055f
        val m = size.height * 0.07f
        fun shadowText(s: String, x: Float, y: Float) { p.color = 0xaa000000.toInt(); cv.drawText(s, x + 3, y + 3, p); p.color = 0xfff2f2f2.toInt(); cv.drawText(s, x, y, p) }
        vcrText?.let { shadowText(it, m, m + p.textSize) }
        val ls = clock.split('\n')
        shadowText(ls[0], m, size.height - m - p.textSize * 1.25f)
        shadowText(ls.getOrElse(1) { "" }, m, size.height - m)
      }
      return b
    }
  }

  @Suppress("unused") private const val UNSET = C.TIME_UNSET
}
