package com.cinecraftpro

import android.content.Context
import android.graphics.Bitmap
import android.opengl.GLES20
import androidx.media3.common.VideoFrameProcessingException
import androidx.media3.common.util.GlProgram
import androidx.media3.common.util.GlUtil
import androidx.media3.common.util.Size
import androidx.media3.common.util.UnstableApi
import androidx.media3.effect.BaseGlShaderProgram
import androidx.media3.effect.GlEffect
import androidx.media3.effect.GlShaderProgram
import org.json.JSONObject
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * LUT Studio effects that depend on position in the frame (so they cannot live in the colour LUT):
 * masks (linear / radial / luminance, each with its own exposure, saturation, temperature, contrast),
 * lens distortion, chromatic aberration, halation, bloom, glow, softness (diffusion), VHS, vignette and film grain.
 * One set of formulas, implemented three times so all outputs match: the live GPU preview
 * (StudioView), video export (Media3 effect below) and photo export (CPU, below).
 *
 * Mask coordinates from JS: x, y in 0..1 with y DOWN (screen). The GPU paths get y flipped.
 */
class FxParams(j: JSONObject?) {
  val vignette = f(j, "vignette"); val grain = f(j, "grain"); val grainSize = f(j, "grainSize", 1f).coerceIn(0.3f, 3f)
  val halation = f(j, "halation"); val bloom = f(j, "bloom"); val ca = f(j, "ca"); val distort = f(j, "distort")
  /** Emulsion grain: 0 = even digital noise, 1 = film-like clumps that sit in the shadows and mids. Colour = per-dye-layer grain. */
  val grainRough = f(j, "grainRough").coerceIn(0f, 1f); val grainColor = f(j, "grainColor").coerceIn(0f, 1f)
  /** Black mist (diffusion filter), skin smoothing, tape damage, TV signal: 0..1. */
  val mist = f(j, "mist").coerceIn(0f, 1f); val skin = f(j, "skinSmooth").coerceIn(0f, 1f)
  val tape = f(j, "tape").coerceIn(0f, 1f); val tv = f(j, "tv").coerceIn(0f, 1f)
  /** Stabilisation: id of the analysed camera path (see [Stabilizer]) and strength 0..1. */
  val stab: Stabilizer.Path? = j?.optString("stabId")?.takeIf { it.isNotEmpty() && (j.optDouble("stab", 0.0) > 0.0) }?.let { Stabilizer.load(it) }
  val stabStrength = f(j, "stab").coerceIn(0f, 1f)
  /** Crop / straighten / perspective / desqueeze. Photos apply it up front ([Geometry.applyBitmap]); GPU paths in [FX]. */
  val geo: Geometry? = Geometry.from(j?.optJSONObject("geo"))
  /** Details: sharpening (fine edges) and clarity (local contrast, negative softens). Gate weave: film wobble (video). */
  /** Structure: fine local contrast (texture), between sharpen and clarity. */
  val structure = f(j, "structure").coerceIn(-1f, 1f)
  /** Vignette shape: midpoint (size), feather (softness), roundness (0 = circle, 1 = follows the frame). */
  val vigMid = f(j, "vigMid", 0.5f).coerceIn(0f, 1f); val vigFeather = f(j, "vigFeather", 0.5f).coerceIn(0.02f, 1f); val vigRound = f(j, "vigRound").coerceIn(0f, 1f)
  /** Halation / bloom spread (× default radius) and source threshold (0..1, 0.5 = default). */
  val halSize = f(j, "halSize", 1f).coerceIn(0.3f, 3f); val halThresh = f(j, "halThresh", 0.5f).coerceIn(0f, 1f)
  val bloomSize = f(j, "bloomSize", 1f).coerceIn(0.3f, 3f); val bloomThresh = f(j, "bloomThresh", 0.5f).coerceIn(0f, 1f)
  /** Gate weave speed (0..1, 0.5 = default) and frame jitter (vertical hop between frames). */
  val weaveSpeed = f(j, "weaveSpeed", 0.5f).coerceIn(0f, 1f); val jitter = f(j, "jitter").coerceIn(0f, 1f)
  /** CRT screen: amount, screen curvature, scanline strength and scanline count (0..1 → 180..720 lines). */
  val crt = f(j, "crt").coerceIn(0f, 1f); val crtCurve = f(j, "crtCurve", 0.5f).coerceIn(0f, 1f)
  val crtScan = f(j, "crtScan", 0.5f).coerceIn(0f, 1f); val crtLines = f(j, "crtLines", 0.5f).coerceIn(0f, 1f)
  val sharpen = f(j, "sharpen").coerceIn(0f, 1f); val clarity = f(j, "clarity").coerceIn(-1f, 1f); val weave = f(j, "weave").coerceIn(0f, 1f)
  /** Cinematic frame: black bars to this width:height (0 = off). */
  val frame = f(j, "frame").coerceIn(0f, 4f)
  val glow = f(j, "glow").coerceIn(0f, 1f); val soft = f(j, "soft").coerceIn(0f, 1f); val vhs = f(j, "vhs").coerceIn(0f, 1f)
  val masks: List<MaskDef> = run {
    val a = j?.optJSONArray("masks")
    (0 until minOf(MAX_MASKS, a?.length() ?: 0)).mapNotNull { i -> a?.optJSONObject(i)?.let { MaskDef(it) } }
  }
  val showMask = j?.optInt("showMask", -1) ?: -1
  val any get() = vignette != 0f || grain > 0f || halation > 0f || bloom > 0f || ca > 0f || distort != 0f ||
    sharpen > 0f || clarity != 0f || structure != 0f || crt > 0f || jitter > 0f || weave > 0f || frame > 0f ||
    glow > 0f || soft > 0f || vhs > 0f || mist > 0f || skin > 0f || tape > 0f || tv > 0f || stab != null || geo != null || masks.any { it.active }

  /** A desktop-style mask: shape/brush/subject components (rasterised), refined by a luma or colour range. */
  class MaskDef(m: JSONObject) {
    val comps: org.json.JSONArray = m.optJSONArray("comps") ?: org.json.JSONArray()
    val key: String = comps.toString()
    private val frameKinds = setOf("subject", "background", "sky")
    /** Uses the picture itself (AI person, background or sky). */
    val needsSubject = (0 until comps.length()).any { comps.optJSONObject(it)?.optString("kind") in frameKinds }
    val subjectFrameMs = (0 until comps.length()).mapNotNull { comps.optJSONObject(it) }.firstOrNull { it.optString("kind") in frameKinds }?.optLong("frameMs", 0L) ?: 0L
    private val r = m.optJSONObject("range")
    val rangeType = when (r?.optString("type")) { "luma" -> 1f; "color" -> 2f; else -> 0f }
    val range = floatArrayOf(rangeType,
      if (rangeType == 2f) f(r, "hue", 30f) else f(r, "lo", 0.6f),
      if (rangeType == 2f) f(r, "width", 25f) else f(r, "hi", 1f),
      f(r, "feather", 0.08f))
    val invert = m.optBoolean("invert", false)
    val adjA = floatArrayOf(f(m, "exposure"), f(m, "contrast"), f(m, "highlights"), f(m, "shadows"))
    val adjB = floatArrayOf(f(m, "saturation"), f(m, "temperature"), f(m, "tint"), f(m, "sharp"))
    val enabled = m.optBoolean("enabled", true)
    /** Motion tracking: [ms, dx, dy] keyframes (image fractions, y down) that move the mask with the subject. */
    val track: FloatArray = m.optJSONArray("track")?.let { a -> FloatArray(a.length()) { a.optDouble(it, 0.0).toFloat() } } ?: FloatArray(0)
    fun offsetAt(ms: Float): FloatArray {
      val n = track.size / 3
      if (n == 0) return floatArrayOf(0f, 0f)
      if (ms <= track[0]) return floatArrayOf(track[1], track[2])
      for (i in 1 until n) if (ms <= track[i * 3]) {
        val t0 = track[(i - 1) * 3]; val t1 = track[i * 3]; val k = if (t1 > t0) (ms - t0) / (t1 - t0) else 0f
        return floatArrayOf(track[(i - 1) * 3 + 1] + (track[i * 3 + 1] - track[(i - 1) * 3 + 1]) * k, track[(i - 1) * 3 + 2] + (track[i * 3 + 2] - track[(i - 1) * 3 + 2]) * k)
      }
      return floatArrayOf(track[(n - 1) * 3 + 1], track[(n - 1) * 3 + 2])
    }
    val active get() = enabled && comps.length() > 0 && (adjA.any { it != 0f } || adjB.any { it != 0f })
  }

  /** Uniform values for the GLSL below (mask textures are bound by the caller as uMk0..uMk3). */
  /** [srcAspect]: the source picture's width / height (geometry needs it); [aspect]: the output's. */
  fun uniforms(aspect: Float, timeMs: Float = 0f, srcAspect: Float = aspect, withGeo: Boolean = true): Map<String, FloatArray> {
    val u = HashMap<String, FloatArray>()
    val g = if (withGeo) geo else null
    if (g != null) {
      val m = g.matrix(srcAspect)
      u["uGeoOn"] = floatArrayOf(1f); u["uGeoA"] = floatArrayOf(m[0], m[1], m[2], m[3]); u["uGeoB"] = floatArrayOf(m[4], m[5], m[6], m[7])
    } else { u["uGeoOn"] = floatArrayOf(0f); u["uGeoA"] = floatArrayOf(1f, 0f, 0f, 0f); u["uGeoB"] = floatArrayOf(1f, 0f, 0f, 0f) }
    u["uMist"] = floatArrayOf(mist); u["uSkin"] = floatArrayOf(skin); u["uTape"] = floatArrayOf(tape); u["uTv"] = floatArrayOf(tv)
    // GPU uv has y up: image-space (y down) offsets flip their y.
    u["uStab"] = stab?.let { s -> val c = s.correctionAt(timeMs, stabStrength); floatArrayOf(c[0], -c[1], -c[2], s.zoom(stabStrength)) } ?: floatArrayOf(0f, 0f, 0f, 1f)
    for (i in 0 until MAX_MASKS) { val o = masks.getOrNull(i)?.offsetAt(timeMs) ?: floatArrayOf(0f, 0f); u["uMk${i}Off"] = floatArrayOf(o[0], -o[1]) }
    u["uCA"] = floatArrayOf(ca); u["uHalation"] = floatArrayOf(halation); u["uBloom"] = floatArrayOf(bloom)
    u["uVignette"] = floatArrayOf(vignette); u["uGrain"] = floatArrayOf(grain); u["uGrainSize"] = floatArrayOf(grainSize)
    u["uGrainRough"] = floatArrayOf(grainRough); u["uGrainColor"] = floatArrayOf(grainColor)
    u["uDistort"] = floatArrayOf(distort); u["uAspect"] = floatArrayOf(aspect)
    u["uGlow"] = floatArrayOf(glow); u["uSoft"] = floatArrayOf(soft); u["uVhs"] = floatArrayOf(vhs)
    u["uStructure"] = floatArrayOf(structure)
    u["uWeaveB"] = floatArrayOf(0.3f + weaveSpeed * 1.4f, jitter)
    u["uCrt"] = floatArrayOf(crt, crtCurve, crtScan, 180f + crtLines * 540f)
    u["uVigB"] = floatArrayOf(vigMid, vigFeather, vigRound, 0f)
    u["uHalB"] = floatArrayOf(halSize, 0.45f + halThresh * 0.5f, bloomSize, 0.35f + bloomThresh * 0.5f)
    u["uSharpen"] = floatArrayOf(sharpen); u["uClarity"] = floatArrayOf(clarity); u["uWeave"] = floatArrayOf(weave); u["uFrame"] = floatArrayOf(frame)
    for (i in 0 until MAX_MASKS) {
      val m = masks.getOrNull(i)
      val on = m != null && m.enabled && m.comps.length() > 0 && (m.active || showMask == i)
      u["uMk${i}On"] = floatArrayOf(if (on) 1f else 0f)
      u["uMk${i}Range"] = m?.range ?: FloatArray(4)
      u["uMk${i}Inv"] = floatArrayOf(if (m?.invert == true) 1f else 0f)
      u["uMk${i}A"] = m?.adjA ?: FloatArray(4)
      u["uMk${i}B"] = m?.adjB ?: FloatArray(4)
    }
    u["uShowMask"] = floatArrayOf(showMask.toFloat())
    return u
  }

  companion object {
    const val MAX_MASKS = 4
    private fun f(j: JSONObject?, k: String, d: Float = 0f) = (j?.optDouble(k, d.toDouble()) ?: d.toDouble()).toFloat()
  }
}

object StudioFxShader {
  /** Uniform declarations (GLSL ES 1.00 / 3.00 compatible). */
  const val DECLS = """
    uniform float uCA; uniform float uHalation; uniform float uBloom; uniform float uVignette; uniform float uGrain;
    uniform float uGrainSize; uniform float uGrainRough; uniform float uGrainColor; uniform float uDistort; uniform float uAspect; uniform float uSeed; uniform float uShowMask;
    uniform float uGlow; uniform float uSoft; uniform float uVhs;
    uniform float uStructure; uniform vec4 uVigB; uniform vec4 uHalB; uniform vec2 uWeaveB; uniform vec4 uCrt;
    uniform float uSharpen; uniform float uClarity; uniform float uWeave; uniform float uFrame;
    uniform float uMist; uniform float uSkin; uniform float uTape; uniform float uTv; uniform vec4 uStab;
    uniform float uGeoOn; uniform vec4 uGeoA; uniform vec4 uGeoB;
    uniform vec2 uMk0Off; uniform vec2 uMk1Off; uniform vec2 uMk2Off; uniform vec2 uMk3Off;
    uniform sampler2D uMk0; uniform sampler2D uMk1; uniform sampler2D uMk2; uniform sampler2D uMk3;
    uniform float uMk0On; uniform vec4 uMk0Range; uniform float uMk0Inv; uniform vec4 uMk0A; uniform vec4 uMk0B;
    uniform float uMk1On; uniform vec4 uMk1Range; uniform float uMk1Inv; uniform vec4 uMk1A; uniform vec4 uMk1B;
    uniform float uMk2On; uniform vec4 uMk2Range; uniform float uMk2Inv; uniform vec4 uMk2A; uniform vec4 uMk2B;
    uniform float uMk3On; uniform vec4 uMk3Range; uniform float uMk3Inv; uniform vec4 uMk3A; uniform vec4 uMk3B;
  """

  /** Shared body. Needs grade(vec3) and srcAt(vec2) defined before it. */
  const val FX = """
    float fxHash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    float fxLuma(vec3 c){ return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
    float fxNoise(vec2 p){
      vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(fxHash(i), fxHash(i + vec2(1.0, 0.0)), f.x), mix(fxHash(i + vec2(0.0, 1.0)), fxHash(i + vec2(1.0, 1.0)), f.x), f.y);
    }
    vec2 fxWarp(vec2 uv){
      if (uDistort == 0.0) return uv;
      vec2 p = (uv - 0.5) * vec2(uAspect, 1.0) / max(uAspect, 1.0);
      float r2 = dot(p, p);
      float k = uDistort * 0.6;
      float s = (1.0 + k * r2) / (1.0 + max(k, 0.0) * 0.5);
      return 0.5 + (uv - 0.5) * s;
    }
    float mkRange(vec4 r, vec3 c){
      if (r.x < 0.5) return 1.0;
      float f = max(r.w, 0.005);
      if (r.x < 1.5) { float l = fxLuma(c); return smoothstep(r.y - f, r.y + f, l) * (1.0 - smoothstep(r.z - f, r.z + f, l)); }
      float mx = max(c.r, max(c.g, c.b)); float mn = min(c.r, min(c.g, c.b)); float d = mx - mn;
      if (d < 0.02) return 0.0;
      float h;
      if (mx == c.r) h = mod((c.g - c.b) / d, 6.0); else if (mx == c.g) h = (c.b - c.r) / d + 2.0; else h = (c.r - c.g) / d + 4.0;
      h *= 60.0;
      float dh = abs(mod(h - r.y + 540.0, 360.0) - 180.0);
      return (1.0 - smoothstep(r.z, r.z + max(f * 200.0, 4.0), dh)) * smoothstep(0.04, 0.14, d / max(mx, 0.001));
    }
    float mkW(sampler2D t, float on, vec4 range, float inv, vec2 uv, vec3 c){
      if (on < 0.5) return 0.0;
      float w = texture2D(t, vec2(uv.x, 1.0 - uv.y)).r * mkRange(range, c);
      return inv > 0.5 ? 1.0 - w : w;
    }
    float fxSkin(vec3 c){
      float mx = max(c.r, max(c.g, c.b)); float mn = min(c.r, min(c.g, c.b)); float d = mx - mn;
      if (d < 0.03 || mx < 0.12 || mx != c.r) return 0.0;
      float h = mod((c.g - c.b) / d, 6.0) * 60.0; float s = d / mx;
      return (1.0 - smoothstep(30.0, 48.0, h)) * smoothstep(0.1, 0.2, s) * (1.0 - smoothstep(0.65, 0.85, s));
    }
    vec3 mkAdj(vec3 c, vec4 a, vec4 b){
      c *= exp2(a.x * 0.6);
      float y = fxLuma(c);
      c += a.z * 0.22 * smoothstep(0.35, 0.95, y) + a.w * 0.22 * (1.0 - smoothstep(0.05, 0.6, y));
      c = (c - 0.435) * (1.0 + a.y * 0.8) + 0.435;
      c = vec3(c.r * (1.0 + b.y * 0.12), c.g * (1.0 - b.z * 0.1), c.b * (1.0 - b.y * 0.12));
      y = fxLuma(c);
      return y + (c - y) * max(0.0, 1.0 + b.x);
    }
    vec3 fxAll(vec2 uvO){
      vec2 uvIn = uvO;
      if (uGeoOn > 0.5) {
        // crop / straighten / perspective: output → source, in y-down picture space
        vec2 p = vec2(uvO.x, 1.0 - uvO.y);
        vec3 h = vec3(uGeoA.x * p.x + uGeoA.y * p.y + uGeoA.z, uGeoA.w * p.x + uGeoB.x * p.y + uGeoB.y, uGeoB.z * p.x + uGeoB.w * p.y + 1.0);
        uvIn = vec2(h.x / h.z, 1.0 - h.y / h.z);
      }
      vec2 uv0 = uvIn;
      if (uStab.w > 1.0) {
        // stabilisation: undo the measured shake (shift + roll), zoomed in so the moving edges stay outside the frame
        vec2 p = (uvIn - 0.5) * vec2(uAspect, 1.0);
        float cs = cos(uStab.z); float sn = sin(uStab.z);
        p = vec2(cs * p.x - sn * p.y, sn * p.x + cs * p.y) / uStab.w;
        uv0 = p / vec2(uAspect, 1.0) + 0.5 + uStab.xy;
      }
      if (uWeave > 0.0 || uWeaveB.y > 0.0) {
        // gate weave: the film frame drifts slightly in the gate (mostly sideways); jitter: the frame hops a little
        // between frames, like a worn projector pull-down. Zoom a touch to hide the edges.
        vec2 wv = vec2(fxNoise(vec2(uSeed * 0.37 * uWeaveB.x, 3.0)) - 0.5, (fxNoise(vec2(uSeed * 0.23 * uWeaveB.x, 7.0)) - 0.5) * 0.6);
        float hop = (fxHash(vec2(uSeed, 11.0)) - 0.5) * step(0.55, fxHash(vec2(uSeed, 5.0)));
        float z = 0.008 * uWeave + 0.01 * uWeaveB.y;
        uv0 = (uv0 - 0.5) * (1.0 - z) + 0.5 + wv * 0.006 * uWeave + vec2(0.0, hop * 0.012 * uWeaveB.y);
      }
      float crtEdge = 1.0;
      if (uCrt.x > 0.0) {
        // CRT: bulging glass. Push the picture outwards from the centre; outside the tube is black, with rounded corners
        vec2 q = uv0 - 0.5;
        float k = uCrt.y * 0.32 * uCrt.x;
        q *= 1.0 + k * dot(q, q) * 4.0;
        q /= 1.0 + k * 0.5;
        uv0 = q + 0.5;
        vec2 e = abs(q) * 2.0;
        float r = 0.06 * uCrt.y;
        vec2 cq = max(e - (1.0 - r), 0.0);
        crtEdge = 1.0 - smoothstep(r - 0.01, r + 0.004, length(cq));
        crtEdge *= step(e.x, 1.0) * step(e.y, 1.0);
      }
      vec2 uv = fxWarp(uv0);
      if (uVhs > 0.0) uv.x += (fxHash(vec2(floor(uv0.y * 240.0), uSeed)) - 0.5) * 0.0025 * uVhs;
      float tear = 0.0;
      if (uTape > 0.0) {
        tear = step(1.0 - uTape * 0.06, fxHash(vec2(floor(uv0.y * 60.0), floor(uSeed * 0.25))));
        uv.x += tear * (fxHash(vec2(uv0.y, uSeed)) - 0.5) * 0.06 * uTape;
      }
      vec3 c = grade(srcAt(uv));
      if (uCA > 0.0) {
        vec2 d = (uv - 0.5) * uCA * 0.012;
        c = vec3(grade(srcAt(uv + d)).r, c.g, grade(srcAt(uv - d)).b);
      }
      if (uSharpen > 0.0 || uClarity != 0.0 || uStructure != 0.0) {
        // details: sharpen = fine unsharp mask (about one pixel), clarity = wider local contrast in the mid-tones
        if (uSharpen > 0.0) {
          vec2 px = vec2(0.0009 / uAspect, 0.0009);
          vec3 n = (grade(srcAt(uv + vec2(px.x, 0.0))) + grade(srcAt(uv - vec2(px.x, 0.0))) +
                    grade(srcAt(uv + vec2(0.0, px.y))) + grade(srcAt(uv - vec2(0.0, px.y)))) * 0.25;
          c += (c - n) * uSharpen * 1.2;
        }
        if (uStructure != 0.0) {
          vec2 r = vec2(0.0035 / uAspect, 0.0035);
          vec3 w = (grade(srcAt(uv + r)) + grade(srcAt(uv - r)) + grade(srcAt(uv + vec2(r.x, -r.y))) + grade(srcAt(uv + vec2(-r.x, r.y)))) * 0.25;
          float y = fxLuma(c);
          c += (c - w) * uStructure * 0.8 * clamp(1.0 - abs(y - 0.5) * 1.4, 0.2, 1.0);
        }
        if (uClarity != 0.0) {
          vec2 r = vec2(0.012 / uAspect, 0.012);
          vec3 w = (grade(srcAt(uv + r)) + grade(srcAt(uv - r)) + grade(srcAt(uv + vec2(r.x, -r.y))) + grade(srcAt(uv + vec2(-r.x, r.y)))) * 0.25;
          float y = fxLuma(c);
          c += (c - w) * uClarity * 0.6 * clamp(1.0 - abs(y - 0.5) * 1.6, 0.15, 1.0);
        }
      }
      vec3 base = c;
      float m0 = mkW(uMk0, uMk0On, uMk0Range, uMk0Inv, uv0 - uMk0Off, base);
      float m1 = mkW(uMk1, uMk1On, uMk1Range, uMk1Inv, uv0 - uMk1Off, base);
      float m2 = mkW(uMk2, uMk2On, uMk2Range, uMk2Inv, uv0 - uMk2Off, base);
      float m3 = mkW(uMk3, uMk3On, uMk3Range, uMk3Inv, uv0 - uMk3Off, base);
      if (m0 > 0.0) c = mix(c, mkAdj(c, uMk0A, uMk0B), m0);
      if (m1 > 0.0) c = mix(c, mkAdj(c, uMk1A, uMk1B), m1);
      if (m2 > 0.0) c = mix(c, mkAdj(c, uMk2A, uMk2B), m2);
      if (m3 > 0.0) c = mix(c, mkAdj(c, uMk3A, uMk3B), m3);
      if (uHalation > 0.0 || uBloom > 0.0) {
        vec3 hal = vec3(0.0); vec3 blo = vec3(0.0);
        for (int i = 0; i < 8; i++) {
          float a = float(i) * 0.785398;
          vec2 dir = vec2(cos(a), sin(a) * uAspect);
          vec3 s1 = grade(srcAt(uv + dir * 0.012 * uHalB.x));
          hal += max(fxLuma(s1) - uHalB.y, 0.0) * vec3(1.0, 0.32, 0.12);
          vec3 s2 = grade(srcAt(uv + dir * 0.03 * uHalB.z));
          blo += max(s2 - uHalB.w, 0.0);
        }
        c += hal / 8.0 * uHalation * 2.5 + blo / 8.0 * uBloom * 1.6;
      }
      if (uGlow > 0.0 || uSoft > 0.0 || uMist > 0.0 || uSkin > 0.0) {
        // One soft blur of the graded frame: glow screens it on top, softness (diffusion) blends towards it.
        vec3 bl = vec3(0.0);
        for (int i = 0; i < 8; i++) {
          float a = float(i) * 0.785398 + 0.39;
          vec2 dir = vec2(cos(a), sin(a) * uAspect);
          bl += grade(srcAt(uv + dir * 0.008)) + grade(srcAt(uv + dir * 0.022));
        }
        bl /= 16.0;
        if (uSkin > 0.0) {
          // skin smoothing: blur only skin-coloured areas, and not across edges (eyes, lips, hair stay sharp)
          float edge = 1.0 - smoothstep(0.04, 0.16, length(c - bl));
          c = mix(c, bl, uSkin * 0.9 * fxSkin(c) * edge);
        }
        if (uMist > 0.0) {
          // black mist: highlights bloom softly into the shadows around them, blacks lift slightly
          c += max(bl - 0.45, 0.0) * uMist * 0.9;
          c = mix(c, c * 0.92 + 0.05, uMist * 0.5);
        }
        if (uSoft > 0.0) c = mix(c, bl, uSoft * 0.55) + uSoft * 0.035 * fxLuma(bl);
        if (uGlow > 0.0) c = 1.0 - (1.0 - c) * (1.0 - bl * bl * uGlow * 0.75);
      }
      if (uVhs > 0.0) {
        // Tape: chroma smeared sideways, soft luma, scanlines.
        vec3 ch = vec3(0.0);
        for (int i = 1; i <= 4; i++) { vec3 t = grade(srcAt(uv + vec2(float(i) * 0.0035, 0.0))); ch += t - fxLuma(t); }
        float y = fxLuma(c);
        c = y + mix(c - y, ch * 0.25 * 1.15, uVhs * 0.85);
        c *= 1.0 - uVhs * 0.14 * (0.5 + 0.5 * sin(uv0.y * 1400.0));
        c = mix(c, c * vec3(1.03, 0.98, 1.04) + 0.02, uVhs * 0.5);
      }
      if (uTape > 0.0) {
        // tape damage: tearing bands, white dropouts, head-switching noise at the bottom
        float nz = fxHash(uv0 * vec2(913.0, 577.0) + uSeed);
        c = mix(c, vec3(nz), tear * 0.55);
        float row = floor(uv0.y * 420.0);
        float drop = step(0.9975, fxHash(vec2(row, uSeed))) * step(fxHash(vec2(floor(uv0.x * 24.0), row + uSeed)), 0.55);
        c = mix(c, vec3(0.95), drop * uTape);
        c = mix(c, vec3(nz * 0.8), (1.0 - smoothstep(0.0, 0.035, uv0.y)) * uTape * 0.8);
      }
      if (uCrt.x > 0.0) {
        // scanlines (darker gaps between lines, brightness-dependent like a real beam), aperture mask, glow
        float line = 0.5 + 0.5 * cos(uv0.y * uCrt.w * 6.28318);
        float beam = mix(1.0, mix(0.55, 1.0, fxLuma(c)), uCrt.z);
        c *= mix(1.0, mix(1.0 - uCrt.z * 0.7, 1.0, line * beam), uCrt.x);
        float px = mod(floor(gl_FragCoord.x), 3.0);
        vec3 pm = px < 0.5 ? vec3(1.12, 0.92, 0.92) : px < 1.5 ? vec3(0.92, 1.12, 0.92) : vec3(0.92, 0.92, 1.12);
        c *= mix(vec3(1.0), pm, uCrt.x * 0.45);
        c *= 1.0 + uCrt.x * 0.12;
        c *= mix(1.0, 1.0 - 0.35 * dot(uv0 - 0.5, uv0 - 0.5) * 4.0, uCrt.x);
        c *= mix(1.0, crtEdge, uCrt.x > 0.0 ? 1.0 : 0.0);
      }
      if (uTv > 0.0) {
        // TV signal: ghost image, RGB phosphor stripes, scanlines, a rolling bar and snow
        vec3 gh = grade(srcAt(uv + vec2(0.007, 0.0)));
        c = mix(c, c * 0.8 + gh * 0.35, uTv * 0.5);
        float px = mod(floor(gl_FragCoord.x), 3.0);
        vec3 pm = px < 0.5 ? vec3(1.15, 0.9, 0.9) : px < 1.5 ? vec3(0.9, 1.15, 0.9) : vec3(0.9, 0.9, 1.15);
        c *= mix(vec3(1.0), pm, uTv * 0.6);
        c *= 1.0 - uTv * 0.18 * (0.5 + 0.5 * sin(gl_FragCoord.y * 3.14159));
        float roll = fract(uv0.y * 0.7 + uSeed * 0.004);
        c *= 1.0 - uTv * 0.15 * smoothstep(0.0, 0.08, roll) * (1.0 - smoothstep(0.08, 0.2, roll));
        c += (fxHash(uv0 * vec2(640.0, 480.0) + uSeed * 1.7) - 0.5) * 0.1 * uTv;
      }
      if (uVignette != 0.0) {
        vec2 pc = (uvO - 0.5) * vec2(uAspect, 1.0) / max(uAspect, 1.0);
        vec2 p = mix(pc, (uvO - 0.5) * 0.9, uVigB.z);
        float m = 0.2 + uVigB.x * 0.48; float fw = uVigB.y * 0.48;
        float v = smoothstep(m - fw, m + fw, length(p));
        c *= 1.0 - uVignette * v * 0.85;
      }
      if (uGrain > 0.0) {
        float cells = 1100.0 / uGrainSize;
        vec2 gp = uvO * vec2(cells, cells / uAspect);
        float fine = fxHash(floor(gp) + uSeed) - 0.5;
        // Emulsion: silver-halide crystals clump, so mix fine grain with a softer, larger noise.
        float clump = fxNoise(gp * 0.35 + uSeed * 3.1) - 0.5;
        float n = mix(fine, fine * 0.55 + clump * 0.9, uGrainRough);
        vec3 cn = vec3(n);
        if (uGrainColor > 0.0) {
          vec3 dye = vec3(n, fxHash(floor(gp) + uSeed + 17.0) - 0.5, fxHash(floor(gp) + uSeed + 41.0) - 0.5);
          cn = mix(cn, dye, uGrainColor);
        }
        float l = fxLuma(c);
        // Digital noise peaks in the mids; film grain is strongest in shadows and mids and fades out in highlights.
        float resp = mix(1.0 - abs(l - 0.5) * 1.2, smoothstep(0.0, 0.18, l) * (1.0 - smoothstep(0.55, 1.0, l)) * 1.15 + 0.1, uGrainRough);
        c += cn * uGrain * 0.18 * resp;
      }
      if (uFrame > 0.0) {
        // cinematic frame: black bars (letterbox, or pillarbox for narrow shapes)
        float a = uFrame / uAspect;
        if (a > 1.0) { if (abs(uvO.y - 0.5) > 0.5 / a) c = vec3(0.0); }
        else if (abs(uvO.x - 0.5) > 0.5 * a) c = vec3(0.0);
      }
      c = clamp(c, 0.0, 1.0);
      if (uShowMask > -0.5) {
        float m = uShowMask < 0.5 ? m0 : uShowMask < 1.5 ? m1 : uShowMask < 2.5 ? m2 : m3;
        c = mix(c * 0.4, vec3(1.0, 0.22, 0.18), m * 0.7);
      }
      return c;
    }
  """

  /** CPU version for photos. `bmp` already has the colour LUT applied. Same maths as [FX]. */
  class Raster(val data: ByteArray, val w: Int, val h: Int)

  fun applyCpu(bmp: Bitmap, fx: FxParams, rasters: List<Raster?> = emptyList(), timeMs: Float = 0f) {
    if (!fx.any) return
    val w = bmp.width; val h = bmp.height; val aspect = w.toFloat() / h
    val src = IntArray(w * h); bmp.getPixels(src, 0, w, 0, 0, w, h)
    val out = IntArray(w * h)
    fun ch(p: Int, s: Int) = ((p shr s) and 0xff) / 255f
    fun at(u: Float, v: Float): Int {
      val x = (u * w).toInt().coerceIn(0, w - 1); val y = (v * h).toInt().coerceIn(0, h - 1); return src[y * w + x]
    }
    fun luma(r: Float, g: Float, b: Float) = 0.2126f * r + 0.7152f * g + 0.0722f * b
    fun smooth(e0: Float, e1: Float, x: Float): Float { val t = ((x - e0) / (e1 - e0)).coerceIn(0f, 1f); return t * t * (3 - 2 * t) }
    val norm = maxOf(aspect, 1f)
    val cosA = FloatArray(8) { cos(it * 0.785398f) }; val sinA = FloatArray(8) { sin(it * 0.785398f) }
    val cosB = FloatArray(8) { cos(it * 0.785398f + 0.39f) }; val sinB = FloatArray(8) { sin(it * 0.785398f + 0.39f) }
    val cells = 1100f / fx.grainSize
    fun hash2(x: Float, y: Float): Float { val v = sin(x * 12.9898f + y * 78.233f) * 43758.5453f; return v - floor(v) }
    fun vnoise(x: Float, y: Float): Float {
      val ix = floor(x); val iy = floor(y); var fx0 = x - ix; var fy0 = y - iy
      fx0 = fx0 * fx0 * (3 - 2 * fx0); fy0 = fy0 * fy0 * (3 - 2 * fy0)
      val a = hash2(ix, iy); val b = hash2(ix + 1, iy); val c = hash2(ix, iy + 1); val d = hash2(ix + 1, iy + 1)
      return (a + (b - a) * fx0) + ((c + (d - c) * fx0) - (a + (b - a) * fx0)) * fy0
    }
    val seed = 0.37f
    val px = FloatArray(3)
    fun range(m: FxParams.MaskDef, r: Float, g: Float, b: Float): Float {
      val rg = m.range
      if (rg[0] < 0.5f) return 1f
      val f = maxOf(rg[3], 0.005f)
      if (rg[0] < 1.5f) { val l = luma(r, g, b); return smooth(rg[1] - f, rg[1] + f, l) * (1f - smooth(rg[2] - f, rg[2] + f, l)) }
      val mx = maxOf(r, maxOf(g, b)); val mn = minOf(r, minOf(g, b)); val d = mx - mn
      if (d < 0.02f) return 0f
      var hh = when (mx) { r -> ((g - b) / d).mod(6f); g -> (b - r) / d + 2f; else -> (r - g) / d + 4f } * 60f
      val dh = abs(((hh - rg[1] + 540f) % 360f) - 180f)
      return (1f - smooth(rg[2], rg[2] + maxOf(f * 200f, 4f), dh)) * smooth(0.04f, 0.14f, d / maxOf(mx, 0.001f))
    }
    fun adj(m: FxParams.MaskDef, c: FloatArray) {
      val a = m.adjA; val b = m.adjB
      val e = Math.pow(2.0, a[0] * 0.6).toFloat()
      for (k in 0..2) c[k] *= e
      var y = luma(c[0], c[1], c[2])
      val d = a[2] * 0.22f * smooth(0.35f, 0.95f, y) + a[3] * 0.22f * (1f - smooth(0.05f, 0.6f, y))
      for (k in 0..2) c[k] = (c[k] + d - 0.435f) * (1f + a[1] * 0.8f) + 0.435f
      c[0] *= 1f + b[1] * 0.12f; c[1] *= 1f - b[2] * 0.1f; c[2] *= 1f - b[1] * 0.12f
      y = luma(c[0], c[1], c[2]); val s = maxOf(0f, 1f + b[0])
      for (k in 0..2) c[k] = y + (c[k] - y) * s
    }
    val tmp = FloatArray(3)
    val stabC = fx.stab?.correctionAt(timeMs, fx.stabStrength); val stabZ = fx.stab?.zoom(fx.stabStrength) ?: 1f
    val mkOff = fx.masks.map { it.offsetAt(timeMs) }
    for (yy in 0 until h) {
      val vRow = (yy + 0.5f) / h
      for (xx in 0 until w) {
        val uo = (xx + 0.5f) / w; val vo = vRow
        var u0 = uo
        var v0 = vRow
        if (stabC != null) {
          val px0 = (u0 - 0.5f) * aspect; val py0 = (v0 - 0.5f)
          val cs = cos(stabC[2]); val sn = sin(stabC[2])
          u0 = (cs * px0 - sn * py0) / stabZ / aspect + 0.5f + stabC[0]; v0 = (sn * px0 + cs * py0) / stabZ + 0.5f + stabC[1]
        }
        var crtEdge = 1f
        if (fx.crt > 0f) {
          var qx = u0 - 0.5f; var qy = v0 - 0.5f
          val k = fx.crtCurve * 0.32f * fx.crt
          val s = (1f + k * (qx * qx + qy * qy) * 4f) / (1f + k * 0.5f)
          qx *= s; qy *= s; u0 = qx + 0.5f; v0 = qy + 0.5f
          val ex = abs(qx) * 2f; val ey = abs(qy) * 2f; val rr = 0.06f * fx.crtCurve
          val cx = maxOf(ex - (1f - rr), 0f); val cy = maxOf(ey - (1f - rr), 0f)
          crtEdge = if (ex > 1f || ey > 1f) 0f else 1f - smooth(rr - 0.01f, rr + 0.004f, sqrt(cx * cx + cy * cy))
        }
        var u = u0; var v = v0
        var tear = 0f
        if (fx.tape > 0f) {
          tear = if (hash2(floor((1f - v0) * 60f), floor(seed * 0.25f)) >= 1f - fx.tape * 0.06f) 1f else 0f
          u += tear * (hash2(1f - v0, seed) - 0.5f) * 0.06f * fx.tape
        }
        if (fx.vhs > 0f) {
          val row = floor((1f - v0) * 240f)
          u += (((sin(row * 12.9898f + seed * 78.233f) * 43758.5453f).let { it - floor(it) }) - 0.5f) * 0.0025f * fx.vhs
        }
        if (fx.distort != 0f) {
          val pxx = (u0 - 0.5f) * aspect / norm; val pyy = (v0 - 0.5f) / norm
          val r2 = pxx * pxx + pyy * pyy; val k = fx.distort * 0.6f
          val s = (1f + k * r2) / (1f + maxOf(k, 0f) * 0.5f)
          u = 0.5f + (u0 - 0.5f) * s; v = 0.5f + (v0 - 0.5f) * s
        }
        val p0 = at(u, v)
        var r = ch(p0, 16); var g = ch(p0, 8); var b = ch(p0, 0)
        if (fx.ca > 0f) {
          val dx = (u - 0.5f) * fx.ca * 0.012f; val dy = (v - 0.5f) * fx.ca * 0.012f
          r = ch(at(u + dx, v + dy), 16); b = ch(at(u - dx, v - dy), 0)
        }
        if (fx.sharpen > 0f) {
          val du = 1f / w; val dv = 1f / h
          val n1 = at(u + du, v); val n2 = at(u - du, v); val n3 = at(u, v + dv); val n4 = at(u, v - dv)
          val k = fx.sharpen * 1.2f
          r += (r - (ch(n1, 16) + ch(n2, 16) + ch(n3, 16) + ch(n4, 16)) * 0.25f) * k
          g += (g - (ch(n1, 8) + ch(n2, 8) + ch(n3, 8) + ch(n4, 8)) * 0.25f) * k
          b += (b - (ch(n1, 0) + ch(n2, 0) + ch(n3, 0) + ch(n4, 0)) * 0.25f) * k
        }
        if (fx.structure != 0f) {
          val ru = 0.0035f / aspect; val rv = 0.0035f
          val n1 = at(u + ru, v + rv); val n2 = at(u - ru, v - rv); val n3 = at(u + ru, v - rv); val n4 = at(u - ru, v + rv)
          val y = luma(r, g, b)
          val k = fx.structure * 0.8f * (1f - abs(y - 0.5f) * 1.4f).coerceIn(0.2f, 1f)
          r += (r - (ch(n1, 16) + ch(n2, 16) + ch(n3, 16) + ch(n4, 16)) * 0.25f) * k
          g += (g - (ch(n1, 8) + ch(n2, 8) + ch(n3, 8) + ch(n4, 8)) * 0.25f) * k
          b += (b - (ch(n1, 0) + ch(n2, 0) + ch(n3, 0) + ch(n4, 0)) * 0.25f) * k
        }
        if (fx.clarity != 0f) {
          val ru = 0.012f / aspect; val rv = 0.012f
          val n1 = at(u + ru, v + rv); val n2 = at(u - ru, v - rv); val n3 = at(u + ru, v - rv); val n4 = at(u - ru, v + rv)
          val y = luma(r, g, b)
          val k = fx.clarity * 0.6f * (1f - abs(y - 0.5f) * 1.6f).coerceIn(0.15f, 1f)
          r += (r - (ch(n1, 16) + ch(n2, 16) + ch(n3, 16) + ch(n4, 16)) * 0.25f) * k
          g += (g - (ch(n1, 8) + ch(n2, 8) + ch(n3, 8) + ch(n4, 8)) * 0.25f) * k
          b += (b - (ch(n1, 0) + ch(n2, 0) + ch(n3, 0) + ch(n4, 0)) * 0.25f) * k
        }
        val br = r; val bg = g; val bb = b
        for ((mi, m) in fx.masks.withIndex()) {
          if (!m.active) continue
          val rs = rasters.getOrNull(mi) ?: continue
          var wgt = MaskRaster.sample(rs.data, rs.w, rs.h, u0 - mkOff[mi][0], v0 - mkOff[mi][1]) * range(m, br, bg, bb)
          if (m.invert) wgt = 1f - wgt
          if (wgt > 0f) { px[0] = r; px[1] = g; px[2] = b; adj(m, px); r += (px[0] - r) * wgt; g += (px[1] - g) * wgt; b += (px[2] - b) * wgt }
        }
        if (fx.halation > 0f || fx.bloom > 0f) {
          var hr = 0f; var hg = 0f; var hb = 0f; var br2 = 0f; var bg2 = 0f; var bb2 = 0f
          for (i in 0 until 8) {
            // GPU uses y-up; sin(a) flips sign but the 8 taps are symmetric, so the sum is identical.
            val hs = 0.012f * fx.halSize; val bs = 0.03f * fx.bloomSize
            val ht = 0.45f + fx.halThresh * 0.5f; val bt = 0.35f + fx.bloomThresh * 0.5f
            val s1 = at(u + cosA[i] * hs, v + sinA[i] * aspect * hs)
            val l = luma(ch(s1, 16), ch(s1, 8), ch(s1, 0)); val m1 = maxOf(l - ht, 0f)
            hr += m1; hg += m1 * 0.32f; hb += m1 * 0.12f
            val s2 = at(u + cosA[i] * bs, v + sinA[i] * aspect * bs)
            br2 += maxOf(ch(s2, 16) - bt, 0f); bg2 += maxOf(ch(s2, 8) - bt, 0f); bb2 += maxOf(ch(s2, 0) - bt, 0f)
          }
          val kh = fx.halation * 2.5f / 8f; val kb = fx.bloom * 1.6f / 8f
          r += hr * kh + br2 * kb; g += hg * kh + bg2 * kb; b += hb * kh + bb2 * kb
        }
        if (fx.glow > 0f || fx.soft > 0f || fx.mist > 0f || fx.skin > 0f) {
          var sr = 0f; var sg = 0f; var sb = 0f
          for (i in 0 until 8) for (rad in floatArrayOf(0.008f, 0.022f)) {
            val p = at(u + cosB[i] * rad, v + sinB[i] * aspect * rad); sr += ch(p, 16); sg += ch(p, 8); sb += ch(p, 0)
          }
          sr /= 16f; sg /= 16f; sb /= 16f
          if (fx.skin > 0f) {
            val mx = maxOf(r, maxOf(g, b)); val mn = minOf(r, minOf(g, b)); val d = mx - mn
            if (d >= 0.03f && mx >= 0.12f && mx == r) {
              val hh = ((g - b) / d).mod(6f) * 60f; val s = d / mx
              val sk = (1f - smooth(30f, 48f, hh)) * smooth(0.1f, 0.2f, s) * (1f - smooth(0.65f, 0.85f, s))
              val dr = r - sr; val dg = g - sg; val db = b - sb
              val edge = 1f - smooth(0.04f, 0.16f, sqrt(dr * dr + dg * dg + db * db))
              val k = fx.skin * 0.9f * sk * edge
              r += (sr - r) * k; g += (sg - g) * k; b += (sb - b) * k
            }
          }
          if (fx.mist > 0f) {
            r += maxOf(sr - 0.45f, 0f) * fx.mist * 0.9f; g += maxOf(sg - 0.45f, 0f) * fx.mist * 0.9f; b += maxOf(sb - 0.45f, 0f) * fx.mist * 0.9f
            val k = fx.mist * 0.5f
            r += (r * 0.92f + 0.05f - r) * k; g += (g * 0.92f + 0.05f - g) * k; b += (b * 0.92f + 0.05f - b) * k
          }
          if (fx.soft > 0f) {
            val k = fx.soft * 0.55f; val lift = fx.soft * 0.035f * luma(sr, sg, sb)
            r += (sr - r) * k + lift; g += (sg - g) * k + lift; b += (sb - b) * k + lift
          }
          if (fx.glow > 0f) {
            val k = fx.glow * 0.75f
            r = 1f - (1f - r) * (1f - sr * sr * k); g = 1f - (1f - g) * (1f - sg * sg * k); b = 1f - (1f - b) * (1f - sb * sb * k)
          }
        }
        if (fx.vhs > 0f) {
          var cr = 0f; var cg = 0f; var cb = 0f
          for (i in 1..4) { val p = at(u + i * 0.0035f, v); val pr = ch(p, 16); val pg = ch(p, 8); val pb = ch(p, 0); val l = luma(pr, pg, pb); cr += pr - l; cg += pg - l; cb += pb - l }
          val k = fx.vhs * 0.85f; val y = luma(r, g, b); val s = 0.25f * 1.15f
          r = y + (r - y) + ((cr * s) - (r - y)) * k; g = y + (g - y) + ((cg * s) - (g - y)) * k; b = y + (b - y) + ((cb * s) - (b - y)) * k
          val line = 1f - fx.vhs * 0.14f * (0.5f + 0.5f * sin((1f - v0) * 1400f))
          r *= line; g *= line; b *= line
          val t = fx.vhs * 0.5f
          r += (r * 1.03f + 0.02f - r) * t; g += (g * 0.98f + 0.02f - g) * t; b += (b * 1.04f + 0.02f - b) * t
        }
        val gy = 1f - v0  // GPU-style y (up), so effects match the shader
        if (fx.tape > 0f) {
          val nz = hash2(u0 * 913f + seed, gy * 577f + seed)
          r += (nz - r) * tear * 0.55f; g += (nz - g) * tear * 0.55f; b += (nz - b) * tear * 0.55f
          val row = floor(gy * 420f)
          val drop = (if (hash2(row, seed) >= 0.9975f) 1f else 0f) * (if (hash2(floor(u0 * 24f), row + seed) <= 0.55f) 1f else 0f) * fx.tape
          r += (0.95f - r) * drop; g += (0.95f - g) * drop; b += (0.95f - b) * drop
          val hk = (1f - smooth(0f, 0.035f, gy)) * fx.tape * 0.8f
          r += (nz * 0.8f - r) * hk; g += (nz * 0.8f - g) * hk; b += (nz * 0.8f - b) * hk
        }
        if (fx.tv > 0f) {
          val gp = at(u + 0.007f, v); val k = fx.tv * 0.5f
          r += (r * 0.8f + ch(gp, 16) * 0.35f - r) * k; g += (g * 0.8f + ch(gp, 8) * 0.35f - g) * k; b += (b * 0.8f + ch(gp, 0) * 0.35f - b) * k
          val pm = when (xx % 3) { 0 -> floatArrayOf(1.15f, 0.9f, 0.9f); 1 -> floatArrayOf(0.9f, 1.15f, 0.9f); else -> floatArrayOf(0.9f, 0.9f, 1.15f) }
          val m6 = fx.tv * 0.6f
          r *= 1f + (pm[0] - 1f) * m6; g *= 1f + (pm[1] - 1f) * m6; b *= 1f + (pm[2] - 1f) * m6
          val sl = 1f - fx.tv * 0.18f * (0.5f + 0.5f * sin((h - yy) * 3.14159f))
          val roll = (gy * 0.7f + seed * 0.004f).let { it - floor(it) }
          val rb = 1f - fx.tv * 0.15f * smooth(0f, 0.08f, roll) * (1f - smooth(0.08f, 0.2f, roll))
          val sn = (hash2(u0 * 640f + seed * 1.7f, gy * 480f + seed * 1.7f) - 0.5f) * 0.1f * fx.tv
          r = r * sl * rb + sn; g = g * sl * rb + sn; b = b * sl * rb + sn
        }
        if (fx.crt > 0f) {
          val lines = 180f + fx.crtLines * 540f
          val line = 0.5f + 0.5f * cos(v0 * lines * 6.28318f)
          val beam = 1f + (0.55f + 0.45f * luma(r, g, b).coerceIn(0f, 1f) - 1f) * fx.crtScan
          val scan = 1f + ((1f - fx.crtScan * 0.7f) + (1f - (1f - fx.crtScan * 0.7f)) * line * beam - 1f) * fx.crt
          val pm = when (xx % 3) { 0 -> floatArrayOf(1.12f, 0.92f, 0.92f); 1 -> floatArrayOf(0.92f, 1.12f, 0.92f); else -> floatArrayOf(0.92f, 0.92f, 1.12f) }
          val m = fx.crt * 0.45f
          val dx = u0 - 0.5f; val dy = v0 - 0.5f
          val k = scan * (1f + fx.crt * 0.12f) * (1f - fx.crt * 0.35f * (dx * dx + dy * dy) * 4f) * crtEdge
          r *= k * (1f + (pm[0] - 1f) * m); g *= k * (1f + (pm[1] - 1f) * m); b *= k * (1f + (pm[2] - 1f) * m)
        }
        if (fx.vignette != 0f) {
          val cxv = (uo - 0.5f) * aspect / norm; val cyv = (vo - 0.5f) / norm
          val pxx = cxv + ((uo - 0.5f) * 0.9f - cxv) * fx.vigRound; val pyy = cyv + ((vo - 0.5f) * 0.9f - cyv) * fx.vigRound
          val len = sqrt(pxx * pxx + pyy * pyy)
          val m = 0.2f + fx.vigMid * 0.48f; val fw = fx.vigFeather * 0.48f
          val k = 1f - fx.vignette * smooth(m - fw, m + fw, len) * 0.85f; r *= k; g *= k; b *= k
        }
        if (fx.grain > 0f) {
          val gpx = uo * cells; val gpy = (1f - vo) * cells / aspect
          val gx = floor(gpx) + seed; val gy = floor(gpy) + seed
          val fine = hash2(gx, gy) - 0.5f
          val clump = vnoise(gpx * 0.35f + seed * 3.1f, gpy * 0.35f + seed * 3.1f) - 0.5f
          val n = fine + (fine * 0.55f + clump * 0.9f - fine) * fx.grainRough
          var nr = n; var ng = n; var nb = n
          if (fx.grainColor > 0f) {
            ng = n + (hash2(gx + 17f, gy + 17f) - 0.5f - n) * fx.grainColor
            nb = n + (hash2(gx + 41f, gy + 41f) - 0.5f - n) * fx.grainColor
          }
          val l = luma(r, g, b)
          val digital = 1f - abs(l - 0.5f) * 1.2f
          val film = smooth(0f, 0.18f, l) * (1f - smooth(0.55f, 1f, l)) * 1.15f + 0.1f
          val k = fx.grain * 0.18f * (digital + (film - digital) * fx.grainRough)
          r += nr * k; g += ng * k; b += nb * k
        }
        if (fx.frame > 0f) {
          val a = fx.frame / aspect
          if ((a > 1f && abs(vo - 0.5f) > 0.5f / a) || (a <= 1f && abs(uo - 0.5f) > 0.5f * a)) { r = 0f; g = 0f; b = 0f }
        }
        tmp[0] = r; tmp[1] = g; tmp[2] = b
        out[yy * w + xx] = (0xff shl 24) or ((tmp[0].coerceIn(0f, 1f) * 255f + 0.5f).toInt() shl 16) or
          ((tmp[1].coerceIn(0f, 1f) * 255f + 0.5f).toInt() shl 8) or (tmp[2].coerceIn(0f, 1f) * 255f + 0.5f).toInt()
      }
    }
    bmp.setPixels(out, 0, w, 0, 0, w, h)
  }
}

/** Media3 effect (video export). Runs after SingleColorLut, so its input is already graded. */
@androidx.annotation.OptIn(markerClass = [UnstableApi::class])
class StudioFxEffect(private val fx: FxParams, private val rasters: List<StudioFxShader.Raster?> = emptyList()) : GlEffect {
  override fun toGlShaderProgram(context: Context, useHdr: Boolean): GlShaderProgram = Program(fx, rasters, useHdr)

  /** In HDR the frame is linear BT.2020; it is wrapped into our signal domain and back (see HdrGl). */
  private class Program(private val fx: FxParams, private val rasters: List<StudioFxShader.Raster?>, private val hdr: Boolean) :
    BaseGlShaderProgram(hdr, 1) {
    private val program: GlProgram
    private var aspect = 1f
    private var srcAspect = 1f
    private val maskTex = IntArray(FxParams.MAX_MASKS)
    init {
      val vs = """
        attribute vec4 aFramePosition;
        varying vec2 vUv;
        void main(){ gl_Position = aFramePosition; vUv = aFramePosition.xy * 0.5 + 0.5; }
      """
      val fs = """
        precision highp float;
        varying vec2 vUv;
        uniform sampler2D uTex;
        ${StudioFxShader.DECLS}
        ${HdrGl.CODEC}
        vec3 srcAt(vec2 uv){ vec3 c = texture2D(uTex, clamp(uv, 0.0, 1.0)).rgb; return ${if (hdr) "hdrEnc(c)" else "c"}; }
        vec3 grade(vec3 c){ return c; }
        ${StudioFxShader.FX}
        void main(){ vec3 c = fxAll(vUv); gl_FragColor = vec4(${if (hdr) "hdrDec(c)" else "c"}, 1.0); }
      """
      try {
        program = GlProgram(vs, fs)
        program.setBufferAttribute("aFramePosition", GlUtil.getNormalizedCoordinateBounds(), GlUtil.HOMOGENEOUS_COORDINATE_VECTOR_SIZE)
      } catch (e: GlUtil.GlException) { throw VideoFrameProcessingException(e) }
    }
    override fun configure(inputWidth: Int, inputHeight: Int): Size {
      srcAspect = inputWidth.toFloat() / maxOf(1, inputHeight)
      val g = fx.geo ?: run { aspect = srcAspect; return Size(inputWidth, inputHeight) }
      // keep the cropped area's pixel density; encoders want even sizes
      val oh = (inputHeight * g.ch).toInt().coerceAtLeast(16)
      var ow = (oh * g.outAspect(srcAspect)).toInt()
      ow -= ow % 2
      aspect = ow.toFloat() / (oh - oh % 2)
      return Size(ow, oh - oh % 2)
    }
    override fun drawFrame(inputTexId: Int, presentationTimeUs: Long) {
      try {
        program.use()
        program.setSamplerTexIdUniform("uTex", inputTexId, 0)
        if (maskTex[0] == 0) {
          GLES20.glGenTextures(FxParams.MAX_MASKS, maskTex, 0)
          for (i in 0 until FxParams.MAX_MASKS) StudioGl.uploadMask(maskTex[i], rasters.getOrNull(i))
        }
        for (i in 0 until FxParams.MAX_MASKS) program.setSamplerTexIdUniform("uMk$i", maskTex[i], 1 + i)
        for ((k, v) in fx.uniforms(aspect, presentationTimeUs / 1000f, srcAspect)) {
          if (k == "uShowMask") program.setFloatUniform(k, -1f)
          else if (v.size == 1) program.setFloatUniform(k, v[0]) else program.setFloatsUniform(k, v)
        }
        program.setFloatUniform("uSeed", ((presentationTimeUs / 33_333L) % 997L).toFloat())
        program.bindAttributesAndUniforms()
        GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP, 0, 4)
      } catch (e: GlUtil.GlException) { throw VideoFrameProcessingException(e, presentationTimeUs) }
    }
    override fun release() {
      super.release()
      if (maskTex[0] != 0) GLES20.glDeleteTextures(FxParams.MAX_MASKS, maskTex, 0)
      try { program.delete() } catch (e: GlUtil.GlException) { throw VideoFrameProcessingException(e) }
    }
  }
}


/** GL helpers shared by preview and export. */
object StudioGl {
  /** Uploads an 8-bit mask raster (or a 1×1 black texel when absent) as a LUMINANCE texture. */
  fun uploadMask(tex: Int, r: StudioFxShader.Raster?) {
    GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, tex)
    GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_MIN_FILTER, GLES20.GL_LINEAR)
    GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_MAG_FILTER, GLES20.GL_LINEAR)
    GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_WRAP_S, GLES20.GL_CLAMP_TO_EDGE)
    GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_WRAP_T, GLES20.GL_CLAMP_TO_EDGE)
    GLES20.glPixelStorei(GLES20.GL_UNPACK_ALIGNMENT, 1)
    val w = r?.w ?: 1; val h = r?.h ?: 1
    val buf = java.nio.ByteBuffer.allocateDirect(w * h)
    if (r != null) buf.put(r.data) else buf.put(0)
    buf.position(0)
    GLES20.glTexImage2D(GLES20.GL_TEXTURE_2D, 0, GLES20.GL_LUMINANCE, w, h, 0, GLES20.GL_LUMINANCE, GLES20.GL_UNSIGNED_BYTE, buf)
  }

  /** Rasterises every mask of a grade at the given size (long side), with an optional person map. */
  fun rasters(fx: FxParams, longSide: Int, aspect: Float, subject: (FxParams.MaskDef) -> MaskRaster.Sources?): List<StudioFxShader.Raster?> {
    val w = if (aspect >= 1f) longSide else (longSide * aspect).toInt().coerceAtLeast(8)
    val h = if (aspect >= 1f) (longSide / aspect).toInt().coerceAtLeast(8) else longSide
    return fx.masks.map { m ->
      if (m.comps.length() == 0) null
      else StudioFxShader.Raster(MaskRaster.render(m.comps, w, h, aspect, if (m.needsSubject) subject(m) else null), w, h)
    }
  }
}
