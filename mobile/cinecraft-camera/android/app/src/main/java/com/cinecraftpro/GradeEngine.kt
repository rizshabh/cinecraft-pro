package com.cinecraftpro

import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.sin
import kotlin.math.exp
import kotlin.math.ln
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow

/**
 * LUT Studio colour engine. Every colour operation of a grade (input colour-space transform, exposure,
 * white balance, creative LUT, tone, colour wheels, curves, HSL mixer, split toning, saturation, fade)
 * is a per-pixel colour function, so the whole grade is baked into ONE 33³ 3D LUT. The live GL preview,
 * photo export and video export all use that same LUT, so what you see is exactly what you get.
 * Spatial effects (vignette, grain, halation, chromatic aberration) are separate: see StudioFx.
 */
private data class Tet(val p: Int, val s: Int, val hi: Float, val mid: Float, val lo: Float)

object GradeEngine {
  const val N = 33

  class Params(j: JSONObject) {
    val input = j.optString("input", "standard")
    /** Colour management for LOG footage: display transform (filmic / neutral / clip) and gamut mapping (soft / clip). */
    val tone = j.optString("tone", "filmic")
    val gamutSoft = j.optString("gamutMap", "soft") != "clip"
    /** Working / output colour space for photos: "srgb" (Rec.709 primaries) or "p3" (Display P3, wider). */
    val outP3 = j.optString("outSpace", "srgb") == "p3"
    // ── extra tone / colour tools ──
    val brightness = j.optDouble("brightness", 0.0).toFloat()
    val midtones = j.optDouble("midtones", 0.0).toFloat()
    val dehaze = j.optDouble("dehaze", 0.0).toFloat()
    val filmContrast = j.optDouble("filmContrast", 0.0).toFloat()
    val dir = j.optDouble("dir", 0.0).toFloat()
    /** Film-style tone ends: shadow toe (+ = deeper, softer entry into black) and highlight shoulder (+ = gentler roll-off). */
    val toe = j.optDouble("toe", 0.0).toFloat()
    val shoulder = j.optDouble("shoulder", 0.0).toFloat()
    /** Colour separation: expand hues away from (or, negative, wash them towards) a target hue that stays anchored. */
    val sepAmount = j.optJSONObject("sep")?.optDouble("amount", 0.0)?.toFloat() ?: 0f
    val sepHue = j.optJSONObject("sep")?.optDouble("hue", 25.0)?.toFloat() ?: 25f
    /** HDR zones: exposure (stops) for black, shadow, dark, light, highlight, specular, by scene brightness. */
    val zones = FloatArray(6) { i -> j.optJSONArray("zones")?.optDouble(i, 0.0)?.toFloat() ?: 0f }
    val lw = j.optJSONObject("logWheels")
    val lwSh = vec4(lw?.optJSONArray("sh")); val lwMid = vec4(lw?.optJSONArray("mid")); val lwHi = vec4(lw?.optJSONArray("hi"))
    val lwLo = lw?.optDouble("lo", 0.33)?.toFloat() ?: 0.33f; val lwHiR = lw?.optDouble("hiRange", 0.6)?.toFloat() ?: 0.6f
    val hasLogWheels = lwSh.any { it != 0f } || lwMid.any { it != 0f } || lwHi.any { it != 0f }
    /** Colour remap slots: {on, from (hue°), range (°), to (hue°), sat, lum}. */
    val remap: List<FloatArray> = (0 until (j.optJSONArray("remap")?.length() ?: 0)).mapNotNull { i ->
      j.optJSONArray("remap")?.optJSONObject(i)?.takeIf { it.optBoolean("on", false) }?.let {
        floatArrayOf(it.optDouble("from", 0.0).toFloat(), it.optDouble("range", 30.0).toFloat(), it.optDouble("to", 0.0).toFloat(),
          it.optDouble("sat", 0.0).toFloat(), it.optDouble("lum", 0.0).toFloat())
      }
    }
    val skin = j.optJSONObject("skin")
    val skinUniform = skin?.optDouble("uniform", 0.0)?.toFloat() ?: 0f
    val skinHue = skin?.optDouble("hue", 0.0)?.toFloat() ?: 0f
    val skinSat = skin?.optDouble("sat", 0.0)?.toFloat() ?: 0f
    val skinLum = skin?.optDouble("lum", 0.0)?.toFloat() ?: 0f
    val hasSkin = skinUniform != 0f || skinHue != 0f || skinSat != 0f || skinLum != 0f
    val print = j.optJSONObject("print")?.takeIf { it.optBoolean("on", false) }
    val paper = print?.optString("paper", "neutral") ?: "neutral"
    val paperTint = print?.optDouble("tint", 0.0)?.toFloat() ?: 0f
    val rolloff = print?.optDouble("rolloff", 0.5)?.toFloat() ?: 0.5f
    val exposure = j.optDouble("exposure", 0.0).toFloat()
    val temperature = j.optDouble("temperature", 0.0).toFloat()
    val tint = j.optDouble("tint", 0.0).toFloat()
    val contrast = j.optDouble("contrast", 0.0).toFloat()
    val highlights = j.optDouble("highlights", 0.0).toFloat()
    val shadows = j.optDouble("shadows", 0.0).toFloat()
    val whites = j.optDouble("whites", 0.0).toFloat()
    val blacks = j.optDouble("blacks", 0.0).toFloat()
    val saturation = j.optDouble("saturation", 0.0).toFloat()
    val vibrance = j.optDouble("vibrance", 0.0).toFloat()
    val fade = j.optDouble("fade", 0.0).toFloat()
    val lift = vec4(j.optJSONArray("lift"))
    val gamma = vec4(j.optJSONArray("gamma"))
    val gain = vec4(j.optJSONArray("gain"))
    val curves = j.optJSONObject("curves")
    val curveM = curve(curves?.optJSONArray("m"))
    val curveR = curve(curves?.optJSONArray("r"))
    val curveG = curve(curves?.optJSONArray("g"))
    val curveB = curve(curves?.optJSONArray("b"))
    val hsl = j.optJSONObject("hsl")
    val hslHue = arr8(hsl?.optJSONArray("hue"))
    val hslSat = arr8(hsl?.optJSONArray("sat"))
    val hslLum = arr8(hsl?.optJSONArray("lum"))
    /** Per-colour density: + makes that colour deeper and darker like film dye, − lighter and thinner. */
    val hslDen = arr8(hsl?.optJSONArray("den"))
    /**
     * Colour ranges: 8 rows (0 = all colours, then red, skin, yellow, green, cyan, blue, magenta), each
     * [centre shift −1..1 (×30°), hue, saturation, density, brightness]. Null when nothing is moved.
     */
    val ranges: Array<FloatArray>? = j.optJSONArray("ranges")?.let { a ->
      Array(8) { k -> FloatArray(5) { i -> a.optJSONArray(k)?.optDouble(i, 0.0)?.toFloat() ?: 0f } }
    }?.takeIf { r -> r.any { row -> row.any { it != 0f } } }
    /** Preview only: show which pixels range k (1..7) selects; everything else turns grey. */
    val rangeShow = j.optInt("rangeShow", -1)
    val split = j.optJSONObject("split")
    val shHue = split?.optDouble("shHue", 200.0)?.toFloat() ?: 200f
    val shSat = split?.optDouble("shSat", 0.0)?.toFloat() ?: 0f
    val hiHue = split?.optDouble("hiHue", 35.0)?.toFloat() ?: 35f
    val hiSat = split?.optDouble("hiSat", 0.0)?.toFloat() ?: 0f
    val balance = split?.optDouble("balance", 0.0)?.toFloat() ?: 0f
    val lut = j.optJSONObject("lut")
    val lutIntensity = lut?.optDouble("intensity", 1.0)?.toFloat() ?: 1f
    val lut2 = j.optJSONObject("lut2")
    val lut2Intensity = lut2?.optDouble("intensity", 1.0)?.toFloat() ?: 1f
    val offset = vec4(j.optJSONArray("offset"))
    val technicolor = j.optDouble("technicolor", 0.0).toFloat()
    /** Channel mixer: output R, G, B each as a mix of the input channels (identity = no change), optional mono. */
    val mixer: FloatArray? = j.optJSONObject("mixer")?.let { m ->
      val r = m.optJSONArray("r"); val g = m.optJSONArray("g"); val b = m.optJSONArray("b")
      val a = floatArrayOf(
        r?.optDouble(0, 1.0)?.toFloat() ?: 1f, r?.optDouble(1, 0.0)?.toFloat() ?: 0f, r?.optDouble(2, 0.0)?.toFloat() ?: 0f,
        g?.optDouble(0, 0.0)?.toFloat() ?: 0f, g?.optDouble(1, 1.0)?.toFloat() ?: 1f, g?.optDouble(2, 0.0)?.toFloat() ?: 0f,
        b?.optDouble(0, 0.0)?.toFloat() ?: 0f, b?.optDouble(1, 0.0)?.toFloat() ?: 0f, b?.optDouble(2, 1.0)?.toFloat() ?: 1f)
      val id = floatArrayOf(1f, 0f, 0f, 0f, 1f, 0f, 0f, 0f, 1f)
      if (a.indices.all { abs(a[it] - id[it]) < 1e-4f } && !m.optBoolean("mono", false)) null else a
    }
    val mixerMono = j.optJSONObject("mixer")?.optBoolean("mono", false) ?: false
    val mixerKeepLuma = j.optJSONObject("mixer")?.optBoolean("keepLuma", false) ?: false
    /** Six-vertex colour mix: each primary / secondary corner of the colour cube moved towards its neighbours. */
    val tetra: Array<FloatArray>? = j.optJSONArray("tetra")?.let { t ->
      val v = Array(6) { i -> floatArrayOf(t.optJSONArray(i)?.optDouble(0, 0.0)?.toFloat() ?: 0f, t.optJSONArray(i)?.optDouble(1, 0.0)?.toFloat() ?: 0f) }
      if (v.all { it[0] == 0f && it[1] == 0f }) null else {
        // corners R, G, B, C, M, Y and the two neighbours each slider moves towards
        val base = arrayOf(floatArrayOf(1f, 0f, 0f), floatArrayOf(0f, 1f, 0f), floatArrayOf(0f, 0f, 1f),
          floatArrayOf(0f, 1f, 1f), floatArrayOf(1f, 0f, 1f), floatArrayOf(1f, 1f, 0f))
        val toward = arrayOf(intArrayOf(1, 2), intArrayOf(0, 2), intArrayOf(0, 1), intArrayOf(1, 2), intArrayOf(0, 2), intArrayOf(0, 1))
        Array(6) { i -> FloatArray(3) { k ->
          var x = base[i][k]
          for (s in 0..1) { val n = base[toward[i][s]]; x += (n[k] - base[i][k]) * v[i][s] * 0.5f }
          x
        } }
      }
    }
    /** Film density (darker, richer saturated colours), bleach bypass, foliage hue / saturation / brightness. */
    val density = j.optDouble("density", 0.0).toFloat()
    val bleach = j.optDouble("bleach", 0.0).toFloat()
    val bleachSat = j.optDouble("bleachSat", 0.5).toFloat().coerceIn(0f, 1f)
    val bleachCon = j.optDouble("bleachCon", 1.0).toFloat().coerceIn(0f, 1f)
    val foliage = j.optJSONObject("foliage")
    val folHue = foliage?.optDouble("hue", 0.0)?.toFloat() ?: 0f
    val folSat = foliage?.optDouble("sat", 0.0)?.toFloat() ?: 0f
    val folLum = foliage?.optDouble("lum", 0.0)?.toFloat() ?: 0f
    val filmSat = j.optDouble("filmSat", 0.0).toFloat()
    val qual = j.optJSONObject("qualifier")?.takeIf { it.optBoolean("enabled", false) }
    val qHue = qual?.optDouble("hue", 30.0)?.toFloat() ?: 30f
    val qWidth = qual?.optDouble("width", 30.0)?.toFloat() ?: 30f
    val qSatMin = qual?.optDouble("satMin", 0.15)?.toFloat() ?: 0.15f
    val qLumMin = qual?.optDouble("lumMin", 0.05)?.toFloat() ?: 0.05f
    val qLumMax = qual?.optDouble("lumMax", 0.95)?.toFloat() ?: 0.95f
    val qSoft = qual?.optDouble("soft", 0.5)?.toFloat() ?: 0.5f
    val qHueShift = qual?.optDouble("hueShift", 0.0)?.toFloat() ?: 0f
    val qSat = qual?.optDouble("sat", 0.0)?.toFloat() ?: 0f
    val qExp = qual?.optDouble("exposure", 0.0)?.toFloat() ?: 0f

    private fun vec4(a: JSONArray?) = FloatArray(4) { i -> a?.optDouble(i, 0.0)?.toFloat() ?: 0f }
    private fun arr8(a: JSONArray?) = FloatArray(8) { i -> a?.optDouble(i, 0.0)?.toFloat() ?: 0f }
    /** 5 control points at x = 0, .25, .5, .75, 1 → null when it is the identity. */
    private fun curve(a: JSONArray?): FloatArray? {
      if (a == null || a.length() != 5) return null
      val ys = FloatArray(5) { a.optDouble(it, it / 4.0).toFloat() }
      return if ((0 until 5).all { abs(ys[it] - it / 4f) < 1e-4f }) null else ys
    }
  }

  // ───────── input colour spaces (camera log curves + gamuts) ─────────

  /** Log signal (0..1) → scene linear for the given curve. */
  private fun logToLinear(curve: String, v: Double): Double = when (curve) {
    "vlog" -> if (v < 0.181) (v - 0.125) / 5.6 else 10.0.pow((v - 0.598206) / 0.241514) - 0.00873
    "applelog" -> {
      val r0 = -0.05641088; val rt = 0.01; val c = 47.28711236; val b = 0.00964052; val g = 0.08550479; val d = 0.69336945
      val pt = c * (rt - r0) * (rt - r0)
      when {
        v >= pt -> 2.0.pow((v - d) / g) - b
        v > 0 -> kotlin.math.sqrt(v / c) + r0
        else -> r0
      }
    }
    "flog" -> if (v >= 0.100537775223865) (10.0.pow((v - 0.790453) / 0.344676) - 0.009468) / 0.555556 else (v - 0.092864) / 8.735631
    "bmdfilm" -> if (v < 0.13388) (v - 0.09246575342465753) / 8.283605932402494 else kotlin.math.exp((v - 0.5300133392291939) / 0.08692876065491224) - 0.005494072432257808
    "flog2" -> if (v >= 0.100686685) (10.0.pow((v - 0.384316) / 0.245281) - 0.064829) / 5.555556 else (v - 0.092864) / 8.799461
    "log3g10" -> (10.0.pow(v / 0.224282) - 1.0) / 155.975327 - 0.01
    "nlog" -> if (v < 452.0 / 1023.0) (v * 1023.0 / 650.0).pow(3.0) - 0.0075 else kotlin.math.exp((v * 1023.0 - 619.0) / 150.0)
    "logc4" -> {
      val a = (2.0.pow(18) - 16) / 117.45; val b = (1023.0 - 95) / 1023; val c = 95.0 / 1023
      val s = (7 * ln(2.0) * 2.0.pow(7 - 14 * c / b)) / (a * b); val t = (2.0.pow(14 * (-c / b) + 6) - 64) / a
      if (v >= 0) (2.0.pow(14 * (v - c) / b + 6) - 64) / a else v * s + t
    }
    else -> invert(curve, v) // the app's own curves + S-Log3, LogC3, C-Log, D-Log via Grading.logEncode
  }

  private val inverseCache = HashMap<String, FloatArray>()
  private fun invert(curve: String, v: Double): Double {
    val t = inverseCache.getOrPut(curve) {
      FloatArray(2048) { i ->
        val target = i / 2047.0
        var lo = 0.0; var hi = 16.0
        if (target <= Grading.logEncode(curve, 0.0)) 0f else {
          repeat(48) { val mid = (lo + hi) / 2; if (Grading.logEncode(curve, mid) < target) lo = mid else hi = mid }
          ((lo + hi) / 2).toFloat()
        }
      }
    }
    val p = (v.coerceIn(0.0, 1.0) * 2047); val i = p.toInt().coerceIn(0, 2046); val f = p - i
    return t[i] * (1 - f) + t[i + 1] * f
  }

  private val GAMUTS = mapOf(
    "709" to null,
    "sgamut3cine" to floatArrayOf(1.6269f, -0.5401f, -0.0868f, -0.1785f, 1.4179f, -0.2394f, -0.0444f, -0.1966f, 1.2410f),
    "sgamut3" to floatArrayOf(1.8467f, -0.5259f, -0.3208f, -0.2442f, 1.3393f, -0.0951f, -0.0262f, -0.1418f, 1.1680f),
    "awg3" to floatArrayOf(1.6175f, -0.5373f, -0.0802f, -0.0706f, 1.3346f, -0.2640f, -0.0211f, -0.2270f, 1.2481f),
    "awg4" to floatArrayOf(1.6513f, -0.5428f, -0.1085f, -0.0858f, 1.2838f, -0.1980f, -0.0293f, -0.1460f, 1.1753f),
    "vgamut" to floatArrayOf(1.8065f, -0.6955f, -0.1110f, -0.1700f, 1.3059f, -0.1359f, -0.0255f, -0.1544f, 1.1799f),
    "2020" to floatArrayOf(1.6605f, -0.5876f, -0.0728f, -0.1246f, 1.1329f, -0.0083f, -0.0182f, -0.1006f, 1.1187f),
    "cinema" to floatArrayOf(1.4890f, -0.2667f, -0.2223f, -0.0283f, 1.0974f, -0.0691f, -0.0255f, -0.1219f, 1.1474f),
  )

  /** input id → (curve, gamut). "standard" = normal footage (no transform). */
  private fun inputOf(id: String): Pair<String, String>? = when (id) {
    "standard" -> null
    "slog3" -> "slog3" to "sgamut3cine"
    "slog3_sg3" -> "slog3" to "sgamut3"
    "logc3" -> "logc" to "awg3"
    "logc4" -> "logc4" to "awg4"
    "vlog" -> "vlog" to "vgamut"
    "applelog" -> "applelog" to "2020"
    "clog" -> "clog" to "cinema"
    "dlog" -> "dlog" to "709"
    "flog" -> "flog" to "709"
    "nlog" -> "nlog" to "2020"
    "bmdfilm" -> "bmdfilm" to "2020"
    "flog2" -> "flog2" to "2020"
    "log3g10" -> "log3g10" to "2020"
    "dlogm" -> "dlog" to "709"       // approximation: DJI does not publish the D-Log M curve
    "ilog" -> "slog3" to "709"       // approximation (Insta360 I-Log)
    "olog2" -> "slog3" to "2020"     // approximation (OPPO O-Log2)
    else -> if (id.startsWith("app:")) id.removePrefix("app:") to "709" else null
  }

  // ───────── helpers ─────────
  private fun srgbDecode(v: Float) = if (v <= 0.04045f) v / 12.92f else ((v + 0.055f) / 1.055f).toDouble().pow(2.4).toFloat()
  private fun srgbEncode(l: Float): Float {
    val x = max(0f, l)
    return if (x <= 0.0031308f) 12.92f * x else (1.055 * x.toDouble().pow(1 / 2.4) - 0.055).toFloat()
  }
  /** Filmic display transform for scene-linear log footage (soft highlight roll-off, 18% grey ≈ 0.43). */
  private fun tonemap(x: Float): Float {
    val a = max(0f, x) * 0.9f
    val y = (a * (2.51f * a + 0.03f)) / (a * (2.43f * a + 0.59f) + 0.14f)
    return srgbEncode(y.coerceIn(0f, 1f))
  }
  /** Scene linear → display for LOG footage. filmic = contrasty S-curve roll-off, neutral = gentle roll-off, clip = none. */
  private fun displayTransform(kind: String, x: Float): Float = when (kind) {
    "neutral" -> { val a = max(0f, x); srgbEncode((a * (1f + a / 64f) / (1f + a)).coerceIn(0f, 1f)) }
    "clip" -> srgbEncode(x.coerceIn(0f, 1f))
    else -> tonemap(x)
  }

  /**
   * Gamut compression in linear RGB: each channel's distance from the achromatic axis (max channel) is left alone
   * up to 80 %, then compressed so a distance of 1.2 (well outside Rec.709) lands exactly on the gamut edge.
   */
  private fun compressGamut(c: FloatArray) {
    val ach = max(c[0], max(c[1], c[2]))
    if (ach <= 1e-6f) return
    val thr = 0.8f; val lim = 1.2f
    val s = (lim - thr) * (1f - thr) / (lim - 1f)
    for (i in 0..2) {
      val d = (ach - c[i]) / ach
      if (d > thr) {
        val x = (d - thr) / s
        c[i] = ach - (thr + s * x / (1f + x)) * ach
      }
    }
  }
  /** Smooth membership of a brightness (stops from 18 % grey) in HDR zone z: black, shadow, dark, light, highlight, specular. */
  private val ZONE_C = floatArrayOf(-5f, -2.75f, -0.9f, 0.75f, 2.25f, 4f)
  private fun zoneWeight(z: Int, st: Float): Float {
    if (z == 0 && st <= ZONE_C[0]) return 1f
    if (z == 5 && st >= ZONE_C[5]) return 1f
    val lo = if (z > 0) ZONE_C[z - 1] else ZONE_C[0] - 1f; val hi = if (z < 5) ZONE_C[z + 1] else ZONE_C[5] + 1f
    return when {
      st <= lo || st >= hi -> 0f
      st <= ZONE_C[z] -> smooth(lo, ZONE_C[z], st)
      else -> 1f - smooth(ZONE_C[z], hi, st)
    }
  }
  private fun luma(r: Float, g: Float, b: Float) = 0.2126f * r + 0.7152f * g + 0.0722f * b
  private fun smooth(e0: Float, e1: Float, x: Float): Float { val t = ((x - e0) / (e1 - e0)).coerceIn(0f, 1f); return t * t * (3 - 2 * t) }

  /** Monotone cubic through 5 points at x = 0, .25, .5, .75, 1. */
  private fun evalCurve(ys: FloatArray, x: Float): Float {
    val xc = x.coerceIn(0f, 1f) * 4f
    val i = min(3, xc.toInt()); val t = xc - i
    val m = FloatArray(5) { k ->
      when (k) { 0 -> ys[1] - ys[0]; 4 -> ys[4] - ys[3]; else -> (ys[k + 1] - ys[k - 1]) / 2f }
    }
    for (k in 0 until 4) { val d = ys[k + 1] - ys[k]; if (abs(d) < 1e-6f) { m[k] = 0f; m[k + 1] = 0f } }
    val h00 = 2 * t * t * t - 3 * t * t + 1; val h10 = t * t * t - 2 * t * t + t
    val h01 = -2 * t * t * t + 3 * t * t; val h11 = t * t * t - t * t
    val out = h00 * ys[i] + h10 * m[i] + h01 * ys[i + 1] + h11 * m[i + 1]
    // extrapolate linearly beyond 1 so highlights above white are not clipped early
    return if (x > 1f) ys[4] + (x - 1f) * (ys[4] - ys[3]) * 4f else out
  }

  private fun rgbToHsv(r: Float, g: Float, b: Float, out: FloatArray) {
    val mx = max(r, max(g, b)); val mn = min(r, min(g, b)); val d = mx - mn
    var h = 0f
    if (d > 1e-6f) h = when (mx) { r -> ((g - b) / d).mod(6f); g -> (b - r) / d + 2f; else -> (r - g) / d + 4f } * 60f
    out[0] = h; out[1] = if (mx > 1e-6f) d / mx else 0f; out[2] = mx
  }
  private fun hsvToRgb(h: Float, s: Float, v: Float, out: FloatArray) {
    val c = v * s; val hp = (h.mod(360f)) / 60f; val x = c * (1 - abs(hp.mod(2f) - 1))
    val (r, g, b) = when (hp.toInt()) { 0 -> Triple(c, x, 0f); 1 -> Triple(x, c, 0f); 2 -> Triple(0f, c, x); 3 -> Triple(0f, x, c); 4 -> Triple(x, 0f, c); else -> Triple(c, 0f, x) }
    val m = v - c; out[0] = r + m; out[1] = g + m; out[2] = b + m
  }
  // colour range centres and half-widths: all, red, skin, yellow, green, cyan, blue, magenta
  private val RANGE_C = floatArrayOf(0f, 0f, 25f, 58f, 120f, 185f, 228f, 300f)
  private val RANGE_W = floatArrayOf(1f, 32f, 24f, 34f, 55f, 40f, 42f, 48f)
  private val HSL_CENTERS = floatArrayOf(0f, 30f, 60f, 120f, 180f, 225f, 275f, 320f)
  private fun hueWeight(h: Float, center: Float): Float {
    val d = abs(((h - center + 540f) % 360f) - 180f)
    return (1f - d / 45f).coerceIn(0f, 1f).let { it * it * (3 - 2 * it) }
  }

  /** Trilinear sample of an N³ float LUT (r fastest). */
  private fun sampleLut(l: StudioLut, r: Float, g: Float, b: Float, out: FloatArray) {
    val n = l.size; val s = (n - 1).toFloat()
    val fr = (r.coerceIn(0f, 1f)) * s; val fg = (g.coerceIn(0f, 1f)) * s; val fb = (b.coerceIn(0f, 1f)) * s
    val r0 = min(n - 2, fr.toInt()); val g0 = min(n - 2, fg.toInt()); val b0 = min(n - 2, fb.toInt())
    val dr = fr - r0; val dg = fg - g0; val db = fb - b0
    var sr = 0f; var sg = 0f; var sb = 0f
    for (k in 0..1) for (j in 0..1) for (i in 0..1) {
      val w = (if (i == 0) 1 - dr else dr) * (if (j == 0) 1 - dg else dg) * (if (k == 0) 1 - db else db)
      if (w == 0f) continue
      val idx = 3 * ((r0 + i) + n * ((g0 + j) + n * (b0 + k)))
      sr += l.data[idx] * w; sg += l.data[idx + 1] * w; sb += l.data[idx + 2] * w
    }
    out[0] = sr; out[1] = sg; out[2] = sb
  }

  /** The look slot: an imported/bundled .cube LUT, or one of the app's built-in looks (curve based). */
  class Look(val lut: StudioLut?, val curves: Array<FloatArray>?, val neutral: Array<FloatArray>?, val effect: String?)

  fun look2From(p: Params, loadLut: (String) -> StudioLut?): Look? {
    val l = p.lut2 ?: return null
    return if (l.optString("kind") == "file") loadLut(l.optString("id"))?.let { Look(it, null, null, null) } else null
  }

  fun lookFrom(p: Params, loadLut: (String) -> StudioLut?): Look? {
    val l = p.lut ?: return null
    return when (l.optString("kind")) {
      "file" -> loadLut(l.optString("id"))?.let { Look(it, null, null, null) }
      "builtin" -> {
        fun c(o: JSONObject?, k: String) = o?.optJSONArray(k)?.let { a -> FloatArray(a.length()) { a.optDouble(it).toFloat() } }
        val cu = l.optJSONObject("curves"); val ne = l.optJSONObject("neutral")
        val cs = arrayOf(c(cu, "r"), c(cu, "g"), c(cu, "b")); val ns = arrayOf(c(ne, "r"), c(ne, "g"), c(ne, "b"))
        if (cs.any { it == null } || ns.any { it == null }) null
        else Look(null, cs.map { it!! }.toTypedArray(), ns.map { it!! }.toTypedArray(), l.optString("effect", "none"))
      }
      else -> null
    }
  }

  private fun interpCurve(c: FloatArray, x: Float): Float {
    val cnt = c.size / 2
    if (x <= c[0]) return c[1]
    var lo = 0; var hi = cnt - 1
    if (x >= c[hi * 2]) return c[hi * 2 + 1]
    while (hi - lo > 1) { val mid = (lo + hi) / 2; if (c[mid * 2] <= x) lo = mid else hi = mid }
    val x0 = c[lo * 2]; val y0 = c[lo * 2 + 1]; val x1 = c[hi * 2]; val y1 = c[hi * 2 + 1]
    return if (x1 > x0) y0 + (y1 - y0) * (x - x0) / (x1 - x0) else y1
  }

  /**
   * Bakes the full colour grade into an N³ table, r fastest, as RGB floats (0..1).
   * Order: input transform → exposure / white balance → look (LUT at intensity) → tone →
   * wheels → curves → HSL mixer → split toning → saturation / vibrance → fade.
   */
  /**
   * @param display true when the table is applied to sRGB pixels and shown on an sRGB screen (preview, thumbnails,
   *   video export, .cube files). With a Display P3 grade it then converts sRGB in → P3 working values → sRGB out.
   *   false = the photo export path, whose pixels are already P3 and stay P3 (tagged Display P3 when saved).
   */
  fun bake(p: Params, look: Look?, n: Int = N, look2: Look? = null, display: Boolean = true): FloatArray {
    val inp = inputOf(p.input)
    val camGamut = inp?.let { GAMUTS[it.second] }
    val gamut = if (inp != null && p.outP3) mul3(M709_TO_P3, camGamut ?: ID3) else camGamut
    val srgbInToP3 = p.outP3 && inp == null && display
    val p3OutToSrgb = p.outP3 && display
    val out = FloatArray(n * n * n * 3)
    val c = FloatArray(3); val t = FloatArray(3); val hsv = FloatArray(3)
    val expGain = 2.0.pow(p.exposure.toDouble()).toFloat()
    val wbR = 1f + 0.22f * p.temperature + 0.06f * p.tint
    val wbG = 1f - 0.14f * p.tint
    val wbB = 1f - 0.22f * p.temperature + 0.06f * p.tint
    val satK = 1f + p.saturation
    val hasHsl = p.hslHue.any { it != 0f } || p.hslSat.any { it != 0f } || p.hslLum.any { it != 0f } || p.hslDen.any { it != 0f }
    val shTint = FloatArray(3).also { hsvToRgb(p.shHue, 1f, 1f, it) }
    val hiTint = FloatArray(3).also { hsvToRgb(p.hiHue, 1f, 1f, it) }

    for (bi in 0 until n) for (gi in 0 until n) for (ri in 0 until n) {
      c[0] = ri / (n - 1f); c[1] = gi / (n - 1f); c[2] = bi / (n - 1f)

      // 1. input transform → scene linear (log) or display-linear (standard)
      if (inp != null) {
        for (k in 0..2) c[k] = logToLinear(inp.first, c[k].toDouble()).toFloat()
        if (gamut != null) {
          val r = gamut[0] * c[0] + gamut[1] * c[1] + gamut[2] * c[2]
          val g = gamut[3] * c[0] + gamut[4] * c[1] + gamut[5] * c[2]
          val b = gamut[6] * c[0] + gamut[7] * c[1] + gamut[8] * c[2]
          c[0] = r; c[1] = g; c[2] = b
          // Wide-gamut colours (neon, saturated lights) land outside Rec.709 as negative values; clipping them
          // shifts their hue. Soft gamut mapping pulls them back in smoothly instead.
          if (p.gamutSoft) compressGamut(c)
        }
      } else {
        for (k in 0..2) c[k] = srgbDecode(c[k])
        if (srgbInToP3) apply3(M709_TO_P3, c)
      }

      // 2. exposure + white balance in linear light
      c[0] *= expGain * wbR; c[1] *= expGain * wbG; c[2] *= expGain * wbB

      // 2b. HDR zones: exposure per brightness zone, measured in stops from 18 % grey
      if (p.zones.any { it != 0f }) {
        val st = ln(max(luma(c[0], c[1], c[2]), 1e-5f) / 0.18f) / ln(2f)
        var ev = 0f
        for (z in 0..5) ev += p.zones[z] * zoneWeight(z, st)
        val k = 2f.pow(ev); for (i in 0..2) c[i] *= k
      }

      // back to display space (log footage gets the filmic tone map = "Rec.709" output)
      if (inp != null) for (k in 0..2) c[k] = displayTransform(p.tone, c[k]) else for (k in 0..2) c[k] = srgbEncode(c[k])

      // 3. look
      if (look != null && p.lutIntensity > 0f) {
        if (look.lut != null) {
          sampleLut(look.lut, c[0], c[1], c[2], t)
        } else if (look.curves != null && look.neutral != null) {
          var lin0 = srgbDecode(c[0].coerceIn(0f, 1f)); var lin1 = srgbDecode(c[1].coerceIn(0f, 1f)); var lin2 = srgbDecode(c[2].coerceIn(0f, 1f))
          val base = floatArrayOf(c[0], c[1], c[2])
          if (look.effect == "mono" || look.effect == "sepia") {
            val y = luma(lin0, lin1, lin2)
            val tint = if (look.effect == "sepia") floatArrayOf(1.12f, 0.98f, 0.78f) else floatArrayOf(1f, 1f, 1f)
            lin0 = (y * tint[0]).coerceIn(0f, 1f); lin1 = (y * tint[1]).coerceIn(0f, 1f); lin2 = (y * tint[2]).coerceIn(0f, 1f)
            base[0] = srgbEncode(lin0); base[1] = srgbEncode(lin1); base[2] = srgbEncode(lin2)
          }
          val lins = floatArrayOf(lin0, lin1, lin2)
          for (k in 0..2) t[k] = base[k] + interpCurve(look.curves[k], lins[k]) - interpCurve(look.neutral[k], lins[k])
        } else { t[0] = c[0]; t[1] = c[1]; t[2] = c[2] }
        val a = p.lutIntensity
        for (k in 0..2) c[k] = c[k] + (t[k] - c[k]) * a
      }
      if (look2?.lut != null && p.lut2Intensity > 0f) {
        sampleLut(look2.lut, c[0], c[1], c[2], t)
        for (k in 0..2) c[k] = c[k] + (t[k] - c[k]) * p.lut2Intensity
      }

      // 4. tone: contrast (around mid grey), highlights / shadows / whites / blacks (luma masked)
      if (p.contrast != 0f) {
        val k = 1f + p.contrast * 0.8f
        for (i in 0..2) {
          val x = c[i]; val s = 0.435f + (x - 0.435f) * k
          // soft-clip so added contrast rolls off instead of clipping hard
          c[i] = if (p.contrast > 0) mixf(s, x, smooth(0.85f, 1.2f, x) * 0.5f) else s
        }
      }
      if (p.highlights != 0f || p.shadows != 0f || p.whites != 0f || p.blacks != 0f) {
        val y = luma(c[0], c[1], c[2])
        val hm = smooth(0.35f, 0.95f, y); val sm = 1f - smooth(0.05f, 0.6f, y)
        val wm = smooth(0.7f, 1.05f, y); val bm = 1f - smooth(0f, 0.25f, y)
        val delta = p.highlights * 0.22f * hm + p.shadows * 0.22f * sm + p.whites * 0.15f * wm + p.blacks * 0.10f * bm
        for (i in 0..2) c[i] += delta
      }

      // 4b. brightness (gamma), midtones, dehaze, film contrast
      if (p.brightness != 0f) { val g = 1f / (1f + p.brightness * 0.6f); for (i in 0..2) c[i] = if (c[i] > 0) c[i].pow(g) else c[i] }
      if (p.midtones != 0f) { val y = luma(c[0], c[1], c[2]).coerceIn(0f, 1f); val d = p.midtones * 0.6f * y * (1f - y); for (i in 0..2) c[i] += d }
      if (p.dehaze != 0f) {
        val y = luma(c[0], c[1], c[2])
        if (p.dehaze > 0f) {
          // remove a veil: pull the haze floor to black, add mid contrast and colour back
          val a = p.dehaze * 0.12f
          for (i in 0..2) c[i] = (c[i] - a) / (1f - a)
          val y2 = luma(c[0], c[1], c[2]); val k = 1f + p.dehaze * 0.35f
          for (i in 0..2) c[i] = y2 + (c[i] - y2) * k + (y2 - 0.45f) * p.dehaze * 0.15f
        } else {
          val k = -p.dehaze
          for (i in 0..2) c[i] = mixf(c[i], 0.72f + (y - 0.5f) * 0.3f, k * 0.45f)
        }
      }
      if (p.toe != 0f || p.shoulder != 0f) for (i in 0..2) {
        val x = c[i]
        if (x in 0f..1f) {
          val bt = (1f - min(x / 0.4f, 1f)); val bs = (1f - min((1f - x) / 0.4f, 1f))
          c[i] = x - p.toe * 0.9f * x * bt * bt - p.shoulder * 0.9f * (1f - x) * bs * bs
        }
      }
      if (p.filmContrast != 0f) for (i in 0..2) {
        val x = c[i].coerceIn(0f, 1f)
        c[i] += p.filmContrast * 1.6f * x * (1f - x) * (x - 0.5f) * (if (x < 0.5f) 1.2f else 0.8f)
      }

      // 5. colour wheels (lift / gamma / gain; index 3 = master)
      if (p.lift.any { it != 0f } || p.gamma.any { it != 0f } || p.gain.any { it != 0f }) {
        for (i in 0..2) {
          val lift = (p.lift[i] + p.lift[3]) * 0.25f
          val gain = 1f + (p.gain[i] + p.gain[3]) * 0.5f
          val gam = 1f / max(0.2f, 1f + (p.gamma[i] + p.gamma[3]) * 0.5f)
          var x = c[i] * gain + lift * (1f - c[i])
          x = if (x > 0) x.toDouble().pow(gam.toDouble()).toFloat() else x
          c[i] = x
        }
      }

      if (p.offset.any { it != 0f }) for (i in 0..2) c[i] += (p.offset[i] + p.offset[3]) * 0.1f

      // 5b. log wheels: shadow / midtone / highlight colour balance on log-like display values, with movable ranges
      if (p.hasLogWheels) {
        val y = luma(c[0], c[1], c[2])
        val wS = 1f - smooth(p.lwLo - 0.12f, p.lwLo + 0.12f, y)
        val wH = smooth(p.lwHiR - 0.12f, p.lwHiR + 0.12f, y)
        val wM = (1f - wS - wH).coerceAtLeast(0f)
        for (i in 0..2) c[i] += 0.12f * (wS * (p.lwSh[i] + p.lwSh[3]) + wM * (p.lwMid[i] + p.lwMid[3]) + wH * (p.lwHi[i] + p.lwHi[3]))
      }

      // 6. curves (master then per channel)
      p.curveM?.let { for (i in 0..2) c[i] = evalCurve(it, c[i]) }
      p.curveR?.let { c[0] = evalCurve(it, c[0]) }
      p.curveG?.let { c[1] = evalCurve(it, c[1]) }
      p.curveB?.let { c[2] = evalCurve(it, c[2]) }

      // 7. HSL colour mixer (8 hue bands)
      if (hasHsl) {
        rgbToHsv(c[0].coerceIn(0f, 1.5f), c[1].coerceIn(0f, 1.5f), c[2].coerceIn(0f, 1.5f), hsv)
        var dh = 0f; var ds = 0f; var dl = 0f; var dd = 0f
        for (k in 0 until 8) { val w = hueWeight(hsv[0], HSL_CENTERS[k]) * hsv[1].coerceAtMost(1f); dh += w * p.hslHue[k]; ds += w * p.hslSat[k]; dl += w * p.hslLum[k]; dd += w * p.hslDen[k] }
        // density: darker + a little richer (film dye), scaled by how saturated the colour is
        val den = 1f - dd * 0.3f * hsv[1].coerceAtMost(1f)
        hsvToRgb(hsv[0] + dh * 30f, (hsv[1] * (1f + ds) * (1f + dd.coerceAtLeast(0f) * 0.15f)).coerceIn(0f, 1f), hsv[2] * (1f + dl * 0.35f) * den, c)
      }

      // 7e. colour ranges: per colour family centre / hue / saturation / density / brightness, fading into neighbours
      if (p.ranges != null || p.rangeShow in 1..7) {
        rgbToHsv(c[0].coerceIn(0f, 1.5f), c[1].coerceIn(0f, 1.5f), c[2].coerceIn(0f, 1.5f), hsv)
        val sw = smooth(0.03f, 0.18f, hsv[1])
        var dh = 0f; var ds = 0f; var dd = 0f; var dl = 0f; var show = 1f
        for (k in 0 until 8) {
          val r = p.ranges?.get(k)
          val w = if (k == 0) 1f else {
            val centre = RANGE_C[k] + (r?.get(0) ?: 0f) * 30f
            val d = abs(((hsv[0] - centre + 540f) % 360f) - 180f)
            (1f - d / RANGE_W[k]).coerceIn(0f, 1f).let { it * it * (3 - 2 * it) } * sw
          }
          if (k == p.rangeShow) show = w
          if (r != null) { dh += w * r[1]; ds += w * r[2]; dd += w * r[3]; dl += w * r[4] }
        }
        if (p.ranges != null) {
          val s = hsv[1].coerceAtMost(1f)
          val sat = hsv[1] * (1f + ds) * (1f + dd.coerceAtLeast(0f) * 0.2f)
          // brightness scales value only, so hue and saturation stay put
          hsvToRgb(hsv[0] + dh * 30f, sat.coerceIn(0f, 1f), hsv[2] * (1f + dl * 0.4f) * (1f - dd * 0.32f * s), c)
        }
        if (p.rangeShow in 1..7) {
          val y = luma(c[0], c[1], c[2]) * 0.55f + 0.08f
          for (i in 0..2) c[i] = y + (c[i] - y) * show
        }
      }

      // 7a. colour separation: hues spread away from the target (which stays put), or wash towards it
      if (p.sepAmount != 0f) {
        rgbToHsv(c[0].coerceIn(0f, 1.5f), c[1].coerceIn(0f, 1.5f), c[2].coerceIn(0f, 1.5f), hsv)
        val w = smooth(0.04f, 0.2f, hsv[1])
        if (w > 0f) {
          var d = (hsv[0] - p.sepHue) % 360f; if (d > 180f) d -= 360f; if (d < -180f) d += 360f
          // push is zero at the target and its complement, largest about 90° away; near-target hues (skin's neighbours) barely move
          val x = abs(d) / 180f
          var shift = p.sepAmount * 32f * sin(PI.toFloat() * x) * smooth(0.06f, 0.3f, x)
          if (shift < 0f) shift = max(shift, -abs(d) * 0.8f)  // washing towards the target never crosses it
          hsvToRgb(hsv[0] + Math.signum(d) * shift * w, hsv[1], hsv[2], c)
        }
      }

      // 7b. HSL qualifier: secondary correction on one colour range only (e.g. skin, sky)
      if (p.qual != null) {
        rgbToHsv(c[0].coerceIn(0f, 1.5f), c[1].coerceIn(0f, 1.5f), c[2].coerceIn(0f, 1.5f), hsv)
        val dh = abs(((hsv[0] - p.qHue + 540f) % 360f) - 180f)
        val soft = max(0.02f, p.qSoft)
        val wh = 1f - smooth(p.qWidth, p.qWidth * (1f + soft * 1.5f) + 4f, dh)
        val ws = smooth(p.qSatMin * (1f - soft), p.qSatMin + 0.02f, hsv[1])
        val l = luma(c[0], c[1], c[2])
        val wl = smooth(p.qLumMin - soft * 0.1f, p.qLumMin + 0.01f, l) * (1f - smooth(p.qLumMax - 0.01f, p.qLumMax + soft * 0.1f, l))
        val w = wh * ws * wl
        if (w > 0f) {
          hsvToRgb(hsv[0] + p.qHueShift * 40f * w, (hsv[1] * (1f + p.qSat * w)).coerceIn(0f, 1f), hsv[2] * 2f.pow(p.qExp * 0.7f * w), c)
        }
      }

      // 7c. colour remap: move one colour family to another hue (with its own saturation / brightness)
      for (rm in p.remap) {
        rgbToHsv(c[0].coerceIn(0f, 1.5f), c[1].coerceIn(0f, 1.5f), c[2].coerceIn(0f, 1.5f), hsv)
        val dh = abs(((hsv[0] - rm[0] + 540f) % 360f) - 180f)
        val w = (1f - smooth(rm[1] * 0.6f, rm[1], dh)) * smooth(0.04f, 0.15f, hsv[1])
        if (w > 0f) {
          val shift = ((rm[2] - rm[0] + 540f) % 360f) - 180f
          hsvToRgb(hsv[0] + shift * w, (hsv[1] * (1f + rm[3] * w)).coerceIn(0f, 1f), hsv[2] * (1f + rm[4] * 0.4f * w), c)
        }
      }

      // 7d. skin tones: even out (pull towards one healthy hue) and adjust hue / saturation / brightness of skin only
      if (p.hasSkin) {
        rgbToHsv(c[0].coerceIn(0f, 1.5f), c[1].coerceIn(0f, 1.5f), c[2].coerceIn(0f, 1.5f), hsv)
        val dh = abs(((hsv[0] - 24f + 540f) % 360f) - 180f)
        val w = (1f - smooth(14f, 30f, dh)) * smooth(0.08f, 0.2f, hsv[1]) * (1f - smooth(0.7f, 0.9f, hsv[1])) * smooth(0.1f, 0.25f, hsv[2])
        if (w > 0f) {
          val toward = ((24f - hsv[0] + 540f) % 360f) - 180f
          val h = hsv[0] + (toward * p.skinUniform * 0.8f + p.skinHue * 12f) * w
          val sat = hsv[1] * (1f + (p.skinSat - p.skinUniform * 0.15f) * w)
          hsvToRgb(h, sat.coerceIn(0f, 1f), hsv[2] * (1f + p.skinLum * 0.25f * w), c)
        }
      }

      // 8. split toning
      if (p.shSat > 0f || p.hiSat > 0f) {
        val y = luma(c[0], c[1], c[2])
        val hiW = smooth(0.35f + p.balance * 0.25f, 0.9f, y); val shW = 1f - smooth(0.1f, 0.6f + p.balance * 0.25f, y)
        for (i in 0..2) c[i] += (shTint[i] - 0.5f) * p.shSat * 0.18f * shW + (hiTint[i] - 0.5f) * p.hiSat * 0.18f * hiW
      }

      // 9. saturation / vibrance
      if (p.saturation != 0f || p.vibrance != 0f) {
        val y = luma(c[0], c[1], c[2])
        val mx = max(c[0], max(c[1], c[2])); val mn = min(c[0], min(c[1], c[2]))
        val sat = if (mx > 1e-5f) (mx - mn) / mx else 0f
        val k = satK * (1f + p.vibrance * (1f - sat) * 0.8f)
        for (i in 0..2) c[i] = y + (c[i] - y) * max(0f, k)
      }

      // 9b. Technicolor 3-strip (dye-separation look) and subtractive film saturation
      if (p.technicolor > 0f) {
        val r = c[0]; val g = c[1]; val b = c[2]
        val tr = r - (g + b) * 0.25f + 0.08f; val tg = g - (r + b) * 0.25f + 0.08f; val tb = b - (r + g) * 0.25f + 0.08f
        val k = p.technicolor
        c[0] = r + (tr * 1.18f - r) * k; c[1] = g + (tg * 1.12f - g) * k; c[2] = b + (tb * 1.2f - b) * k
      }
      if (p.filmSat != 0f) {
        val y = luma(c[0], c[1], c[2])
        val mx = max(c[0], max(c[1], c[2])); val mn = min(c[0], min(c[1], c[2]))
        val sat = if (mx > 1e-5f) (mx - mn) / mx else 0f
        val k = 1f + p.filmSat
        for (i in 0..2) c[i] = (y + (c[i] - y) * k) * (1f - p.filmSat.coerceAtLeast(0f) * sat * 0.25f)
      }

      // 9c. DIR couplers: each dye layer holds back the others → richer, cleaner separated colour, a bit more edge
      if (p.dir > 0f) {
        val r = c[0]; val g = c[1]; val b = c[2]
        c[0] = r + p.dir * 0.22f * (r - (g + b) * 0.5f); c[1] = g + p.dir * 0.22f * (g - (r + b) * 0.5f); c[2] = b + p.dir * 0.22f * (b - (r + g) * 0.5f)
      }

      // 9e. channel mixer
      p.mixer?.let { m ->
        val r = c[0]; val g = c[1]; val b = c[2]
        c[0] = m[0] * r + m[1] * g + m[2] * b; c[1] = m[3] * r + m[4] * g + m[5] * b; c[2] = m[6] * r + m[7] * g + m[8] * b
        if (p.mixerMono) { val y = c[0]; c[1] = y; c[2] = y }
        else if (p.mixerKeepLuma) {
          val y0 = luma(r, g, b); val y1 = luma(c[0], c[1], c[2])
          if (y1 > 1e-4f) { val k = (y0 / y1).coerceIn(0f, 4f); for (i in 0..2) c[i] *= k }
        }
      }

      // 9f. six-vertex colour mix: tetrahedral interpolation through the moved cube corners (identity when unmoved)
      p.tetra?.let { v ->
        val r = c[0]; val g = c[1]; val b = c[2]
        // order the channels: the largest picks the primary corner, the largest two the secondary corner
        val (pi, si, hi, mid, lo) = when {
          r >= g && g >= b -> Tet(0, 5, r, g, b)   // R, Y
          r >= b && b >= g -> Tet(0, 4, r, b, g)   // R, M
          g >= r && r >= b -> Tet(1, 5, g, r, b)   // G, Y
          g >= b && b >= r -> Tet(1, 3, g, b, r)   // G, C
          b >= r && r >= g -> Tet(2, 4, b, r, g)   // B, M
          else -> Tet(2, 3, b, g, r)               // B, C
        }
        for (k in 0..2) c[k] = (hi - mid) * v[pi][k] + (mid - lo) * v[si][k] + lo
      }

      // 9g. film density: saturated colours get darker and deeper (negative: lighter)
      if (p.density != 0f) {
        val mx = max(c[0], max(c[1], c[2])); val mn = min(c[0], min(c[1], c[2]))
        val sat = if (mx > 1e-5f) (mx - mn) / mx else 0f
        val k = 1f - p.density * sat * 0.35f
        for (i in 0..2) c[i] *= k
      }

      // 9h. bleach bypass: a black-and-white layer laid over the colour (overlay) → low saturation, hard contrast
      if (p.bleach > 0f) {
        val y = luma(c[0], c[1], c[2]).coerceIn(0f, 1f)
        for (i in 0..2) {
          val x = c[i].coerceIn(0f, 1f)
          val o = if (y < 0.5f) 2f * x * y else 1f - 2f * (1f - x) * (1f - y)
          // contrast: how much of the hard silver layer; desaturation: how much colour the silver takes away
          val oc = x + (o - x) * p.bleachCon
          c[i] += (oc - c[i]) * p.bleach
        }
        val y2 = luma(c[0], c[1], c[2])
        val ks = 1f - p.bleach * p.bleachSat * 0.8f
        for (i in 0..2) c[i] = y2 + (c[i] - y2) * ks
      }

      // 9i. foliage: greens and yellow-greens only (hue about 60–170°)
      if (p.folHue != 0f || p.folSat != 0f || p.folLum != 0f) {
        val mx = max(c[0], max(c[1], c[2])); val mn = min(c[0], min(c[1], c[2]))
        if (mx - mn > 1e-4f) {
          val d = mx - mn
          var h = when (mx) { c[0] -> 60f * (((c[1] - c[2]) / d) % 6f); c[1] -> 60f * ((c[2] - c[0]) / d + 2f); else -> 60f * ((c[0] - c[1]) / d + 4f) }
          if (h < 0f) h += 360f
          val w = smooth(45f, 75f, h) * (1f - smooth(150f, 185f, h)) * smooth(0.04f, 0.2f, d / max(mx, 1e-5f))
          if (w > 0f) {
            val y = luma(c[0], c[1], c[2])
            // hue: rotate around the grey axis (positive → towards yellow / olive, negative → towards teal)
            val ang = Math.toRadians((-p.folHue * 30f * w).toDouble())
            val cs = cos(ang).toFloat(); val sn = sin(ang).toFloat()
            val u = c[0] - y; val vv = c[2] - y
            val ru = u * cs - vv * sn; val rv = u * sn + vv * cs
            val nr = y + ru; val nb = y + rv; val ng = (y - 0.2126f * nr - 0.0722f * nb) / 0.7152f
            val k = 1f + p.folSat * w
            val l = 1f + p.folLum * 0.4f * w
            c[0] = (y + (nr - y) * k) * l; c[1] = (y + (ng - y) * k) * l; c[2] = (y + (nb - y) * k) * l
          }
        }
      }

      // 9d. print simulation: paper black level / contrast, paper tint, highlight roll-off
      if (p.print != null) {
        val (black, con) = when (p.paper) { "matte" -> 0.06f to 0.86f; "glossy" -> 0f to 1.12f; else -> 0.025f to 1f }
        val y0 = luma(c[0], c[1], c[2])
        for (i in 0..2) {
          var x = 0.45f + (c[i] - 0.45f) * con
          val ro = 0.65f + (1f - p.rolloff) * 0.3f
          if (x > ro) x = ro + (1f - ro) * (1f - exp(-(x - ro) / (1f - ro)))
          c[i] = black + x * (1f - black)
        }
        val hw = smooth(0.4f, 1f, y0)
        c[0] += p.paperTint * 0.04f * hw; c[2] -= p.paperTint * 0.04f * hw; c[1] += abs(p.paperTint) * 0.005f * hw
      }

      // 10. fade (lifted blacks, softened whites)
      if (p.fade > 0f) for (i in 0..2) c[i] = c[i] * (1f - p.fade * 0.18f) + p.fade * 0.09f

      if (p3OutToSrgb) {
        for (k in 0..2) c[k] = srgbDecode(c[k].coerceIn(0f, 1f))
        apply3(M_P3_TO_709, c)
        for (k in 0..2) c[k] = srgbEncode(c[k].coerceIn(0f, 1f))
      }
      val o = 3 * (ri + n * (gi + n * bi))
      out[o] = c[0].coerceIn(0f, 1f); out[o + 1] = c[1].coerceIn(0f, 1f); out[o + 2] = c[2].coerceIn(0f, 1f)
    }
    return out
  }

  /** Bakes a grade JSON string (as sent from JS). See [bake] for `display`. */
  fun bakeJson(ctx: android.content.Context, json: String, n: Int = N, display: Boolean = true): FloatArray {
    val p = Params(runCatching { JSONObject(json) }.getOrElse { JSONObject() })
    val loader = { id: String -> LutLibrary.load(ctx, id) }
    return bake(p, lookFrom(p, loader), n, look2From(p, loader), display)
  }

  // Linear-light primaries conversions (D65), row-major.
  private val ID3 = floatArrayOf(1f, 0f, 0f, 0f, 1f, 0f, 0f, 0f, 1f)
  private val M709_TO_P3 = floatArrayOf(0.8225f, 0.1774f, 0f, 0.0332f, 0.9669f, 0f, 0.0171f, 0.0724f, 0.9108f)
  private val M_P3_TO_709 = floatArrayOf(1.2249f, -0.2247f, 0f, -0.0420f, 1.0419f, 0f, -0.0197f, -0.0786f, 1.0979f)
  private fun mul3(a: FloatArray, b: FloatArray) = FloatArray(9) { i -> val r = i / 3; val c = i % 3; a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c] }
  private fun apply3(m: FloatArray, c: FloatArray) {
    val r = m[0] * c[0] + m[1] * c[1] + m[2] * c[2]; val g = m[3] * c[0] + m[4] * c[1] + m[5] * c[2]; val b = m[6] * c[0] + m[7] * c[1] + m[8] * c[2]
    c[0] = r; c[1] = g; c[2] = b
  }

  private fun mixf(a: Float, b: Float, t: Float) = a + (b - a) * t

  /** RGB float table (r fastest) → ARGB ints indexed [r][g][b] (b fastest), as Grading/Media3 expect. */
  fun toArgb(rgb: FloatArray, n: Int = N): IntArray {
    val out = IntArray(n * n * n)
    for (b in 0 until n) for (g in 0 until n) for (r in 0 until n) {
      val i = 3 * (r + n * (g + n * b))
      val ri = (rgb[i] * 255f + 0.5f).toInt().coerceIn(0, 255)
      val gi = (rgb[i + 1] * 255f + 0.5f).toInt().coerceIn(0, 255)
      val bi = (rgb[i + 2] * 255f + 0.5f).toInt().coerceIn(0, 255)
      out[b + n * (g + n * r)] = (0xff shl 24) or (ri shl 16) or (gi shl 8) or bi
    }
    return out
  }

  /** Writes a standard Adobe/Resolve .cube (r fastest). */
  fun toCubeText(rgb: FloatArray, n: Int, title: String): String {
    val sb = StringBuilder(n * n * n * 26 + 200)
    sb.append("# Created with CineCraft Pro LUT Studio\n")
    sb.append("TITLE \"").append(title.replace("\"", "")).append("\"\n")
    sb.append("LUT_3D_SIZE ").append(n).append('\n')
    sb.append("DOMAIN_MIN 0.0 0.0 0.0\nDOMAIN_MAX 1.0 1.0 1.0\n")
    for (i in 0 until n * n * n) {
      sb.append(String.format(java.util.Locale.US, "%.6f %.6f %.6f\n", rgb[3 * i], rgb[3 * i + 1], rgb[3 * i + 2]))
    }
    return sb.toString()
  }
}

/** A parsed 3D LUT: RGB floats, r fastest (the .cube order). */
class StudioLut(val size: Int, val data: FloatArray, val title: String)
