package com.cinecraftpro

import android.graphics.Bitmap
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * Rasterises a LUT Studio mask (desktop-editor style) into an 8-bit coverage map, top row first.
 * A mask is a list of components combined in order, like Lightroom / Resolve:
 *   add      → union (max)        subtract → cut out (× (1 − c))
 * Components: linear gradient, radial (ellipse), rectangle (rotated, rounded), freehand brush strokes
 * (with eraser), AI subject (person) from ML Kit, and image masks (a picture's brightness or transparency). Colour / luminance ranges are applied later in the
 * shader because they depend on the pixels of each frame.
 * Coordinates are 0..1 of the image, y down; sizes are fractions of the image width/height.
 */
object MaskRaster {
  /** What frame-based components need: the picture (sky) and the AI person map (subject / background), made on demand. */
  class Sources(val frame: Bitmap?, personFn: () -> Bitmap?) { val person: Bitmap? by lazy(personFn) }

  private fun smooth(e0: Float, e1: Float, x: Float): Float {
    if (e1 <= e0) return if (x < e0) 0f else 1f
    val t = ((x - e0) / (e1 - e0)).coerceIn(0f, 1f); return t * t * (3 - 2 * t)
  }

  /** subject: person-confidence map (any size) or null. aspect = image width / height. */
  fun render(comps: JSONArray?, w: Int, h: Int, aspect: Float, src: Sources?): ByteArray {
    val acc = FloatArray(w * h)
    val tmp = FloatArray(w * h)
    var first = true
    for (ci in 0 until (comps?.length() ?: 0)) {
      val c = comps!!.optJSONObject(ci) ?: continue
      java.util.Arrays.fill(tmp, 0f)
      when (c.optString("kind")) {
        "linear" -> linear(c, tmp, w, h, aspect)
        "radial" -> radial(c, tmp, w, h, aspect)
        "rect" -> rect(c, tmp, w, h, aspect)
        "brush" -> brush(c, tmp, w, h, aspect)
        "subject" -> subjectFill(src?.person, tmp, w, h)
        "background" -> { subjectFill(src?.person, tmp, w, h); if (src?.person != null) for (i in tmp.indices) tmp[i] = 1f - tmp[i] }
        "sky" -> sky(src?.frame, tmp, w, h)
        "curve" -> curve(c, tmp, w, h)
        "image" -> image(c, tmp, w, h, aspect)
        "all" -> java.util.Arrays.fill(tmp, 1f)
        else -> continue
      }
      val mode = c.optString("mode", "add")
      val sub = mode == "sub"
      if (first && sub) java.util.Arrays.fill(acc, 1f)  // subtracting first means "everything except"
      if (first && mode == "int") java.util.Arrays.fill(acc, 1f)
      for (i in acc.indices) acc[i] = when (mode) {
        "sub" -> acc[i] * (1f - tmp[i])
        "int" -> min(acc[i], tmp[i])                       // intersect: only where both are
        "mul" -> acc[i] * tmp[i]                           // multiply: soft intersect
        "diff" -> abs(acc[i] - tmp[i])                     // difference: one or the other, not both
        else -> max(acc[i], tmp[i])                        // add (union)
      }
      first = false
    }
    return ByteArray(w * h) { (acc[it].coerceIn(0f, 1f) * 255f + 0.5f).toInt().toByte() }
  }

  private inline fun each(w: Int, h: Int, f: (i: Int, u: Float, v: Float) -> Unit) {
    var i = 0
    for (y in 0 until h) { val v = (y + 0.5f) / h; for (x in 0 until w) { f(i, (x + 0.5f) / w, v); i++ } }
  }

  private fun linear(c: JSONObject, out: FloatArray, w: Int, h: Int, aspect: Float) {
    val cx = c.optDouble("x", 0.5).toFloat(); val cy = c.optDouble("y", 0.4).toFloat()
    val a = Math.toRadians(c.optDouble("angle", 90.0)); val nx = cos(a).toFloat(); val ny = sin(a).toFloat()
    val f = c.optDouble("feather", 0.15).toFloat().coerceAtLeast(0.005f)
    each(w, h) { i, u, v -> out[i] = smooth(-f, f, (u - cx) * aspect * nx + (v - cy) * ny) }
  }

  private fun radial(c: JSONObject, out: FloatArray, w: Int, h: Int, aspect: Float) {
    val cx = c.optDouble("x", 0.5).toFloat(); val cy = c.optDouble("y", 0.5).toFloat()
    val rx = c.optDouble("rx", 0.3).toFloat().coerceAtLeast(0.01f); val ry = c.optDouble("ry", 0.25).toFloat().coerceAtLeast(0.01f)
    val rot = Math.toRadians(c.optDouble("rot", 0.0)); val cr = cos(rot).toFloat(); val sr = sin(rot).toFloat()
    val f = c.optDouble("feather", 0.15).toFloat().coerceAtLeast(0.005f)
    each(w, h) { i, u, v ->
      // work in pixels-of-height units so ellipses are not squashed by the aspect ratio
      val dx = (u - cx) * aspect; val dy = v - cy
      val px = dx * cr + dy * sr; val py = -dx * sr + dy * cr
      val d = hypot(px / (rx * aspect), py / ry)
      out[i] = 1f - smooth(1f - f * 2f, 1f + f * 2f, d)
    }
  }

  private fun rect(c: JSONObject, out: FloatArray, w: Int, h: Int, aspect: Float) {
    val cx = c.optDouble("x", 0.5).toFloat(); val cy = c.optDouble("y", 0.5).toFloat()
    val hw = c.optDouble("rx", 0.25).toFloat().coerceAtLeast(0.01f) * aspect; val hh = c.optDouble("ry", 0.2).toFloat().coerceAtLeast(0.01f)
    val rot = Math.toRadians(c.optDouble("rot", 0.0)); val cr = cos(rot).toFloat(); val sr = sin(rot).toFloat()
    val round = c.optDouble("round", 0.15).toFloat().coerceIn(0f, 1f) * min(hw, hh)
    val f = c.optDouble("feather", 0.1).toFloat().coerceAtLeast(0.005f)
    each(w, h) { i, u, v ->
      val dx = (u - cx) * aspect; val dy = v - cy
      val px = abs(dx * cr + dy * sr); val py = abs(-dx * sr + dy * cr)
      val qx = px - (hw - round); val qy = py - (hh - round)
      val outside = hypot(max(qx, 0f), max(qy, 0f)); val inside = min(max(qx, qy), 0f)
      val sd = outside + inside - round
      out[i] = 1f - smooth(-f, f, sd)
    }
  }

  /** Freehand strokes: {strokes:[{p:[x,y,x,y,…], size, soft, erase}]}. size = brush radius as a fraction of image width. */
  private fun brush(c: JSONObject, out: FloatArray, w: Int, h: Int, aspect: Float) {
    val strokes = c.optJSONArray("strokes") ?: return
    for (si in 0 until strokes.length()) {
      val s = strokes.optJSONObject(si) ?: continue
      val pts = s.optJSONArray("p") ?: continue
      val rPx = (s.optDouble("size", 0.05).toFloat() * w).coerceAtLeast(1f)
      val soft = s.optDouble("soft", 0.5).toFloat().coerceIn(0f, 1f)
      val erase = s.optBoolean("erase", false)
      val flow = s.optDouble("flow", 1.0).toFloat().coerceIn(0.05f, 1f)
      val n = pts.length() / 2
      if (n == 0) continue
      var px = pts.optDouble(0).toFloat() * w; var py = pts.optDouble(1).toFloat() * h
      fun stamp(sx: Float, sy: Float) {
        val x0 = max(0, (sx - rPx).toInt()); val x1 = min(w - 1, (sx + rPx).toInt() + 1)
        val y0 = max(0, (sy - rPx).toInt()); val y1 = min(h - 1, (sy + rPx).toInt() + 1)
        val inner = rPx * (1f - soft)
        for (y in y0..y1) for (x in x0..x1) {
          val d = hypot(x + 0.5f - sx, y + 0.5f - sy)
          if (d > rPx) continue
          val k = (1f - smooth(inner, rPx, d)) * flow
          val i = y * w + x
          out[i] = if (erase) out[i] * (1f - k) else max(out[i], k)
        }
      }
      stamp(px, py)
      val step = max(1f, rPx * 0.25f)
      for (k in 1 until n) {
        val qx = pts.optDouble(2 * k).toFloat() * w; val qy = pts.optDouble(2 * k + 1).toFloat() * h
        val dist = hypot(qx - px, qy - py)
        var t = step
        while (t <= dist) { stamp(px + (qx - px) * t / dist, py + (qy - py) * t / dist); t += step }
        px = qx; py = qy
      }
    }
    // erase strokes only remove brush paint inside this component
  }

  /**
   * Sky: scores each pixel for "sky-ness" (bright, blue / grey-white, smooth), then keeps only the regions connected to
   * the top of the picture, so blue clothes or water lower down are not picked up. Feathered at the end.
   */
  private fun sky(frame: Bitmap?, out: FloatArray, w: Int, h: Int) {
    if (frame == null) return
    val sc = Bitmap.createScaledBitmap(frame, w, h, true)
    val px = IntArray(w * h); sc.getPixels(px, 0, w, 0, 0, w, h)
    if (sc !== frame) sc.recycle()
    val lum = FloatArray(w * h); val score = FloatArray(w * h)
    for (i in px.indices) {
      val r = ((px[i] shr 16) and 0xff) / 255f; val g = ((px[i] shr 8) and 0xff) / 255f; val b = (px[i] and 0xff) / 255f
      lum[i] = 0.2126f * r + 0.7152f * g + 0.0722f * b
      val mx = max(r, max(g, b)); val mn = min(r, min(g, b)); val sat = if (mx > 0f) (mx - mn) / mx else 0f
      val blue = smooth(-0.02f, 0.12f, b - r) * smooth(0.25f, 0.5f, mx)                     // clear sky
      val grey = (1f - smooth(0.12f, 0.28f, sat)) * smooth(0.55f, 0.8f, lum[i])               // overcast / haze
      val sunset = smooth(0.5f, 0.75f, lum[i]) * smooth(0.1f, 0.3f, r - b) * (1f - smooth(0.6f, 0.9f, sat))
      score[i] = max(blue, max(grey, sunset * 0.8f))
    }
    // texture: sky is smooth, so busy areas (leaves, buildings) are not sky
    for (y in 1 until h - 1) for (x in 1 until w - 1) {
      val i = y * w + x
      val gr = abs(lum[i + 1] - lum[i - 1]) + abs(lum[i + w] - lum[i - w])
      score[i] *= 1f - smooth(0.06f, 0.2f, gr)
    }
    // flood fill from the top rows through sky-like pixels
    val seen = BooleanArray(w * h); val q = IntArray(w * h); var qh = 0; var qt = 0
    for (y in 0 until max(1, h / 12)) for (x in 0 until w) { val i = y * w + x; if (score[i] > 0.5f) { seen[i] = true; q[qt++] = i } }
    while (qh < qt) {
      val i = q[qh++]; val x = i % w; val y = i / w
      out[i] = score[i]
      fun go(j: Int) { if (!seen[j] && score[j] > 0.3f && abs(lum[j] - lum[i]) < 0.08f) { seen[j] = true; q[qt++] = j } }
      if (x > 0) go(i - 1); if (x < w - 1) go(i + 1); if (y > 0) go(i - w); if (y < h - 1) go(i + w)
    }
    for (i in out.indices) out[i] = smooth(0.2f, 0.6f, out[i])
    blur(out, w, h, max(1, w / 160))
  }

  /** Curve (freehand pen) mask: a closed smooth shape through the points (Catmull-Rom), with a soft edge. */
  private fun curve(c: JSONObject, out: FloatArray, w: Int, h: Int) {
    val a = c.optJSONArray("pts") ?: return
    val n = a.length() / 2
    if (n < 3) return
    val xs = FloatArray(n) { a.optDouble(it * 2, 0.0).toFloat() * w }; val ys = FloatArray(n) { a.optDouble(it * 2 + 1, 0.0).toFloat() * h }
    val path = android.graphics.Path()
    for (i in 0 until n) {
      val p0 = (i - 1 + n) % n; val p2 = (i + 1) % n; val p3 = (i + 2) % n
      if (i == 0) path.moveTo(xs[i], ys[i])
      path.cubicTo(xs[i] + (xs[p2] - xs[p0]) / 6f, ys[i] + (ys[p2] - ys[p0]) / 6f,
        xs[p2] - (xs[p3] - xs[i]) / 6f, ys[p2] - (ys[p3] - ys[i]) / 6f, xs[p2], ys[p2])
    }
    path.close()
    val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
    android.graphics.Canvas(bmp).drawPath(path, android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG).apply { color = android.graphics.Color.WHITE })
    val px = IntArray(w * h); bmp.getPixels(px, 0, w, 0, 0, w, h); bmp.recycle()
    for (i in px.indices) out[i] = ((px[i] ushr 24) and 0xff) / 255f
    val f = c.optDouble("feather", 0.1).toFloat()
    if (f > 0f) blur(out, w, h, max(1, (f * w * 0.08f).toInt()))
  }

  private fun subjectFill(subject: Bitmap?, out: FloatArray, w: Int, h: Int) {
    if (subject == null) return
    val sc = Bitmap.createScaledBitmap(subject, w, h, true)
    val px = IntArray(w * h); sc.getPixels(px, 0, w, 0, 0, w, h)
    if (sc !== subject) sc.recycle()
    for (i in px.indices) out[i] = ((px[i] shr 16) and 0xff) / 255f
  }

  // ───────────────────────────── Image masks ─────────────────────────────

  /** Where imported mask images live (set once at app start). */
  @Volatile var imageDir: java.io.File? = null

  /** A decoded mask image: brightness and alpha, 8-bit, top row first. */
  private class MaskImage(val w: Int, val h: Int, val luma: ByteArray, val alpha: ByteArray)
  private val imageCache = object : LinkedHashMap<String, MaskImage>(8, 0.75f, true) {
    override fun removeEldestEntry(e: MutableMap.MutableEntry<String, MaskImage>?) = size > 4
  }
  private val safeId = Regex("^[A-Za-z0-9_-]{1,64}$")

  /** Saves a picked picture (downscaled to ≤ 1024 px, alpha kept) as a mask image. Returns its id. */
  fun importImage(src: Bitmap): Triple<String, Int, Int> {
    val dir = imageDir ?: error("Mask images are not available.")
    dir.mkdirs()
    val k = minOf(1f, 1024f / max(src.width, src.height))
    val bmp = if (k < 1f) Bitmap.createScaledBitmap(src, max(1, (src.width * k).toInt()), max(1, (src.height * k).toInt()), true) else src
    val id = "img_" + System.currentTimeMillis().toString(36) + "_" + (Math.random() * 1e6).toInt().toString(36)
    java.io.File(dir, "$id.png").outputStream().use { bmp.compress(Bitmap.CompressFormat.PNG, 100, it) }
    val res = Triple(id, bmp.width, bmp.height)
    if (bmp !== src) bmp.recycle()
    return res
  }

  private fun loadImage(id: String): MaskImage? {
    if (!safeId.matches(id)) return null
    synchronized(imageCache) { imageCache[id]?.let { return it } }
    val f = java.io.File(imageDir ?: return null, "$id.png")
    if (!f.exists()) return null
    val bmp = android.graphics.BitmapFactory.decodeFile(f.path) ?: return null
    val n = bmp.width * bmp.height
    val px = IntArray(n); bmp.getPixels(px, 0, bmp.width, 0, 0, bmp.width, bmp.height)
    val luma = ByteArray(n); val alpha = ByteArray(n)
    for (i in 0 until n) {
      val p = px[i]
      val r = (p shr 16) and 0xff; val g = (p shr 8) and 0xff; val b = p and 0xff
      luma[i] = ((r * 54 + g * 183 + b * 19) shr 8).toByte()  // Rec.709 weights
      alpha[i] = (p ushr 24).toByte()
    }
    val img = MaskImage(bmp.width, bmp.height, luma, alpha)
    bmp.recycle()
    synchronized(imageCache) { imageCache[id] = img }
    return img
  }

  /**
   * A picture used as a mask: its brightness (or transparency) becomes the coverage.
   * Placed like the rectangle (x, y centre, rx/ry half-size, rot) so the same handles move / scale / rotate it.
   * lo / hi = black / white points, inv flips it, feather blurs the result.
   */
  private fun image(c: JSONObject, out: FloatArray, w: Int, h: Int, aspect: Float) {
    val img = loadImage(c.optJSONObject("img")?.optString("id") ?: return) ?: return
    val src = if (c.optString("channel") == "alpha") img.alpha else img.luma
    val cx = c.optDouble("x", 0.5).toFloat(); val cy = c.optDouble("y", 0.5).toFloat()
    val hw = c.optDouble("rx", 0.5).toFloat().coerceAtLeast(0.01f) * aspect; val hh = c.optDouble("ry", 0.5).toFloat().coerceAtLeast(0.01f)
    val rot = Math.toRadians(c.optDouble("rot", 0.0)); val cr = cos(rot).toFloat(); val sr = sin(rot).toFloat()
    var lo = c.optDouble("lo", 0.0).toFloat().coerceIn(0f, 1f); var hi = c.optDouble("hi", 1.0).toFloat().coerceIn(0f, 1f)
    val inv = c.optBoolean("inv", false)
    if (hi < lo) { val t = lo; lo = hi; hi = t }
    each(w, h) { i, u, v ->
      val dx = (u - cx) * aspect; val dy = v - cy
      val s = (dx * cr + dy * sr) / hw * 0.5f + 0.5f; val t = (-dx * sr + dy * cr) / hh * 0.5f + 0.5f
      if (s < 0f || s > 1f || t < 0f || t > 1f) { out[i] = if (inv) 1f else 0f; return@each }
      val raw = sample(src, img.w, img.h, s, t)
      val lv = if (hi - lo < 1e-3f) (if (raw >= lo) 1f else 0f) else ((raw - lo) / (hi - lo)).coerceIn(0f, 1f)
      out[i] = if (inv) 1f - lv else lv
    }
    val f = c.optDouble("feather", 0.0).toFloat()
    if (f > 0.002f) blur(out, w, h, max(1, (f * h * 0.5f).toInt()))
  }

  /** Three box-blur passes ≈ Gaussian. O(pixels) regardless of radius. */
  private fun blur(a: FloatArray, w: Int, h: Int, r: Int) {
    val tmp = FloatArray(max(w, h))
    repeat(3) {
      for (y in 0 until h) boxLine(a, y * w, 1, w, r, tmp)
      for (x in 0 until w) boxLine(a, x, w, h, r, tmp)
    }
  }

  private fun boxLine(a: FloatArray, start: Int, stride: Int, n: Int, r: Int, tmp: FloatArray) {
    for (i in 0 until n) tmp[i] = a[start + i * stride]
    var sum = 0f
    for (k in -r..r) sum += tmp[k.coerceIn(0, n - 1)]
    val inv = 1f / (2 * r + 1)
    for (i in 0 until n) {
      a[start + i * stride] = sum * inv
      sum += tmp[(i + r + 1).coerceAtMost(n - 1)] - tmp[(i - r).coerceAtLeast(0)]
    }
  }

  /** Bilinear sample of a raster (top-down) at u, v in 0..1. */
  fun sample(r: ByteArray, w: Int, h: Int, u: Float, v: Float): Float {
    val x = (u * w - 0.5f).coerceIn(0f, w - 1f); val y = (v * h - 0.5f).coerceIn(0f, h - 1f)
    val x0 = x.toInt(); val y0 = y.toInt(); val x1 = min(w - 1, x0 + 1); val y1 = min(h - 1, y0 + 1)
    val fx = x - x0; val fy = y - y0
    fun g(xx: Int, yy: Int) = (r[yy * w + xx].toInt() and 0xff) / 255f
    return (g(x0, y0) * (1 - fx) + g(x1, y0) * fx) * (1 - fy) + (g(x0, y1) * (1 - fx) + g(x1, y1) * fx) * fy
  }

  /** ML Kit person segmentation → grey confidence bitmap (on-device). */
  fun personMask(src: Bitmap): Bitmap? = runCatching {
    val seg = com.google.mlkit.vision.segmentation.Segmentation.getClient(
      com.google.mlkit.vision.segmentation.selfie.SelfieSegmenterOptions.Builder()
        .setDetectorMode(com.google.mlkit.vision.segmentation.selfie.SelfieSegmenterOptions.SINGLE_IMAGE_MODE).build())
    try {
      val input = if (max(src.width, src.height) > 1024) {
        val k = 1024f / max(src.width, src.height)
        Bitmap.createScaledBitmap(src, (src.width * k).toInt(), (src.height * k).toInt(), true)
      } else src
      val m = com.google.android.gms.tasks.Tasks.await(seg.process(com.google.mlkit.vision.common.InputImage.fromBitmap(input, 0)))
      val buf = m.buffer.apply { rewind() }.asFloatBuffer()
      val px = IntArray(m.width * m.height) { val c = (buf.get().coerceIn(0f, 1f) * 255).toInt(); (0xff shl 24) or (c shl 16) or (c shl 8) or c }
      if (input !== src) input.recycle()
      Bitmap.createBitmap(px, m.width, m.height, Bitmap.Config.ARGB_8888)
    } finally { seg.close() }
  }.getOrNull()

  @Suppress("unused") private fun len(x: Float, y: Float) = sqrt(x * x + y * y)
}
