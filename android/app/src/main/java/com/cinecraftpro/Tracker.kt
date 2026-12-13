package com.cinecraftpro

import android.content.Context
import android.graphics.Bitmap
import android.media.MediaMetadataRetriever
import android.net.Uri
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

/**
 * Motion tracking (beta) for masks: follows the area under a mask through the clip by template matching on small grey
 * frames, forwards and backwards from the frame where the mask was drawn. Returns [ms, dx, dy] keyframes (picture
 * fractions, y down) that the renderer uses to move the mask with the subject.
 */
object Tracker {
  fun track(ctx: Context, src: Uri, x: Float, y: Float, rx: Float, ry: Float, startMs: Long,
            progress: (Float) -> Unit, cancelled: () -> Boolean): FloatArray {
    val r = MediaMetadataRetriever()
    if (src.scheme == "file") r.setDataSource(src.path) else r.setDataSource(ctx, src)
    try {
      val dur = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: error("Not a video.")
      val step = if (dur > 30_000) 200L else 100L
      val sw = 256
      fun grey(ms: Long): Triple<FloatArray, Int, Int>? {
        val f = (if (android.os.Build.VERSION.SDK_INT >= 27) r.getScaledFrameAtTime(ms * 1000, MediaMetadataRetriever.OPTION_CLOSEST, sw, sw)
          else r.getFrameAtTime(ms * 1000, MediaMetadataRetriever.OPTION_CLOSEST)) ?: return null
        val b = if (f.width != sw && f.width >= f.height) Bitmap.createScaledBitmap(f, sw, max(8, sw * f.height / f.width), true)
          else if (f.height > sw) Bitmap.createScaledBitmap(f, max(8, sw * f.width / f.height), sw, true) else f
        val w = b.width; val h = b.height
        val px = IntArray(w * h); b.getPixels(px, 0, w, 0, 0, w, h)
        if (b !== f) b.recycle(); f.recycle()
        return Triple(FloatArray(w * h) { val p = px[it]; (((p shr 16) and 0xff) * 54 + ((p shr 8) and 0xff) * 183 + (p and 0xff) * 19) / 256f }, w, h)
      }
      val first = grey(startMs) ?: error("Could not read the video.")
      val w = first.second; val h = first.third
      // template: the middle of the masked area (at most 48 px), clamped inside the frame
      val tw = (rx * w * 1.2f).toInt().coerceIn(12, 48); val th = (ry * h * 1.2f).toInt().coerceIn(12, 48)
      fun cut(g: FloatArray, cx: Float, cy: Float): FloatArray {
        val x0 = (cx * w - tw / 2).toInt().coerceIn(0, w - tw); val y0 = (cy * h - th / 2).toInt().coerceIn(0, h - th)
        return FloatArray(tw * th) { g[(y0 + it / tw) * w + x0 + it % tw] }
      }
      val keys = ArrayList<FloatArray>()
      keys.add(floatArrayOf(startMs.toFloat(), 0f, 0f))
      val total = (dur / step).toFloat().coerceAtLeast(1f)
      var done = 0
      for (dir in intArrayOf(1, -1)) {
        var tpl = cut(first.first, x, y); var cx = x; var cy = y
        var t = startMs + dir * step
        while (t in 0..dur) {
          if (cancelled()) error("Cancelled.")
          val g = grey(t)?.first ?: break
          val rng = 14
          val bx0 = (cx * w - tw / 2).toInt(); val by0 = (cy * h - th / 2).toInt()
          var best = Float.MAX_VALUE; var bdx = 0; var bdy = 0
          for (dy in -rng..rng) for (dx in -rng..rng) {
            val x0 = bx0 + dx; val y0 = by0 + dy
            if (x0 < 0 || y0 < 0 || x0 + tw > w || y0 + th > h) continue
            var s = 0f
            var k = 0
            while (k < tw * th) { s += abs(tpl[k] - g[(y0 + k / tw) * w + x0 + k % tw]); k += 2 }
            if (s < best) { best = s; bdx = dx; bdy = dy }
          }
          cx = ((bx0 + bdx + tw / 2f) / w).coerceIn(0f, 1f); cy = ((by0 + bdy + th / 2f) / h).coerceIn(0f, 1f)
          // let the template adapt slowly (turning heads, light changes) without drifting off the subject
          val cur = cut(g, cx, cy)
          for (k in tpl.indices) tpl[k] = tpl[k] * 0.85f + cur[k] * 0.15f
          keys.add(floatArrayOf(t.toFloat(), cx - x, cy - y))
          done++; if (done % 5 == 0) progress(min(0.99f, done / total))
          t += dir * step
        }
      }
      keys.sortBy { it[0] }
      progress(1f)
      return FloatArray(keys.size * 3) { keys[it / 3][it % 3] }
    } finally { r.release() }
  }
}
