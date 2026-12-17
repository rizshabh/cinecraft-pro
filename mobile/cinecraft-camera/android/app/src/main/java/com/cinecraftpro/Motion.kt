package com.cinecraftpro

import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

/**
 * Global frame-to-frame motion for stabilisation (pure Kotlin, no Android calls, so it can be tested on a PC).
 *
 * Frames are grey float arrays (0..255) of the same size. [estimate] finds how the picture moved from frame a to
 * frame b: a[p] ≈ b[R·(p − c) + c + d], returning d (pixels, y down) and the roll angle (radians).
 * Translation is searched coarse-to-fine on an image pyramid, so fast pans of up to about a sixth of the frame per
 * frame are found; roll comes from the residual shifts of a grid of tiles around the centre.
 */
object Motion {
  class Frame(val w: Int, val h: Int, val px: FloatArray) {
    /** Half-size copy (2×2 box). */
    fun half(): Frame {
      val nw = max(1, w / 2); val nh = max(1, h / 2)
      val o = FloatArray(nw * nh)
      for (y in 0 until nh) for (x in 0 until nw) {
        val i = (2 * y) * w + 2 * x
        o[y * nw + x] = (px[i] + px[min(i + 1, px.size - 1)] + px[min(i + w, px.size - 1)] + px[min(i + w + 1, px.size - 1)]) * 0.25f
      }
      return Frame(nw, nh, o)
    }
  }

  /** Pyramid: level 0 is the frame itself, each next level half the size (down to about 24 px wide). */
  fun pyramid(f: Frame): List<Frame> {
    val out = arrayListOf(f)
    while (out.last().w > 96 && out.size < 5) out.add(out.last().half())
    return out
  }

  /** Mean absolute difference of a vs b shifted by (dx, dy), over the region inside a margin; sampled every `step` px. */
  private fun sad(a: Frame, b: Frame, dx: Int, dy: Int, x0: Int, y0: Int, x1: Int, y1: Int, step: Int): Float {
    var s = 0f; var n = 0
    var y = y0
    while (y < y1) {
      val by = y + dy
      if (by in 0 until b.h) {
        var x = x0
        while (x < x1) {
          val bx = x + dx
          if (bx in 0 until b.w) { s += abs(a.px[y * a.w + x] - b.px[by * b.w + bx]); n++ }
          x += step
        }
      }
      y += step
    }
    return if (n < 16) Float.MAX_VALUE else s / n
  }

  /**
   * Best integer shift in a window around (cx, cy), plus a sub-pixel refinement from the cost parabola.
   * The compared region is shrunk so that every tested shift stays inside b: all candidates are scored on the same
   * pixels (otherwise big shifts, with little overlap, can look like false good matches).
   */
  private fun search(a: Frame, b: Frame, cx: Int, cy: Int, rx: Int, ry: Int, rx0: Int, ry0: Int, rx1: Int, ry1: Int, step: Int): FloatArray {
    val x0 = max(rx0, rx - cx + 1).coerceAtLeast(1); val x1 = min(rx1, a.w - (cx + rx) - 1)
    val y0 = max(ry0, ry - cy + 1).coerceAtLeast(1); val y1 = min(ry1, a.h - (cy + ry) - 1)
    if (x1 - x0 < 8 || y1 - y0 < 6) return floatArrayOf(cx.toFloat(), cy.toFloat(), Float.MAX_VALUE)
    var best = Float.MAX_VALUE; var bx = cx; var by = cy
    for (dy in cy - ry..cy + ry) for (dx in cx - rx..cx + rx) {
      val s = sad(a, b, dx, dy, x0, y0, x1, y1, step)
      if (s < best) { best = s; bx = dx; by = dy }
    }
    fun sub(m: Float, c: Float, p: Float): Float { val d = m - 2 * c + p; return if (d > 1e-6f) ((m - p) / (2 * d)).coerceIn(-0.5f, 0.5f) else 0f }
    val fx = sub(sad(a, b, bx - 1, by, x0, y0, x1, y1, step), best, sad(a, b, bx + 1, by, x0, y0, x1, y1, step))
    val fy = sub(sad(a, b, bx, by - 1, x0, y0, x1, y1, step), best, sad(a, b, bx, by + 1, x0, y0, x1, y1, step))
    return floatArrayOf(bx + fx, by + fy, best)
  }

  /** Texture (mean absolute deviation) of a region: flat areas give no reliable motion. */
  private fun texture(f: Frame, x0: Int, y0: Int, x1: Int, y1: Int): Float {
    var m = 0f; var n = 0
    for (y in y0 until y1 step 2) for (x in x0 until x1 step 2) { m += f.px[y * f.w + x]; n++ }
    if (n == 0) return 0f
    m /= n
    var d = 0f
    for (y in y0 until y1 step 2) for (x in x0 until x1 step 2) d += abs(f.px[y * f.w + x] - m)
    return d / n
  }

  /** Motion from a to b (pyramids from [pyramid]): [dx, dy, roll]. */
  fun estimate(pa: List<Frame>, pb: List<Frame>): FloatArray {
    // 1. translation, coarse to fine
    var dx = 0f; var dy = 0f
    for (lv in pa.indices.reversed()) {
      val a = pa[lv]; val b = pb[lv]
      val m = max(2, a.w / 10)
      val coarsest = lv == pa.size - 1
      val rx = if (coarsest) max(3, a.w / 7) else 2; val ry = if (coarsest) max(3, a.h / 7) else 2
      val step = if (a.w > 120) 2 else 1
      val res = search(a, b, Math.round(dx), Math.round(dy), rx, ry, m, m, a.w - m, a.h - m, step)
      if (res[2] != Float.MAX_VALUE) { dx = res[0]; dy = res[1] }
      if (lv > 0) { dx *= 2f; dy *= 2f }
    }
    // 2. roll from a 4×3 grid of tiles at full size, each searched near the global shift
    val a = pa[0]; val b = pb[0]
    val tw = a.w / 6; val th = a.h / 5
    val cxm = a.w / 2f; val cym = a.h / 2f
    var num = 0f; var den = 0f
    val ex = ArrayList<FloatArray>()
    for (gy in 0 until 3) for (gx in 0 until 4) {
      val x0 = (a.w * (gx + 1) / 5) - tw / 2; val y0 = (a.h * (gy + 1) / 4) - th / 2
      if (x0 < 0 || y0 < 0 || x0 + tw > a.w || y0 + th > a.h) continue
      if (texture(a, x0, y0, x0 + tw, y0 + th) < 4f) continue
      val res = search(a, b, Math.round(dx), Math.round(dy), 3, 3, x0, y0, x0 + tw, y0 + th, 1)
      if (res[2] == Float.MAX_VALUE) continue
      ex.add(floatArrayOf(x0 + tw / 2f - cxm, y0 + th / 2f - cym, res[0] - dx, res[1] - dy))
    }
    if (ex.size >= 4) {
      // drop the worst tile (moving subject), then least-squares roll: e ≈ θ·(−ry, rx)
      val worst = ex.maxByOrNull { val pred = 0f; abs(it[2] - pred) + abs(it[3] - pred) }
      for (e in ex) {
        if (e === worst && ex.size > 4) continue
        num += e[0] * e[3] - e[1] * e[2]; den += e[0] * e[0] + e[1] * e[1]
      }
    }
    val roll = if (den > 0f) (num / den).coerceIn(-0.03f, 0.03f) else 0f
    return floatArrayOf(dx, dy, roll)
  }

  /** Gaussian smoothing of a path (sigma in frames), mirrored at the ends so the clip edges keep their trend. */
  fun smooth(a: FloatArray, sigma: Float): FloatArray {
    val n = a.size
    val rad = (sigma * 2.5f).toInt().coerceAtLeast(1)
    val k = FloatArray(2 * rad + 1) { val d = (it - rad).toFloat(); kotlin.math.exp(-d * d / (2 * sigma * sigma)) }
    return FloatArray(n) { i ->
      var s = 0f; var ws = 0f
      for (j in -rad..rad) {
        val q = i + j
        val v = when {
          q < 0 -> 2 * a[0] - a[(-q).coerceAtMost(n - 1)]
          q >= n -> 2 * a[n - 1] - a[(2 * (n - 1) - q).coerceAtLeast(0)]
          else -> a[q]
        }
        s += v * k[j + rad]; ws += k[j + rad]
      }
      s / ws
    }
  }

  /**
   * Builds the per-frame correction from frame-to-frame motions (dx, dy as fractions of the frame, roll radians).
   * The camera path is the running sum, split into fast jitter (path − light smoothing) and slow sway (light − heavy
   * smoothing, `sigma` frames). Jitter is always removed; the sway is removed up to the zoom margin with a soft limit
   * (tanh), which keeps the result smooth instead of hitting a hard stop (a hard stop would add shake back).
   * The correction is shaky − smooth, so sampling the source at uv + correction shows the steadied path.
   * Returns [cx, cy, ca] arrays.
   */
  fun corrections(mx: FloatArray, my: FloatArray, ma: FloatArray, sigma: Float = 9f,
                  limXY: Float = Float.MAX_VALUE, limRoll: Float = Float.MAX_VALUE): Array<FloatArray> {
    val n = mx.size
    val px = FloatArray(n); val py = FloatArray(n); val pa = FloatArray(n)
    for (i in 1 until n) { px[i] = px[i - 1] + mx[i]; py[i] = py[i - 1] + my[i]; pa[i] = pa[i - 1] + ma[i] }
    fun corr(p: FloatArray, lim: Float): FloatArray {
      val light = smooth(p, minOf(3f, sigma))
      val heavy = smooth(p, sigma)
      if (lim == Float.MAX_VALUE) return FloatArray(n) { p[it] - heavy[it] }
      // jitter: small, keep up to 60% of the margin for it
      val jl = lim * 0.6f
      val jit = FloatArray(n) { (p[it] - light[it]).coerceIn(-jl, jl) }
      var jmax = 0f; for (v in jit) jmax = maxOf(jmax, kotlin.math.abs(v))
      val budget = maxOf(lim - jmax, lim * 0.2f)
      return FloatArray(n) { val sway = light[it] - heavy[it]; (jit[it] + budget * kotlin.math.tanh(sway / budget)).coerceIn(-lim, lim) }
    }
    return arrayOf(corr(px, limXY), corr(py, limXY), corr(pa, limRoll))
  }

  /** Root-mean-square of a correction array (used to pick the zoom). */
  fun rms(a: FloatArray): Float { var s = 0f; for (v in a) s += v * v; return if (a.isEmpty()) 0f else sqrt(s / a.size) }
}
