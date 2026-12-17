package com.cinecraftpro

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Gainmap
import android.graphics.ImageFormat
import android.graphics.Matrix
import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import androidx.annotation.RequiresApi
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.exp
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow

/**
 * One video frame as a photo. SDR clips: the decoded frame. HDR clips (HLG / PQ) on Android 14+: the frame is decoded
 * at 10 bits and saved as an Ultra HDR JPEG, an SDR base picture plus a gain map holding the extra highlight range, so
 * HDR screens show the frame in HDR and every other viewer sees a well-exposed SDR photo.
 */
object FrameGrab {
  class Result(val file: File, val hdr: Boolean, val note: String?)

  fun grab(ctx: Context, src: Uri, timeMs: Long, maxSide: Int = 0): Result {
    val info = PostGrade.videoInfo(ctx, src)
    if (info.hdr && Build.VERSION.SDK_INT >= 34) {
      val r = runCatching { grabHdr(ctx, src, timeMs, info.transfer == MediaFormat.COLOR_TRANSFER_ST2084, maxSide) }
      r.getOrNull()?.let { return it }
      return grabSdr(ctx, src, timeMs, maxSide).let { Result(it.file, false, "Saved as SDR: this phone could not decode the frame in HDR.") }
    }
    return grabSdr(ctx, src, timeMs, maxSide)
  }

  private fun retriever(ctx: Context, src: Uri) = MediaMetadataRetriever().apply { if (src.scheme == "file") setDataSource(src.path) else setDataSource(ctx, src) }

  private fun grabSdr(ctx: Context, src: Uri, timeMs: Long, maxSide: Int): Result {
    val r = retriever(ctx, src)
    try {
      var bmp = r.getFrameAtTime(timeMs * 1000, MediaMetadataRetriever.OPTION_CLOSEST) ?: error("Could not read this frame.")
      if (maxSide > 0 && max(bmp.width, bmp.height) > maxSide) {
        val s = maxSide.toFloat() / max(bmp.width, bmp.height)
        bmp = Bitmap.createScaledBitmap(bmp, (bmp.width * s).toInt(), (bmp.height * s).toInt(), true)
      }
      val f = File(ctx.cacheDir, "frame_${System.nanoTime()}.jpg")
      f.outputStream().use { bmp.compress(Bitmap.CompressFormat.JPEG, 97, it) }
      bmp.recycle()
      return Result(f, false, null)
    } finally { r.release() }
  }

  /** Decodes the frame at or just after timeMs as 10-bit YUV (P010). */
  @RequiresApi(34)
  private fun grabHdr(ctx: Context, src: Uri, timeMs: Long, pq: Boolean, maxSide: Int): Result {
    val ex = MediaExtractor()
    if (src.scheme == "file") ex.setDataSource(src.path!!) else ex.setDataSource(ctx, src, null)
    val track = (0 until ex.trackCount).first { ex.getTrackFormat(it).getString(MediaFormat.KEY_MIME)?.startsWith("video/") == true }
    ex.selectTrack(track)
    val fmt = ex.getTrackFormat(track)
    val mime = fmt.getString(MediaFormat.KEY_MIME)!!
    fmt.setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatYUVP010)
    val codec = MediaCodec.createDecoderByType(mime)
    val rotation = runCatching { retriever(ctx, src).let { r -> (r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION)?.toIntOrNull() ?: 0).also { r.release() } } }.getOrDefault(0)
    try {
      codec.configure(fmt, null, null, 0)
      codec.start()
      val target = timeMs * 1000
      ex.seekTo(target, MediaExtractor.SEEK_TO_PREVIOUS_SYNC)
      val bi = MediaCodec.BufferInfo()
      var inputDone = false
      var tries = 0
      while (tries++ < 4000) {
        if (!inputDone) {
          val ii = codec.dequeueInputBuffer(5_000)
          if (ii >= 0) {
            val n = ex.readSampleData(codec.getInputBuffer(ii)!!, 0)
            if (n < 0) { codec.queueInputBuffer(ii, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM); inputDone = true }
            else { codec.queueInputBuffer(ii, 0, n, ex.sampleTime, 0); ex.advance() }
          }
        }
        val oi = codec.dequeueOutputBuffer(bi, 5_000)
        if (oi < 0) continue
        val eos = bi.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0
        if (bi.presentationTimeUs >= target || eos) {
          val img = codec.getOutputImage(oi) ?: error("No frame image.")
          try {
            if (img.format != ImageFormat.YCBCR_P010) error("Decoder did not give 10-bit output.")
            return toUltraHdr(ctx, img, pq, rotation, maxSide)
          } finally { img.close(); codec.releaseOutputBuffer(oi, false) }
        }
        codec.releaseOutputBuffer(oi, false)
      }
      error("Could not reach this frame.")
    } finally {
      runCatching { codec.stop() }; codec.release(); ex.release()
    }
  }

  @RequiresApi(34)
  private fun toUltraHdr(ctx: Context, img: android.media.Image, pq: Boolean, rotation: Int, maxSide: Int): Result {
    val w0 = img.width; val h0 = img.height
    val step = if (maxSide > 0) max(1, (max(w0, h0) + maxSide - 1) / maxSide) else 1
    val w = w0 / step; val h = h0 / step
    val yP = img.planes[0]; val uP = img.planes[1]; val vP = img.planes[2]
    val yB = yP.buffer.order(ByteOrder.LITTLE_ENDIAN); val uB = uP.buffer.order(ByteOrder.LITTLE_ENDIAN); val vB = vP.buffer.order(ByteOrder.LITTLE_ENDIAN)
    fun s10(b: ByteBuffer, off: Int) = (b.getShort(off).toInt() and 0xffff) ushr 6

    // Headroom the gain map can encode: HLG reference peak 1000 nits, PQ graded up to ~2000 nits, over 203-nit SDR white.
    val rMax = if (pq) 2000f / 203f else 1000f / 203f
    val logMax = ln(rMax)
    val eps = 1f / 64f
    val base = IntArray(w * h)
    val gw = (w + 1) / 2; val gh = (h + 1) / 2
    val gain = ByteArray(gw * gh)
    val lin = FloatArray(3)
    for (y in 0 until h) for (x in 0 until w) {
      val sx = x * step; val sy = y * step
      val Y = (s10(yB, sy * yP.rowStride + sx * yP.pixelStride) - 64) / 876f
      val cx = sx / 2; val cy = sy / 2
      val cb = (s10(uB, cy * uP.rowStride + cx * uP.pixelStride) - 512) / 896f
      val cr = (s10(vB, cy * vP.rowStride + cx * vP.pixelStride) - 512) / 896f
      // BT.2020 non-constant luminance YCbCr → R'G'B' (HLG or PQ signal)
      val e = floatArrayOf(Y + 1.4746f * cr, Y - 0.16455f * cb - 0.57135f * cr, Y + 1.8814f * cb)
      if (pq) for (k in 0..2) lin[k] = pqToNits(e[k].coerceIn(0f, 1f)) / 203f
      else {
        for (k in 0..2) lin[k] = hlgToScene(e[k].coerceIn(0f, 1f))
        val ys = 0.2627f * lin[0] + 0.6780f * lin[1] + 0.0593f * lin[2]
        val ootf = if (ys > 0f) ys.pow(0.2f) else 0f  // HLG system gamma 1.2 at 1000 nits
        for (k in 0..2) lin[k] = lin[k] * ootf * 1000f / 203f
      }
      // BT.2020 → Rec.709 primaries (linear), relative to SDR white = 1.0
      val r = max(0f, 1.6605f * lin[0] - 0.5876f * lin[1] - 0.0728f * lin[2])
      val g = max(0f, -0.1246f * lin[0] + 1.1329f * lin[1] - 0.0083f * lin[2])
      val b = max(0f, -0.0182f * lin[0] - 0.1006f * lin[1] + 1.1187f * lin[2])
      val L = 0.2126f * r + 0.7152f * g + 0.0722f * b
      // SDR base: untouched up to 80 % of SDR white, then a smooth shoulder into white.
      val Ls = if (L <= 0.8f) L else 0.8f + 0.2f * (1f - exp(-(L - 0.8f) / 0.2f))
      val k = if (L > 1e-6f) Ls / L else 1f
      val sr = min(1f, r * k); val sg = min(1f, g * k); val sb = min(1f, b * k)
      base[y * w + x] = (0xff shl 24) or (enc(sr) shl 16) or (enc(sg) shl 8) or enc(sb)
      if (x % 2 == 0 && y % 2 == 0) {
        val sdrL = 0.2126f * sr + 0.7152f * sg + 0.0722f * sb
        val ratio = ((L + eps) / (sdrL + eps)).coerceIn(1f, rMax)
        gain[(y / 2) * gw + x / 2] = ((ln(ratio) / logMax) * 255f + 0.5f).toInt().coerceIn(0, 255).toByte()
      }
    }
    var bmp = Bitmap.createBitmap(base, w, h, Bitmap.Config.ARGB_8888)
    var gmBmp = Bitmap.createBitmap(gw, gh, Bitmap.Config.ALPHA_8).apply { copyPixelsFromBuffer(ByteBuffer.wrap(gain)) }
    if (rotation % 360 != 0) {
      val m = Matrix().apply { postRotate(rotation.toFloat()) }
      bmp = Bitmap.createBitmap(bmp, 0, 0, bmp.width, bmp.height, m, true)
      gmBmp = Bitmap.createBitmap(gmBmp, 0, 0, gmBmp.width, gmBmp.height, m, true)
    }
    val gm = Gainmap(gmBmp).apply {
      setRatioMin(1f, 1f, 1f); setRatioMax(rMax, rMax, rMax); setGamma(1f, 1f, 1f)
      setEpsilonSdr(eps, eps, eps); setEpsilonHdr(eps, eps, eps)
      minDisplayRatioForHdrTransition = 1f; displayRatioForFullHdr = rMax
    }
    bmp.gainmap = gm
    val f = File(ctx.cacheDir, "frame_${System.nanoTime()}.jpg")
    f.outputStream().use { bmp.compress(Bitmap.CompressFormat.JPEG, 97, it) }
    bmp.recycle()
    return Result(f, true, null)
  }

  private fun enc(l: Float): Int {
    val v = if (l <= 0.0031308f) 12.92f * l else 1.055f * l.pow(1f / 2.4f) - 0.055f
    return (v * 255f + 0.5f).toInt().coerceIn(0, 255)
  }
  private fun hlgToScene(e: Float): Float =
    if (e <= 0.5f) e * e / 3f else (exp((e - 0.55991073f) / 0.17883277f) + 0.28466892f) / 12f
  private fun pqToNits(e: Float): Float {
    val p = e.pow(1f / 78.84375f)
    return (max(p - 0.8359375f, 0f) / (18.8515625f - 18.6875f * p)).pow(1f / 0.1593017578125f) * 10000f
  }
}
