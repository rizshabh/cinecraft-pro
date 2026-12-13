package com.cinecraftpro

import android.content.Context
import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMetadataRetriever
import android.net.Uri
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.max
import kotlin.math.min

/**
 * Video stabilisation (beta). Analysis decodes the clip once, measures how the picture moves from frame to frame
 * (shift + roll, by block matching on a small grey copy), then smooths that camera path. The correction (smooth path −
 * shaky path) is applied while rendering by the FX shader, which also zooms in a little so the frame edges stay hidden.
 */
object Stabilizer {
  /**
   * Per frame: time (ms) and the measured motion since the previous frame (dx, dy as fractions of the picture,
   * y down; roll in radians). The correction for a strength is built from it on demand: stronger = smoother path.
   */
  class Path(val t: FloatArray, val mx: FloatArray, val my: FloatArray, val ma: FloatArray) {
    private class C(val dx: FloatArray, val dy: FloatArray, val da: FloatArray, val zoom: Float)
    private val built = HashMap<Int, C>()
    @Synchronized private fun at(strength: Float): C {
      val key = (strength.coerceIn(0f, 1f) * 50).toInt()
      return built.getOrPut(key) {
        val st = key / 50f
        // stronger = smoother path and a little more zoom to hide the moving edges (1.06× … 1.20×)
        val sigma = 2f + 28f * st
        val zoom = 1.06f + 0.14f * st
        val margin = (1f - 1f / zoom) / 2f
        // a roll of θ moves the frame corners by about 0.9·θ (fraction of the frame), so share the margin
        val limRoll = minOf(0.02f, margin / 0.9f / 3f)
        val limXY = margin - 0.9f * limRoll
        val c = Motion.corrections(mx, my, ma, sigma, limXY, limRoll)
        C(c[0], c[1], c[2], zoom)
      }
    }
    fun zoom(strength: Float) = at(strength).zoom
    /** Correction for the frame shown at `ms` (nearest analysed frame), clamped so the edges stay hidden. */
    fun correctionAt(ms: Float, strength: Float): FloatArray {
      if (t.isEmpty()) return FloatArray(3)
      val c = at(strength)
      var i = t.binarySearch(ms)
      if (i < 0) { val ins = -i - 1; i = if (ins <= 0) 0 else if (ins >= t.size) t.size - 1 else if (ms - t[ins - 1] <= t[ins] - ms) ins - 1 else ins }
      // corrections are already kept inside the zoom margin by the constrained smoothing
      return floatArrayOf(c.dx[i], c.dy[i], c.da[i])
    }
  }

  private val cache = HashMap<String, Path>()
  @Volatile var dir: File? = null
  private val safeId = Regex("^[a-z0-9_]{4,40}$")

  @Synchronized fun load(id: String): Path? {
    if (!safeId.matches(id)) return null
    cache[id]?.let { return it }
    val f = File(dir ?: return null, "$id.stab"); if (!f.exists()) return null
    val bb = ByteBuffer.wrap(f.readBytes()).order(ByteOrder.LITTLE_ENDIAN)
    // format 2 stores −n (raw motion); older files held fixed corrections from the first analyser: re-analyse those
    val n = -bb.int
    if (n <= 0) return null
    val t = FloatArray(n); val dx = FloatArray(n); val dy = FloatArray(n); val da = FloatArray(n)
    for (i in 0 until n) { t[i] = bb.float; dx[i] = bb.float; dy[i] = bb.float; da[i] = bb.float }
    return Path(t, dx, dy, da).also { cache[id] = it }
  }

  private fun save(id: String, p: Path) {
    val n = p.t.size
    val bb = ByteBuffer.allocate(4 + n * 16).order(ByteOrder.LITTLE_ENDIAN)
    bb.putInt(-n); for (i in 0 until n) { bb.putFloat(p.t[i]); bb.putFloat(p.mx[i]); bb.putFloat(p.my[i]); bb.putFloat(p.ma[i]) }
    File(dir!!.apply { mkdirs() }, "$id.stab").writeBytes(bb.array())
    synchronized(this) { cache[id] = p }
  }

  /** Analyses the clip; returns the path id. `progress` 0..1. Throws on unreadable video. */
  fun analyze(ctx: Context, src: Uri, progress: (Float) -> Unit, cancelled: () -> Boolean): String {
    val r = MediaMetadataRetriever().apply { if (src.scheme == "file") setDataSource(src.path) else setDataSource(ctx, src) }
    val rotation = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION)?.toIntOrNull() ?: 0
    val durMs = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toFloatOrNull() ?: 1f
    r.release()
    val ex = MediaExtractor()
    if (src.scheme == "file") ex.setDataSource(src.path!!) else ex.setDataSource(ctx, src, null)
    val track = (0 until ex.trackCount).first { ex.getTrackFormat(it).getString(MediaFormat.KEY_MIME)?.startsWith("video/") == true }
    ex.selectTrack(track)
    val fmt = ex.getTrackFormat(track)
    fmt.setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatYUV420Flexible)
    val codec = MediaCodec.createDecoderByType(fmt.getString(MediaFormat.KEY_MIME)!!)
    val times = ArrayList<Float>(); val mx = ArrayList<Float>(); val my = ArrayList<Float>(); val ma = ArrayList<Float>()
    val sw = 256
    var prev: List<Motion.Frame>? = null; var sh = 0
    try {
      codec.configure(fmt, null, null, 0); codec.start()
      val bi = MediaCodec.BufferInfo(); var inDone = false; var outDone = false
      while (!outDone) {
        if (cancelled()) error("Cancelled.")
        if (!inDone) {
          val ii = codec.dequeueInputBuffer(10_000)
          if (ii >= 0) {
            val n = ex.readSampleData(codec.getInputBuffer(ii)!!, 0)
            if (n < 0) { codec.queueInputBuffer(ii, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM); inDone = true }
            else { codec.queueInputBuffer(ii, 0, n, ex.sampleTime, 0); ex.advance() }
          }
        }
        val oi = codec.dequeueOutputBuffer(bi, 10_000)
        if (oi < 0) continue
        if (bi.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) outDone = true
        val img = runCatching { codec.getOutputImage(oi) }.getOrNull()
        if (img != null && bi.size > 0) {
          val p = img.planes[0]; val buf = p.buffer
          sh = max(8, sw * img.height / max(1, img.width))
          val g = FloatArray(sw * sh)
          // 2×2 samples per output pixel (less aliasing than one sample)
          val fx = img.width.toFloat() / sw; val fy = img.height.toFloat() / sh
          for (y in 0 until sh) for (x in 0 until sw) {
            var acc = 0
            for (k in 0 until 4) {
              val sx = ((x + 0.25f + 0.5f * (k and 1)) * fx).toInt().coerceIn(0, img.width - 1)
              val sy = ((y + 0.25f + 0.5f * (k shr 1)) * fy).toInt().coerceIn(0, img.height - 1)
              acc += buf.get(sy * p.rowStride + sx * p.pixelStride).toInt() and 0xff
            }
            g[y * sw + x] = acc / 4f
          }
          img.close()
          val pyr = Motion.pyramid(Motion.Frame(sw, sh, g))
          val pv = prev
          // this frame's motion since the previous one (fractions of the coded frame)
          var cx = 0f; var cy = 0f; var ca = 0f
          if (pv != null) { val m = Motion.estimate(pv, pyr); cx = m[0] / sw; cy = m[1] / sh; ca = m[2] }
          prev = pyr
          // coded → displayed orientation
          val (dxv, dyv) = when ((rotation % 360 + 360) % 360) { 90 -> -cy to cx; 180 -> -cx to -cy; 270 -> cy to -cx; else -> cx to cy }
          times.add(bi.presentationTimeUs / 1000f); mx.add(dxv); my.add(dyv); ma.add(ca)
          if (times.size % 15 == 0) progress((bi.presentationTimeUs / 1000f / durMs).coerceIn(0f, 0.99f))
        } else img?.close()
        codec.releaseOutputBuffer(oi, false)
      }
    } finally { runCatching { codec.stop() }; codec.release(); ex.release() }
    if (times.size < 3) error("This clip is too short to stabilise.")
    // decoders output frames in presentation order, so each motion pairs with its neighbour
    val path = Path(times.toFloatArray(), mx.toFloatArray(), my.toFloatArray(), ma.toFloatArray())
    val id = "s" + System.currentTimeMillis().toString(36)
    save(id, path); progress(1f)
    return id
  }
}
