package com.cinecraftpro

import android.graphics.Bitmap
import org.json.JSONObject
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * Crop, straighten, perspective (keystone) and anamorphic desqueeze as one projective map from output position to
 * source position (both 0..1, y down). Straightening and perspective zoom in automatically so no empty corners show.
 *
 * JSON: {crop:{x,y,w,h} (fractions of the corrected picture), angle (degrees), persH, persV (−1..1), desqueeze (≥1),
 *        flipH, flipV}
 */
class Geometry private constructor(
  val cx: Float, val cy: Float, val cw: Float, val ch: Float,
  val angle: Float, val persH: Float, val persV: Float, val desq: Float, val flipH: Boolean, val flipV: Boolean,
) {
  val active get() = cw < 0.999f || ch < 0.999f || cx > 0.001f || cy > 0.001f || angle != 0f || persH != 0f || persV != 0f || desq != 1f || flipH || flipV

  /** Width / height of the result for a source of aspect [srcAspect]. */
  fun outAspect(srcAspect: Float) = srcAspect * desq * cw / ch

  /** Row-major 3×3 matrix: (sx, sy, w) = H · (u, v, 1) for a source of aspect [srcAspect]. */
  fun matrix(srcAspect: Float): FloatArray {
    val a = srcAspect * desq
    fun build(s: Float): FloatArray {
      // out uv → corrected-picture fractions (crop, flips)
      var m = floatArrayOf(cw, 0f, cx, 0f, ch, cy, 0f, 0f, 1f)
      if (flipH) m = mul(floatArrayOf(-1f, 0f, 1f, 0f, 1f, 0f, 0f, 0f, 1f), m)
      if (flipV) m = mul(floatArrayOf(1f, 0f, 0f, 0f, -1f, 1f, 0f, 0f, 1f), m)
      // → physical units (picture height = 1, centred)
      m = mul(floatArrayOf(a, 0f, -0.5f * a, 0f, 1f, -0.5f, 0f, 0f, 1f), m)
      // → undo straighten (rotate by −angle) with zoom s
      val t = angle * PI.toFloat() / 180f; val c = cos(t) / s; val sn = sin(t) / s
      m = mul(floatArrayOf(c, -sn, 0f, sn, c, 0f, 0f, 0f, 1f), m)
      // → keystone: a projective tilt horizontally / vertically
      m = mul(floatArrayOf(1f, 0f, 0f, 0f, 1f, 0f, persH * 0.5f / max(a, 1f), persV * 0.5f, 1f), m)
      // → source fractions (squeezed width)
      m = mul(floatArrayOf(1f / a, 0f, 0.5f, 0f, 1f, 0.5f, 0f, 0f, 1f), m)
      return m
    }
    // smallest zoom that keeps all four output corners inside the source
    var lo = 1f; var hi = 4f
    if (!fits(build(1f))) { repeat(24) { val mid = (lo + hi) / 2; if (fits(build(mid))) hi = mid else lo = mid }; return build(hi) }
    return build(1f)
  }

  private fun fits(m: FloatArray): Boolean {
    for (u in floatArrayOf(0f, 1f)) for (v in floatArrayOf(0f, 1f)) {
      val p = apply(m, u, v)
      if (p[0] < -0.001f || p[0] > 1.001f || p[1] < -0.001f || p[1] > 1.001f) return false
    }
    return true
  }

  /** Corrected photo: renders the source through the map at full resolution (longest side ≤ [maxSide]). */
  fun applyBitmap(src: Bitmap, maxSide: Int = 12000): Bitmap {
    if (!active) return src
    val sa = src.width.toFloat() / src.height
    val oa = outAspect(sa)
    // keep about the same pixel density as the crop of the source
    var oh = (src.height * ch).roundToInt().coerceAtLeast(16); var ow = (oh * oa).roundToInt().coerceAtLeast(16)
    if (max(ow, oh) > maxSide) { val k = maxSide.toFloat() / max(ow, oh); ow = (ow * k).roundToInt(); oh = (oh * k).roundToInt() }
    val m = matrix(sa)
    // map output corners → source corners, then let Canvas do a filtered projective warp
    val dst = floatArrayOf(0f, 0f, ow.toFloat(), 0f, ow.toFloat(), oh.toFloat(), 0f, oh.toFloat())
    val s = FloatArray(8)
    for (i in 0 until 4) { val p = apply(m, dst[i * 2] / ow, dst[i * 2 + 1] / oh); s[i * 2] = p[0] * src.width; s[i * 2 + 1] = p[1] * src.height }
    val mat = android.graphics.Matrix(); mat.setPolyToPoly(s, 0, dst, 0, 4)
    val out = Bitmap.createBitmap(ow, oh, src.config ?: Bitmap.Config.ARGB_8888)
    android.graphics.Canvas(out).drawBitmap(src, mat, android.graphics.Paint(android.graphics.Paint.FILTER_BITMAP_FLAG or android.graphics.Paint.ANTI_ALIAS_FLAG))
    return out
  }

  companion object {
    fun from(j: JSONObject?): Geometry? {
      j ?: return null
      val c = j.optJSONObject("crop")
      val g = Geometry(
        (c?.optDouble("x", 0.0) ?: 0.0).toFloat().coerceIn(0f, 0.95f), (c?.optDouble("y", 0.0) ?: 0.0).toFloat().coerceIn(0f, 0.95f),
        (c?.optDouble("w", 1.0) ?: 1.0).toFloat().coerceIn(0.05f, 1f), (c?.optDouble("h", 1.0) ?: 1.0).toFloat().coerceIn(0.05f, 1f),
        j.optDouble("angle", 0.0).toFloat().coerceIn(-45f, 45f),
        j.optDouble("persH", 0.0).toFloat().coerceIn(-1f, 1f), j.optDouble("persV", 0.0).toFloat().coerceIn(-1f, 1f),
        j.optDouble("desqueeze", 1.0).toFloat().coerceIn(1f, 2.5f), j.optBoolean("flipH", false), j.optBoolean("flipV", false),
      )
      return g.takeIf { it.active }
    }

    fun mul(a: FloatArray, b: FloatArray) = FloatArray(9) { i -> val r = i / 3; val c = i % 3; a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c] }
    fun apply(m: FloatArray, u: Float, v: Float): FloatArray {
      val w = m[6] * u + m[7] * v + m[8]
      return floatArrayOf((m[0] * u + m[1] * v + m[2]) / w, (m[3] * u + m[4] * v + m[5]) / w)
    }

    /**
     * Auto upright: finds the tilt (−15..15°) that makes the strongest edges line up with horizontal / vertical.
     * Edge orientations are collected (weighted by strength) and the best small rotation is the histogram peak.
     */
    /**
     * Roll angle that levels the picture, from its straight lines (building edges, horizons, door frames).
     * Uses the local structure tensor so only coherent, line-like edges vote (foliage and texture are ignored);
     * near-vertical lines count more than horizontal ones, which tilt with perspective.
     * Returns NaN when there is no clear evidence (then nothing should change).
     */
    fun autoAngle(bmp: Bitmap): Float {
      val k = 512f / max(bmp.width, bmp.height)
      val sm = if (k < 1f) Bitmap.createScaledBitmap(bmp, max(8, (bmp.width * k).toInt()), max(8, (bmp.height * k).toInt()), true) else bmp
      val w = sm.width; val h = sm.height
      val px = IntArray(w * h); sm.getPixels(px, 0, w, 0, 0, w, h)
      if (sm !== bmp) sm.recycle()
      val l = FloatArray(w * h) { val p = px[it]; (((p shr 16) and 0xff) * 54 + ((p shr 8) and 0xff) * 183 + (p and 0xff) * 19) / 65280f }
      val xx = FloatArray(w * h); val yy = FloatArray(w * h); val xy = FloatArray(w * h)
      for (y in 1 until h - 1) for (x in 1 until w - 1) {
        val i = y * w + x
        val gx = (l[i + 1 - w] + 2 * l[i + 1] + l[i + 1 + w]) - (l[i - 1 - w] + 2 * l[i - 1] + l[i - 1 + w])
        val gy = (l[i - 1 + w] + 2 * l[i + w] + l[i + 1 + w]) - (l[i - 1 - w] + 2 * l[i - w] + l[i + 1 - w])
        xx[i] = gx * gx; yy[i] = gy * gy; xy[i] = gx * gy
      }
      val jxx = box(xx, w, h, 3); val jyy = box(yy, w, h, 3); val jxy = box(xy, w, h, 3)
      val bins = FloatArray(301) // −15..15° in 0.1° steps
      var total = 0f
      for (i in 0 until w * h) {
        val tr = jxx[i] + jyy[i]
        if (tr <= 0.0225f) continue
        val coh = sqrt((jxx[i] - jyy[i]).let { it * it } + 4 * jxy[i] * jxy[i]) / tr
        if (coh < 0.6f) continue
        val th = 0.5f * atan2(2 * jxy[i], jxx[i] - jyy[i]) * 180f / PI.toFloat() // gradient direction
        var d = th + 90f
        d = ((d % 90f) + 90f) % 90f; if (d > 45f) d -= 90f
        if (abs(d) > 15f) continue
        val vertical = abs(((th + 90f) % 180f + 180f) % 180f - 90f) < 45f
        val c2 = coh * coh
        val wt = c2 * c2 * sqrt(tr) * (if (vertical) 1f else 0.6f)
        bins[((d + 15f) * 10f).roundToInt().coerceIn(0, 300)] += wt
        total += wt
      }
      if (total <= 0f) return Float.NaN
      var best = 150; var bestV = 0f
      for (i in 0..300) { var s = 0f; for (j in max(0, i - 5)..kotlin.math.min(300, i + 5)) s += bins[j]; if (s > bestV) { bestV = s; best = i } }
      if (bestV / total < 0.1f) return Float.NaN
      return (best / 10f) - 15f
    }

    /** Box filter (radius r) using an integral image. */
    private fun box(a: FloatArray, w: Int, h: Int, r: Int): FloatArray {
      val ii = DoubleArray((w + 1) * (h + 1))
      for (y in 0 until h) { var row = 0.0; for (x in 0 until w) { row += a[y * w + x]; ii[(y + 1) * (w + 1) + x + 1] = ii[y * (w + 1) + x + 1] + row } }
      val out = FloatArray(w * h)
      for (y in 0 until h) for (x in 0 until w) {
        val x0 = max(0, x - r); val y0 = max(0, y - r); val x1 = kotlin.math.min(w, x + r + 1); val y1 = kotlin.math.min(h, y + r + 1)
        val s = ii[y1 * (w + 1) + x1] - ii[y0 * (w + 1) + x1] - ii[y1 * (w + 1) + x0] + ii[y0 * (w + 1) + x0]
        out[y * w + x] = (s / ((x1 - x0) * (y1 - y0))).toFloat()
      }
      return out
    }
  }
}
