package com.cinecraftpro

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.media.ExifInterface
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.util.UnstableApi
import androidx.media3.effect.SingleColorLut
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
import java.io.File
import kotlin.math.max

/**
 * Applies a look / LOG conversion to a saved photo or video and saves the result as a NEW gallery
 * item (the original is never modified). All processing is on-device (Media3 Transformer on the
 * phone's hardware encoder for video).
 */
@androidx.annotation.OptIn(markerClass = [UnstableApi::class])
object PostGrade {
  private const val MAX_PHOTO_PIXELS = 26_000_000

  /** Photo output: JPEG (keeps Ultra HDR gain map when asked) or lossless PNG. Both are tagged sRGB. */
  /** rgb = the float LUT (16-bit precision path, dithered to 8-bit); null = the 8-bit ARGB table only. */
  class PhotoOpts(val format: String = "jpeg", val keepHdr: Boolean = true, val quality: Int = 95, val rgb: FloatArray? = null,
                  /** Grade and save in Display P3 (wider than sRGB; the LUT must be baked with display = false). */
                  val p3: Boolean = false,
                  /** HDR tools for Ultra HDR: highlights (-1..1 scales the gain map's range), peak (nits the highlights may reach). */
                  val hdr: HdrTools = HdrTools(),
                  /** Crop / straighten / perspective, applied to the upright picture before grading. */
                  val geo: Geometry? = null,
                  /** Write here instead of the gallery (HDR preview), and cap the size. */
                  val outFile: File? = null, val maxPixels: Long = MAX_PHOTO_PIXELS.toLong(),
                  /** Capture date to give the saved copy (ms since 1970), or null for "now". */
                  val dateMs: Long? = null)

  /** HDR-only grade controls. highlights −1..1 (dimmer / brighter HDR highlights), sat −1..1 (highlight colour), peak in nits. */
  class HdrTools(val highlights: Float = 0f, val sat: Float = 0f, val peak: Float = 1000f) {
    val any get() = highlights != 0f || sat != 0f || peak < 1000f
    companion object {
      fun from(j: org.json.JSONObject?) = if (j == null) HdrTools() else HdrTools(
        j.optDouble("highlights", 0.0).toFloat().coerceIn(-1f, 1f), j.optDouble("sat", 0.0).toFloat().coerceIn(-1f, 1f),
        j.optDouble("peak", 1000.0).toFloat().coerceIn(203f, 1000f))
    }
  }

  /** What the source photo / video is, for the export sheet. */
  fun probe(ctx: Context, src: Uri, isVideo: Boolean): Map<String, Any> {
    if (isVideo) {
      val v = videoInfo(ctx, src)
      return mapOf("hdr" to v.hdr, "transfer" to (when (v.transfer) { MediaFormat.COLOR_TRANSFER_HLG -> "HLG"; MediaFormat.COLOR_TRANSFER_ST2084 -> "PQ"; else -> "SDR" }),
        "codec" to (if (v.mime == MimeTypes.VIDEO_H265) "HEVC" else if (v.mime == MimeTypes.VIDEO_H264) "H.264" else v.mime.substringAfter('/')),
        "bitDepth" to (if (v.hdr || v.tenBit) 10 else 8))
    }
    var gain = false
    if (android.os.Build.VERSION.SDK_INT >= 34) runCatching {
      val o = BitmapFactory.Options().apply { inSampleSize = 16 }
      ctx.contentResolver.openInputStream(src)?.use { BitmapFactory.decodeStream(it, null, o) }?.let { gain = it.hasGainmap(); it.recycle() }
    }
    return mapOf("hdr" to gain, "transfer" to (if (gain) "Ultra HDR" else "SDR"), "codec" to "Photo", "bitDepth" to 8)
  }

  private fun orientMatrix(orientation: Int) = android.graphics.Matrix().apply {
    when (orientation) {
      ExifInterface.ORIENTATION_ROTATE_90 -> postRotate(90f); ExifInterface.ORIENTATION_ROTATE_180 -> postRotate(180f)
      ExifInterface.ORIENTATION_ROTATE_270 -> postRotate(270f); ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> postScale(-1f, 1f)
      ExifInterface.ORIENTATION_FLIP_VERTICAL -> postScale(1f, -1f)
      ExifInterface.ORIENTATION_TRANSPOSE -> { postRotate(90f); postScale(-1f, 1f) }
      ExifInterface.ORIENTATION_TRANSVERSE -> { postRotate(270f); postScale(-1f, 1f) }
    }
  }

  @androidx.annotation.RequiresApi(29)
  fun gradePhoto(ctx: Context, src: Uri, lut: IntArray, displayName: String, progress: (Float) -> Unit, post: ((Bitmap) -> Unit)? = null,
                 opts: PhotoOpts = PhotoOpts()): MediaLibrary.Item {
    val resolver = ctx.contentResolver
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    resolver.openInputStream(src)?.use { BitmapFactory.decodeStream(it, null, bounds) }
    if (bounds.outWidth <= 0) error("This photo could not be read.")
    var sample = 1
    while (bounds.outWidth.toLong() * bounds.outHeight / (sample.toLong() * sample) > opts.maxPixels) sample *= 2
    val decode = BitmapFactory.Options().apply { inSampleSize = sample; inMutable = true; inPreferredConfig = Bitmap.Config.ARGB_8888 }
    // Display P3: decode into P3 (keeps a P3 photo's wide colours; converts an sRGB photo), then let the grading code see the
    // raw P3 numbers by re-tagging (no conversion) as sRGB; the P3 tag goes back on before saving.
    if (opts.p3) decode.inPreferredColorSpace = android.graphics.ColorSpace.get(android.graphics.ColorSpace.Named.DISPLAY_P3)
    var bmp = resolver.openInputStream(src)?.use { BitmapFactory.decodeStream(it, null, decode) } ?: error("This photo could not be decoded.")
    if (opts.p3) bmp.setColorSpace(android.graphics.ColorSpace.get(android.graphics.ColorSpace.Named.SRGB))
    var orientation = runCatching {
      resolver.openInputStream(src)?.use { ExifInterface(it).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL) }
    }.getOrNull() ?: ExifInterface.ORIENTATION_NORMAL
    opts.geo?.let { g ->
      // geometry is defined on the upright picture: rotate the pixels first, then crop / straighten (gain map is dropped)
      if (orientation != ExifInterface.ORIENTATION_NORMAL) {
        val r = Bitmap.createBitmap(bmp, 0, 0, bmp.width, bmp.height, orientMatrix(orientation), true)
        if (r !== bmp) { bmp.recycle(); bmp = r }
        orientation = ExifInterface.ORIENTATION_NORMAL
      }
      val out = g.applyBitmap(bmp)
      if (out !== bmp) { bmp.recycle(); bmp = out }
      if (!bmp.isMutable) bmp = bmp.copy(Bitmap.Config.ARGB_8888, true)
    }
    try {
      val prog = { f: Float -> progress(f * (if (post != null) 0.6f else 0.9f)) }
      if (opts.rgb != null) Grading.applyFloatToBitmap(bmp, opts.rgb, Grading.LUT_SIZE, prog) else Grading.applyToBitmap(bmp, lut, onProgress = prog)
      post?.let { it(bmp); progress(0.9f) }
      val png = opts.format == "png"
      // Ultra HDR: the original gain map rides along on the graded SDR base (Android 14+ writes it into the JPEG).
      if (android.os.Build.VERSION.SDK_INT >= 34 && bmp.hasGainmap() && (png || !opts.keepHdr)) bmp.gainmap = null
      if (android.os.Build.VERSION.SDK_INT >= 34 && bmp.hasGainmap() && opts.hdr.any) bmp.gainmap?.let { gm ->
        // HDR highlights scale the gain map's (log) range; the peak caps how far above SDR white highlights may go.
        val k = 1f + opts.hdr.highlights
        val cap = opts.hdr.peak / 203f
        val mx = gm.ratioMax.map { Math.pow(it.toDouble(), k.toDouble()).toFloat().coerceIn(1.001f, max(1.001f, cap)) }
        val mn = gm.ratioMin.map { Math.pow(it.toDouble(), k.toDouble()).toFloat() }
        gm.setRatioMax(mx[0], mx[1], mx[2]); gm.setRatioMin(mn[0], mn[1], mn[2])
        gm.displayRatioForFullHdr = minOf(max(1.001f, Math.pow(gm.displayRatioForFullHdr.toDouble(), k.toDouble()).toFloat()), max(1.001f, cap))
        bmp.gainmap = gm
      }
      if (png && orientation != ExifInterface.ORIENTATION_NORMAL) {
        // PNG has no reliable orientation tag: rotate the pixels instead.
        val r = Bitmap.createBitmap(bmp, 0, 0, bmp.width, bmp.height, orientMatrix(orientation), true)
        if (r !== bmp) { bmp.recycle(); bmp = r }
      }
      if (opts.p3) bmp.setColorSpace(android.graphics.ColorSpace.get(android.graphics.ColorSpace.Named.DISPLAY_P3))
      val tmp = File(ctx.cacheDir, "grade_${System.nanoTime()}.${if (png) "png" else "jpg"}")
      try {
        // Bitmaps are sRGB here; Skia embeds the colour profile (ICC) for PNG, and JPEG gets the EXIF sRGB tag.
        tmp.outputStream().use { bmp.compress(if (png) Bitmap.CompressFormat.PNG else Bitmap.CompressFormat.JPEG, opts.quality.coerceIn(60, 100), it) }
        if (!png) runCatching {
          ExifInterface(tmp.absolutePath).apply {
            setAttribute(ExifInterface.TAG_ORIENTATION, orientation.toString())
            // EXIF ColorSpace 1 = sRGB; 65535 = "uncalibrated" (the embedded Display P3 ICC profile then applies)
            setAttribute(ExifInterface.TAG_COLOR_SPACE, if (opts.p3) "65535" else "1")
            saveAttributes()
          }
        }
        val name = "$displayName.${if (png) "png" else "jpg"}"
        opts.outFile?.let { out ->
          tmp.copyTo(out, overwrite = true); progress(1f)
          return MediaLibrary.Item(android.net.Uri.fromFile(out).toString(), name, false, System.currentTimeMillis(), out.length(), 0, bmp.width, bmp.height)
        }
        val uri = MediaLibrary.insertInto(ctx, tmp, name, video = false, dateMs = opts.dateMs)
        progress(1f)
        return MediaLibrary.Item(uri.toString(), name, false, System.currentTimeMillis(), tmp.length(), 0, bmp.width, bmp.height)
      } finally { tmp.delete() }
    } finally { bmp.recycle() }
  }

  class VideoJob(val transformer: Transformer, val tmp: File, val done: (MediaLibrary.Item?, String?) -> Unit) { @Volatile var cancelled = false }
  @Volatile var current: VideoJob? = null

  class VideoInfo(val mime: String, val bitrate: Int, val transfer: Int, val tenBit: Boolean, val width: Int = 0, val height: Int = 0) {
    val hdr get() = transfer == MediaFormat.COLOR_TRANSFER_HLG || transfer == MediaFormat.COLOR_TRANSFER_ST2084
  }

  fun videoInfo(ctx: Context, src: Uri): VideoInfo {
    var mime = MimeTypes.VIDEO_H264; var bitrate = 0; var transfer = 0; var tenBit = false; var vw = 0; var vh = 0
    runCatching {
      val ex = MediaExtractor(); ex.setDataSource(ctx, src, null)
      for (i in 0 until ex.trackCount) {
        val f = ex.getTrackFormat(i); val m = f.getString(MediaFormat.KEY_MIME) ?: continue
        if (m.startsWith("video/")) {
          mime = m
          if (f.containsKey(MediaFormat.KEY_WIDTH)) vw = f.getInteger(MediaFormat.KEY_WIDTH)
          if (f.containsKey(MediaFormat.KEY_HEIGHT)) vh = f.getInteger(MediaFormat.KEY_HEIGHT)
          if (f.containsKey(MediaFormat.KEY_BIT_RATE)) bitrate = f.getInteger(MediaFormat.KEY_BIT_RATE)
          if (f.containsKey(MediaFormat.KEY_COLOR_TRANSFER)) transfer = f.getInteger(MediaFormat.KEY_COLOR_TRANSFER)
          if (f.containsKey(MediaFormat.KEY_PROFILE)) {
            val p = f.getInteger(MediaFormat.KEY_PROFILE)
            tenBit = m == MimeTypes.VIDEO_H265 && (p == android.media.MediaCodecInfo.CodecProfileLevel.HEVCProfileMain10 ||
              p == android.media.MediaCodecInfo.CodecProfileLevel.HEVCProfileMain10HDR10 ||
              p == android.media.MediaCodecInfo.CodecProfileLevel.HEVCProfileMain10HDR10Plus)
          }
        }
      }
      ex.release()
    }
    if (bitrate <= 0) runCatching {
      val r = MediaMetadataRetriever(); r.setDataSource(ctx, src)
      bitrate = (r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_BITRATE)?.toIntOrNull() ?: 0)
      r.release()
    }
    return VideoInfo(mime, bitrate, transfer, tenBit, vw, vh)
  }

  /** codec: auto (same as source) / h264 / hevc. keepHdr: 10-bit HDR HEVC out for HDR sources, else tone-mapped SDR. */
  class VideoOpts(val codec: String = "auto", val keepHdr: Boolean = true, val rgb: FloatArray? = null, val hdr: HdrTools = HdrTools(),
                  /** Custom bitrate in Mbit/s (0 = match the source). Capped at what the encoder supports. */
                  val bitrateMbps: Float = 0f,
                  /** Capture date to give the saved copy (ms since 1970), or null for "now". */
                  val dateMs: Long? = null)

  /**
   * Must be called on the main thread. fxFor builds the position-based effects (masks, grain…); it runs on the
   * GL side and adapts to HDR by itself. note() reports what was actually produced (e.g. an HDR → SDR fallback).
   */
  @androidx.annotation.RequiresApi(29)
  fun gradeVideo(
    ctx: Context, src: Uri, lut: IntArray, displayName: String,
    progress: (Float) -> Unit, done: (MediaLibrary.Item?, String?) -> Unit,
    extraEffects: List<androidx.media3.common.Effect> = emptyList(), bitrateScale: Float = 1f,
    opts: VideoOpts = VideoOpts(), note: (String) -> Unit = {},
  ) {
    if (current != null) { done(null, "Another export is already running."); return }
    val info = videoInfo(ctx, src)
    val keepHdr = info.hdr && opts.keepHdr
    var mime = when (opts.codec) {
      "h264" -> MimeTypes.VIDEO_H264
      "hevc" -> MimeTypes.VIDEO_H265
      else -> if (info.mime == MimeTypes.VIDEO_H265 || info.mime == MimeTypes.VIDEO_H264) info.mime else MimeTypes.VIDEO_H264
    }
    if (keepHdr) mime = MimeTypes.VIDEO_H265  // HDR needs 10-bit HEVC
    val bitrate = if (opts.bitrateMbps > 0f) {
      val cap = VideoEncoders.maxBitrate(mime, info.width, info.height)
      (opts.bitrateMbps * 1_000_000).toInt().let { if (cap > 0) minOf(it, cap) else it }
    } else info.bitrate

    val tmp = File(ctx.cacheDir, "grade_${System.nanoTime()}.mp4")
    val encoderSettings = VideoEncoderSettings.Builder().apply { if (bitrate > 0) setBitrate((bitrate * bitrateScale).toInt().coerceAtLeast(2_000_000)) }.build()
    // Media3's LUT effect is SDR-only, so HDR output uses our own LUT shader.
    val effect: androidx.media3.common.Effect = when {
      keepHdr || opts.rgb != null -> HdrGradeEffect(lut, Grading.LUT_SIZE, opts.rgb, opts.hdr)
      else -> SingleColorLut.createFromCube(Grading.toCube(lut))
    }
    val item = EditedMediaItem.Builder(MediaItem.fromUri(src))
      .setEffects(Effects(emptyList(), listOf(effect) + extraEffects))
      .build()
    val composition = Composition.Builder(EditedMediaItemSequence.Builder(item).build())
      .setHdrMode(if (keepHdr || !info.hdr) Composition.HDR_MODE_KEEP_HDR else Composition.HDR_MODE_TONE_MAP_HDR_TO_SDR_USING_OPEN_GL)
      .build()

    lateinit var job: VideoJob
    val poll = object : Runnable {
      val holder = ProgressHolder()
      override fun run() {
        if (current !== job) return
        if (job.transformer.getProgress(holder) == Transformer.PROGRESS_STATE_AVAILABLE) progress(holder.progress / 100f * 0.95f)
        MediaLibrary.main.postDelayed(this, 300)
      }
    }
    val transformer = Transformer.Builder(ctx)
      .setVideoMimeType(mime)
      .setEncoderFactory(DefaultEncoderFactory.Builder(ctx).setRequestedVideoEncoderSettings(encoderSettings).setEnableFallback(true).build())
      .addListener(object : Transformer.Listener {
        override fun onCompleted(composition: Composition, exportResult: ExportResult) {
          current = null
          Thread {
            try {
              val name = "$displayName.mp4"
              val uri = MediaLibrary.insertInto(ctx, tmp, name, video = true, dateMs = opts.dateMs)
              val bytes = tmp.length()
              note(if (keepHdr) "10-bit HDR · HEVC" else if (info.hdr) "HDR tone-mapped to SDR · ${if (mime == MimeTypes.VIDEO_H265) "HEVC" else "H.264"}"
                else "SDR Rec.709 · ${if (mime == MimeTypes.VIDEO_H265) "HEVC" else "H.264"}")
              progress(1f)
              done(MediaLibrary.Item(uri.toString(), name, true, System.currentTimeMillis(), bytes, exportResult.durationMs, 0, 0), null)
            } catch (e: Exception) {
              done(null, e.message ?: "Could not save the graded video.")
            } finally { tmp.delete() }
          }.start()
        }
        override fun onError(composition: Composition, exportResult: ExportResult, exportException: ExportException) {
          if (job.cancelled) return
          current = null
          tmp.delete()
          if (keepHdr) {
            // This phone could not encode 10-bit HDR: try again as tone-mapped SDR rather than failing.
            MediaLibrary.main.post {
              gradeVideo(ctx, src, lut, displayName, progress, done, extraEffects, bitrateScale, VideoOpts(opts.codec, keepHdr = false, rgb = opts.rgb, hdr = opts.hdr, bitrateMbps = opts.bitrateMbps)) {
                note("$it (this phone could not export HDR)")
              }
            }
            return
          }
          done(null, exportException.message ?: "Export failed.")
        }
      })
      .build()
    job = VideoJob(transformer, tmp, done)
    current = job
    try {
      transformer.start(composition, tmp.absolutePath)
      MediaLibrary.main.post(poll)
    } catch (e: Exception) {
      current = null; tmp.delete()
      done(null, e.message ?: "Export could not start.")
    }
  }

  /** Main thread. */
  fun cancel() {
    val job = current ?: return
    job.cancelled = true
    runCatching { job.transformer.cancel() }
    current = null
    job.tmp.delete()
    job.done(null, "Cancelled.")
  }
}
