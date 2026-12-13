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
  /** Per frame: time (ms), shake to remove dx, dy (fractions of the picture, y down) and roll (radians). */
  class Path(val t: FloatArray, val dx: FloatArray, val dy: FloatArray, val da: FloatArray) {
    private val maxShift = run { var m = 0f; for (i in t.indices) m = max(m, max(abs(dx[i]), abs(dy[i]))); m }
    private val maxRoll = da.maxOfOrNull { abs(it) } ?: 0f
    fun zoom(strength: Float) = 1f + min(0.25f, (maxShift * 2f + maxRoll * 0.6f) * strength)
    fun correctionAt(ms: Float, strength: Float): FloatArray {
      if (t.isEmpty()) return FloatArray(3)
      var i = t.binarySearch(ms); if (i < 0) i = (-i - 1).coerceIn(0, t.size - 1)
      return floatArrayOf(dx[i] * strength, dy[i] * strength, da[i] * strength)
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
    val n = bb.int
    val t = FloatArray(n); val dx = FloatArray(n); val dy = FloatArray(n); val da = FloatArray(n)
    for (i in 0 until n) { t[i] = bb.float; dx[i] = bb.float; dy[i] = bb.float; da[i] = bb.float }
    return Path(t, dx, dy, da).also { cache[id] = it }
  }

  private fun save(id: String, p: Path) {
    val n = p.t.size
    val bb = ByteBuffer.allocate(4 + n * 16).order(ByteOrder.LITTLE_ENDIAN)
    bb.putInt(n); for (i in 0 until n) { bb.putFloat(p.t[i]); bb.putFloat(p.dx[i]); bb.putFloat(p.dy[i]); bb.putFloat(p.da[i]) }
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
    val sw = 192
    var prev: FloatArray? = null; var sh = 0
    try {
      codec.configure(fmt, null, null, 0); codec.start()
      val bi = MediaCodec.BufferInfo(); var inDone = false; var outDone = false
      var cx = 0f; var cy = 0f; var ca = 0f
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
          for (y in 0 until sh) for (x in 0 until sw) {
            val sx = x * img.width / sw; val sy = y * img.height / sh
            g[y * sw + x] = (buf.get(sy * p.rowStride + sx * p.pixelStride).toInt() and 0xff).toFloat()
          }
          img.close()
          val pv = prev
          if (pv != null) {
            val m = motion(pv, g, sw, sh)
            cx += m[0] / sw; cy += m[1] / sh; ca += m[2]
          }
          prev = g
          // coded → displayed orientation
          val (dxv, dyv) = when ((rotation % 360 + 360) % 360) { 90 -> -cy to cx; 180 -> -cx to -cy; 270 -> cy to -cx; else -> cx to cy }
          times.add(bi.presentationTimeUs / 1000f); mx.add(dxv); my.add(dyv); ma.add(ca)
          if (times.size % 15 == 0) progress((bi.presentationTimeUs / 1000f / durMs).coerceIn(0f, 0.99f))
        } else img?.close()
        codec.releaseOutputBuffer(oi, false)
      }
    } finally { runCatching { codec.stop() }; codec.release(); ex.release() }
    if (times.size < 3) error("This clip is too short to stabilise.")
    // order by time (decoders can output B-frames slightly out of order), then smooth the path
    val idx = times.indices.sortedBy { times[it] }
    val t = FloatArray(idx.size) { times[idx[it]] }
    val px = FloatArray(idx.size) { mx[idx[it]] }; val py = FloatArray(idx.size) { my[idx[it]] }; val pa = FloatArray(idx.size) { ma[idx[it]] }
    val rad = 18
    fun smoothArr(a: FloatArray) = FloatArray(a.size) { i -> var s = 0f; var n = 0; for (k in max(0, i - rad)..min(a.size - 1, i + rad)) { s += a[k]; n++ }; s / n }
    val sx = smoothArr(px); val sy = smoothArr(py); val sa = smoothArr(pa)
    // correction = where the picture should be − where it is; sample shifts by +d, so d = shaky − smooth
    val path = Path(t, FloatArray(t.size) { px[it] - sx[it] }, FloatArray(t.size) { py[it] - sy[it] }, FloatArray(t.size) { pa[it] - sa[it] })
    val id = "s" + System.currentTimeMillis().toString(36)
    save(id, path); progress(1f)
    return id
  }

  /** Frame-to-frame motion (pixels dx, dy and roll radians) by block matching a 4×3 grid of 16 px blocks. */
  private fun motion(a: FloatArray, b: FloatArray, w: Int, h: Int): FloatArray {
    val bs = 16; val rng = 8
    val res = ArrayList<FloatArray>()
    for (gy in 0 until 3) for (gx in 0 until 4) {
      val x0 = (w * (gx + 1) / 5) - bs / 2; val y0 = (h * (gy + 1) / 4) - bs / 2
      if (x0 - rng < 0 || y0 - rng < 0 || x0 + bs + rng >= w || y0 + bs + rng >= h) continue
      var best = Float.MAX_VALUE; var bx = 0; var by = 0
      var mean = 0f; for (y in 0 until bs) for (x in 0 until bs) mean += a[(y0 + y) * w + x0 + x]
      mean /= bs * bs
      var tex = 0f; for (y in 0 until bs) for (x in 0 until bs) tex += abs(a[(y0 + y) * w + x0 + x] - mean)
      if (tex < bs * bs * 3f) continue  // flat block (sky, wall): no reliable motion
      for (dy in -rng..rng) for (dx in -rng..rng) {
        var s = 0f
        for (y in 0 until bs step 2) for (x in 0 until bs step 2) s += abs(a[(y0 + y) * w + x0 + x] - b[(y0 + y + dy) * w + x0 + x + dx])
        if (s < best) { best = s; bx = dx; by = dy }
      }
      res.add(floatArrayOf((x0 + bs / 2).toFloat(), (y0 + bs / 2).toFloat(), bx.toFloat(), by.toFloat()))
    }
    if (res.isEmpty()) return FloatArray(3)
    val mdx = res.map { it[2] }.sorted()[res.size / 2]; val mdy = res.map { it[3] }.sorted()[res.size / 2]
    // roll: blocks right of centre moving down while blocks left move up (and vice versa)
    val cxm = w / 2f; val cym = h / 2f
    var num = 0f; var den = 0f
    for (r in res) {
      val rx = r[0] - cxm; val ry = r[1] - cym
      val ex = r[2] - mdx; val ey = r[3] - mdy
      num += rx * ey - ry * ex; den += rx * rx + ry * ry
    }
    val roll = if (den > 0f) atan2(num, den) else 0f
    return floatArrayOf(mdx, mdy, roll.coerceIn(-0.05f, 0.05f))
  }
}
