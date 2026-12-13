package com.cinecraftpro

import android.graphics.Bitmap
import java.io.ByteArrayOutputStream
import java.nio.ByteBuffer
import kotlin.math.ln
import kotlin.math.min
import kotlin.math.sqrt

/**
 * Video scopes drawn from the graded preview pixels (RGBA, bottom row first, as glReadPixels gives them):
 *  wave   – luma waveform: x = picture column, y = brightness
 *  parade – the same for R, G and B side by side
 *  vector – vectorscope: chroma (Cb, Cr) as angle / distance, with the skin-tone line
 * Returned as a small PNG data URI for the scopes panel.
 */
object Scopes {
  fun render(mode: String, buf: ByteBuffer, w: Int, h: Int): String {
    val bmp = when (mode) {
      "parade" -> parade(buf, w, h)
      "vector" -> vector(buf, w, h)
      else -> wave(buf, w, h)
    }
    val out = ByteArrayOutputStream()
    bmp.compress(Bitmap.CompressFormat.PNG, 100, out); bmp.recycle()
    return "data:image/png;base64," + android.util.Base64.encodeToString(out.toByteArray(), android.util.Base64.NO_WRAP)
  }

  private const val SW = 256
  private const val SH = 128

  private inline fun sample(buf: ByteBuffer, w: Int, h: Int, f: (x: Int, r: Int, g: Int, b: Int) -> Unit) {
    val stepX = maxOf(1, w / 384); val stepY = maxOf(1, h / 216)
    var y = 0
    while (y < h) {
      var x = 0
      while (x < w) {
        val i = (y * w + x) * 4
        f(x, buf.get(i).toInt() and 0xff, buf.get(i + 1).toInt() and 0xff, buf.get(i + 2).toInt() and 0xff)
        x += stepX
      }
      y += stepY
    }
  }

  /** Turns hit counts into a glowing trace (log scale so faint areas still show). */
  private fun paint(acc: Array<IntArray>, colors: IntArray, w: Int, h: Int, guides: Boolean): Bitmap {
    var mx = 1; for (a in acc) for (v in a) if (v > mx) mx = v
    val lm = ln(1f + mx)
    val px = IntArray(w * h)
    for (i in px.indices) {
      var r = 0f; var g = 0f; var b = 0f
      for ((k, a) in acc.withIndex()) {
        if (a[i] == 0) continue
        val t = min(1f, ln(1f + a[i]) / lm * 1.25f)
        val c = colors[k]
        r += ((c shr 16) and 0xff) * t; g += ((c shr 8) and 0xff) * t; b += (c and 0xff) * t
      }
      px[i] = (0xff shl 24) or (min(255f, r + 12).toInt() shl 16) or (min(255f, g + 12).toInt() shl 8) or min(255f, b + 14).toInt()
    }
    if (guides) for (lvl in intArrayOf(0, 25, 50, 75, 100)) {   // 0 / 25 / 50 / 75 / 100 % lines
      val y = ((1f - lvl / 100f) * (h - 1)).toInt()
      for (x in 0 until w step 3) px[y * w + x] = 0xff555555.toInt()
    }
    return Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888).apply { setPixels(px, 0, w, 0, 0, w, h) }
  }

  private fun wave(buf: ByteBuffer, w: Int, h: Int): Bitmap {
    val a = IntArray(SW * SH)
    sample(buf, w, h) { x, r, g, b ->
      val l = (r * 54 + g * 183 + b * 19) shr 8
      val cx = x * SW / w; val cy = (SH - 1) - l * (SH - 1) / 255
      a[cy * SW + cx]++
    }
    return paint(arrayOf(a), intArrayOf(0xffd8f0d8.toInt()), SW, SH, true)
  }

  private fun parade(buf: ByteBuffer, w: Int, h: Int): Bitmap {
    val third = SW / 3
    val ar = IntArray(SW * SH); val ag = IntArray(SW * SH); val ab = IntArray(SW * SH)
    sample(buf, w, h) { x, r, g, b ->
      val cx = x * (third - 2) / w
      ar[((SH - 1) - r * (SH - 1) / 255) * SW + cx]++
      ag[((SH - 1) - g * (SH - 1) / 255) * SW + third + cx]++
      ab[((SH - 1) - b * (SH - 1) / 255) * SW + third * 2 + cx]++
    }
    return paint(arrayOf(ar, ag, ab), intArrayOf(0xffff5040.toInt(), 0xff50ff60.toInt(), 0xff5080ff.toInt()), SW, SH, true)
  }

  private fun vector(buf: ByteBuffer, w: Int, h: Int): Bitmap {
    val s = 160
    val a = IntArray(s * s)
    sample(buf, w, h) { _, r, g, b ->
      // BT.709 chroma, scaled ×1.6 so typical footage fills the circle
      val cb = (-0.1146f * r - 0.3854f * g + 0.5f * b) / 255f
      val cr = (0.5f * r - 0.4542f * g - 0.0458f * b) / 255f
      val x = (s / 2 + cb * s * 1.6f).toInt().coerceIn(0, s - 1)
      val y = (s / 2 - cr * s * 1.6f).toInt().coerceIn(0, s - 1)
      a[y * s + x]++
    }
    val bmp = paint(arrayOf(a), intArrayOf(0xffe8e8e8.toInt()), s, s, false)
    val px = IntArray(s * s); bmp.getPixels(px, 0, s, 0, 0, s, s)
    val c = s / 2f
    // graticule: outer circle, centre cross, and the skin-tone line (about 123° in Cb/Cr space)
    for (i in 0 until 720) {
      val t = i / 720f * 6.2832f
      val x = (c + kotlin.math.cos(t) * (c - 2)).toInt(); val y = (c + kotlin.math.sin(t) * (c - 2)).toInt()
      px[y * s + x] = 0xff606060.toInt()
    }
    for (k in -4..4) { px[(c.toInt()) * s + c.toInt() + k] = 0xff606060.toInt(); px[(c.toInt() + k) * s + c.toInt()] = 0xff606060.toInt() }
    val sk = 123f / 180f * 3.1416f
    for (r in 0 until (c - 2).toInt()) {
      val x = (c + kotlin.math.cos(sk) * r).toInt(); val y = (c - kotlin.math.sin(sk) * r).toInt()
      if (r % 3 != 2) px[y * s + x] = 0xffc08060.toInt()
    }
    bmp.setPixels(px, 0, s, 0, 0, s, s)
    return bmp
  }

  @Suppress("unused") private fun len(x: Float, y: Float) = sqrt(x * x + y * y)
}
