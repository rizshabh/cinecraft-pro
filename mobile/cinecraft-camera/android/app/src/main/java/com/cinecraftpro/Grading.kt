package com.cinecraftpro

import android.graphics.Bitmap
import com.facebook.react.bridge.ReadableMap

/**
 * Post-capture grading: compiles one of the app's looks (or a LOG → Rec.709 conversion) into a 3D LUT,
 * so the exact same colour maths used live can be applied to saved photos and videos afterwards.
 * Everything runs on the phone; nothing leaves the device.
 */
object Grading {
  const val LUT_SIZE = 33

  /** Vendor log transfer functions (linear scene value → 0..1 signal). Shared with the live camera. */
  fun logEncode(profileType: String, x: Double): Double {
    val log10 = { v: Double -> kotlin.math.log10(v) }
    val y = when (profileType.lowercase()) {
      "slog3", "s-log3" ->
        if (x >= 0.01125) (420.0 + log10((x + 0.01) / (0.18 + 0.01)) * 261.5) / 1023.0
        else (x * (171.2102946929 - 95.0) / 0.01125 + 95.0) / 1023.0
      "logc", "arri" ->
        if (x > 0.010591) 0.247190 * log10(5.555556 * x + 0.052272) + 0.385537
        else 5.367655 * x + 0.092809
      "clog", "canon" -> {
        val r = x / 0.9
        if (r >= 0) 0.24136077 * log10(r * 87.09937546 + 1.0) + 0.092864125
        else -0.24136077 * log10(-r * 87.09937546 + 1.0) + 0.092864125
      }
      "dlog", "d-log" ->
        if (x <= 0.0078) 6.025 * x + 0.0929
        else log10(x * 0.9892 + 0.0108) * 0.256663 + 0.584555
      else -> {
        val s = if (x <= 0.0031308) 12.92 * x else 1.055 * Math.pow(x, 1 / 2.4) - 0.055
        0.06 + 0.86 * Math.pow(s, 0.85)
      }
    }
    return y.coerceIn(0.0, 1.0)
  }

  /** Inverse of [logEncode] on 0..1 (the curves are monotonic, so a bisection is exact enough). */
  private fun logDecodeTable(profile: String, n: Int = 1024): FloatArray {
    val t = FloatArray(n)
    for (i in 0 until n) {
      val target = i.toDouble() / (n - 1)
      var lo = 0.0; var hi = 1.0
      if (target <= logEncode(profile, 0.0)) { t[i] = 0f; continue }
      if (target >= logEncode(profile, 1.0)) { t[i] = 1f; continue }
      repeat(40) { val mid = (lo + hi) / 2; if (logEncode(profile, mid) < target) lo = mid else hi = mid }
      t[i] = ((lo + hi) / 2).toFloat()
    }
    return t
  }

  private fun decode(v: Float) = if (v <= 0.04045f) v / 12.92f else Math.pow(((v + 0.055f) / 1.055f).toDouble(), 2.4).toFloat()
  private fun encode(l: Float): Float {
    val x = l.coerceIn(0f, 1f)
    return if (x <= 0.0031308f) 12.92f * x else (1.055 * Math.pow(x.toDouble(), 1 / 2.4) - 0.055).toFloat()
  }

  private fun curve(m: ReadableMap?, key: String): FloatArray? {
    val a = m?.getArray(key) ?: return null
    if (a.size() < 4) return null
    return FloatArray(a.size()) { a.getDouble(it).toFloat() }
  }

  private fun interp(c: FloatArray, x: Float): Float {
    val cnt = c.size / 2
    if (x <= c[0]) return c[1]
    var lo = 0; var hi = cnt - 1
    if (x >= c[hi * 2]) return c[hi * 2 + 1]
    while (hi - lo > 1) { val mid = (lo + hi) / 2; if (c[mid * 2] <= x) lo = mid else hi = mid }
    val x0 = c[lo * 2]; val y0 = c[lo * 2 + 1]; val x1 = c[hi * 2]; val y1 = c[hi * 2 + 1]
    return if (x1 > x0) y0 + (y1 - y0) * (x - x0) / (x1 - x0) else y1
  }

  /**
   * payload = {look:{r,g,b}?, neutral:{r,g,b}, effect:'none'|'mono'|'sepia', inputLog:'slog3'|…|null}
   * Returns an N³ table of ARGB ints indexed [r][g][b] (b fastest), matching Media3's SingleColorLut.
   *
   * Normal footage: out = v + look(lin) − neutral(lin)  (the look's change relative to the stock camera,
   *   the same maths as the live look thumbnails, so "Original" is an exact identity).
   * LOG footage: lin = logDecode(v), out = look(lin)  (full render, i.e. LOG → Rec.709 [+ look]).
   */
  fun buildLut(payload: ReadableMap, n: Int = LUT_SIZE): IntArray {
    val look = if (payload.hasKey("look")) payload.getMap("look") else null
    val neutral = payload.getMap("neutral") ?: throw IllegalArgumentException("neutral curves missing")
    val lc = arrayOf(curve(look, "r"), curve(look, "g"), curve(look, "b"))
    val nc = arrayOf(curve(neutral, "r"), curve(neutral, "g"), curve(neutral, "b"))
    if (nc.any { it == null }) throw IllegalArgumentException("neutral curves missing")
    val effect = if (payload.hasKey("effect")) payload.getString("effect") else null
    val inputLog = if (payload.hasKey("inputLog")) payload.getString("inputLog") else null
    val logTable = inputLog?.takeIf { it.isNotEmpty() }?.let { logDecodeTable(it) }
    val tint = when (effect) { "sepia" -> floatArrayOf(1.12f, 0.98f, 0.78f); "mono" -> floatArrayOf(1f, 1f, 1f); else -> null }

    val out = IntArray(n * n * n)
    val lin = FloatArray(3); val enc = FloatArray(3); val res = FloatArray(3)
    for (r in 0 until n) for (g in 0 until n) for (b in 0 until n) {
      enc[0] = r / (n - 1f); enc[1] = g / (n - 1f); enc[2] = b / (n - 1f)
      for (c in 0 until 3) {
        lin[c] = if (logTable != null) {
          val p = enc[c] * (logTable.size - 1); val i = p.toInt().coerceIn(0, logTable.size - 2); val f = p - i
          logTable[i] * (1 - f) + logTable[i + 1] * f
        } else decode(enc[c])
      }
      if (tint != null) {
        val y = 0.2126f * lin[0] + 0.7152f * lin[1] + 0.0722f * lin[2]
        for (c in 0 until 3) { lin[c] = (y * tint[c]).coerceIn(0f, 1f); if (logTable == null) enc[c] = encode(lin[c]) }
      }
      for (c in 0 until 3) {
        val lk = lc[c] ?: nc[c]!!
        res[c] = if (logTable != null) interp(lk, lin[c]) else enc[c] + interp(lk, lin[c]) - interp(nc[c]!!, lin[c])
      }
      val ri = (res[0].coerceIn(0f, 1f) * 255f + 0.5f).toInt()
      val gi = (res[1].coerceIn(0f, 1f) * 255f + 0.5f).toInt()
      val bi = (res[2].coerceIn(0f, 1f) * 255f + 0.5f).toInt()
      out[b + n * (g + n * r)] = (0xff shl 24) or (ri shl 16) or (gi shl 8) or bi
    }
    return out
  }

  fun toCube(lut: IntArray, n: Int = LUT_SIZE): Array<Array<IntArray>> =
    Array(n) { r -> Array(n) { g -> IntArray(n) { b -> lut[b + n * (g + n * r)] } } }

  /** Applies the LUT to a bitmap in place (trilinear), row by row. */
  /**
   * Like [applyToBitmap] but with the float LUT (index 3·(r + n·(g + n·b))): no 8-bit rounding inside the table,
   * and a triangular dither when writing 8-bit pixels so smooth gradients do not band.
   */
  fun applyFloatToBitmap(bmp: Bitmap, rgb: FloatArray, n: Int = LUT_SIZE, onProgress: ((Float) -> Unit)? = null) {
    val w = bmp.width; val h = bmp.height
    val row = IntArray(w)
    val scale = (n - 1) / 255f
    var seed = 0x9E3779B9.toInt()
    fun rnd(): Float { seed = seed xor (seed shl 13); seed = seed xor (seed ushr 17); seed = seed xor (seed shl 5); return (seed ushr 8) / 16777216f }
    val nn = n * n
    for (y in 0 until h) {
      bmp.getPixels(row, 0, w, 0, y, w, 1)
      for (x in 0 until w) {
        val p = row[x]
        val fr = ((p shr 16) and 0xff) * scale; val fg = ((p shr 8) and 0xff) * scale; val fb = (p and 0xff) * scale
        val r0 = fr.toInt().coerceAtMost(n - 2); val g0 = fg.toInt().coerceAtMost(n - 2); val b0 = fb.toInt().coerceAtMost(n - 2)
        val dr = fr - r0; val dg = fg - g0; val db = fb - b0
        var sr = 0f; var sg = 0f; var sb = 0f
        for (i in 0..1) for (j in 0..1) for (k in 0..1) {
          val wgt = (if (i == 0) 1 - dr else dr) * (if (j == 0) 1 - dg else dg) * (if (k == 0) 1 - db else db)
          if (wgt == 0f) continue
          val o = 3 * ((r0 + i) + n * (g0 + j) + nn * (b0 + k))
          sr += rgb[o] * wgt; sg += rgb[o + 1] * wgt; sb += rgb[o + 2] * wgt
        }
        val d = rnd() + rnd() - 1f
        row[x] = (0xff shl 24) or ((sr * 255f + 0.5f + d).toInt().coerceIn(0, 255) shl 16) or
          ((sg * 255f + 0.5f + d).toInt().coerceIn(0, 255) shl 8) or (sb * 255f + 0.5f + d).toInt().coerceIn(0, 255)
      }
      bmp.setPixels(row, 0, w, 0, y, w, 1)
      if (onProgress != null && y % 64 == 0) onProgress(y / h.toFloat())
    }
  }

  fun applyToBitmap(bmp: Bitmap, lut: IntArray, n: Int = LUT_SIZE, onProgress: ((Float) -> Unit)? = null) {
    val w = bmp.width; val h = bmp.height
    val row = IntArray(w)
    val scale = (n - 1) / 255f
    fun ch(c: Int, shift: Int) = (c shr shift) and 0xff
    for (y in 0 until h) {
      bmp.getPixels(row, 0, w, 0, y, w, 1)
      for (x in 0 until w) {
        val p = row[x]
        val fr = ch(p, 16) * scale; val fg = ch(p, 8) * scale; val fb = ch(p, 0) * scale
        val r0 = fr.toInt().coerceAtMost(n - 2); val g0 = fg.toInt().coerceAtMost(n - 2); val b0 = fb.toInt().coerceAtMost(n - 2)
        val dr = fr - r0; val dg = fg - g0; val db = fb - b0
        var sr = 0f; var sg = 0f; var sb = 0f
        for (i in 0..1) for (j in 0..1) for (k in 0..1) {
          val wgt = (if (i == 0) 1 - dr else dr) * (if (j == 0) 1 - dg else dg) * (if (k == 0) 1 - db else db)
          if (wgt == 0f) continue
          val c = lut[(b0 + k) + n * ((g0 + j) + n * (r0 + i))]
          sr += ch(c, 16) * wgt; sg += ch(c, 8) * wgt; sb += ch(c, 0) * wgt
        }
        row[x] = (0xff shl 24) or ((sr + 0.5f).toInt().coerceIn(0, 255) shl 16) or
          ((sg + 0.5f).toInt().coerceIn(0, 255) shl 8) or (sb + 0.5f).toInt().coerceIn(0, 255)
      }
      bmp.setPixels(row, 0, w, 0, y, w, 1)
      if (onProgress != null && y % 64 == 0) onProgress(y / h.toFloat())
    }
  }
}
