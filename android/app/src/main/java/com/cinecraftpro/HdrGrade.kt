package com.cinecraftpro

import android.content.Context
import android.opengl.GLES20
import androidx.media3.common.VideoFrameProcessingException
import androidx.media3.common.util.GlProgram
import androidx.media3.common.util.GlUtil
import androidx.media3.common.util.Size
import androidx.media3.common.util.UnstableApi
import androidx.media3.effect.BaseGlShaderProgram
import androidx.media3.effect.GlEffect
import androidx.media3.effect.GlShaderProgram

/**
 * HDR support for Studio video export.
 *
 * In HDR mode Media3 hands effects optical-linear BT.2020 light, normalised so 1.0 = HLG peak (1000 nits).
 * Our grade (the baked 3D LUT and the effects shader) is built for display-referred Rec.709 signals, so
 * HDR frames are wrapped: linear BT.2020 → BT.709 primaries → HLG OETF (a 0..1 signal whose lower part
 * behaves like gamma) → grade → inverse HLG → BT.2020. The output stays 10-bit HDR with its highlight range.
 * Limitation: colours outside the BT.709 gamut are clipped to it while grading.
 */
object HdrGl {
  /** GLSL helpers (ES 1.00 compatible). hdrEnc / hdrDec convert between Media3's linear HDR and our signal. */
  const val CODEC = """
    const mat3 M2020_TO_709 = mat3(1.6605, -0.1246, -0.0182, -0.5876, 1.1329, -0.1006, -0.0728, -0.0083, 1.1187);
    const mat3 M709_TO_2020 = mat3(0.6274, 0.0691, 0.0164, 0.3293, 0.9195, 0.0880, 0.0433, 0.0114, 0.8956);
    float hlgO(float l){
      l = max(l, 0.0);
      return l <= 1.0 / 12.0 ? sqrt(3.0 * l) : 0.17883277 * log(12.0 * l - 0.28466892) + 0.55991073;
    }
    float hlgI(float e){
      e = max(e, 0.0);
      return e <= 0.5 ? e * e / 3.0 : (exp((e - 0.55991073) / 0.17883277) + 0.28466892) / 12.0;
    }
    vec3 hdrEnc(vec3 lin2020){ vec3 c = max(M2020_TO_709 * lin2020, 0.0); return vec3(hlgO(c.r), hlgO(c.g), hlgO(c.b)); }
    vec3 hdrDec(vec3 sig){ vec3 c = clamp(sig, 0.0, 1.0); return M709_TO_2020 * vec3(hlgI(c.r), hlgI(c.g), hlgI(c.b)); }
  """

  /** Uploads an ARGB LUT (index b + n·(g + n·r)) as an (n·n) × n RGBA texture: x = r·n + b, y = g. */
  fun uploadLut(tex: Int, lut: IntArray, n: Int) {
    GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, tex)
    GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_MIN_FILTER, GLES20.GL_LINEAR)
    GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_MAG_FILTER, GLES20.GL_LINEAR)
    GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_WRAP_S, GLES20.GL_CLAMP_TO_EDGE)
    GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_WRAP_T, GLES20.GL_CLAMP_TO_EDGE)
    val w = n * n
    val buf = java.nio.ByteBuffer.allocateDirect(w * n * 4)
    for (g in 0 until n) for (r in 0 until n) for (b in 0 until n) {
      val p = lut[b + n * (g + n * r)]
      buf.put(((p shr 16) and 0xff).toByte()); buf.put(((p shr 8) and 0xff).toByte()); buf.put((p and 0xff).toByte()); buf.put(0xff.toByte())
    }
    buf.position(0)
    GLES20.glPixelStorei(GLES20.GL_UNPACK_ALIGNMENT, 1)
    GLES20.glTexImage2D(GLES20.GL_TEXTURE_2D, 0, GLES20.GL_RGBA, w, n, 0, GLES20.GL_RGBA, GLES20.GL_UNSIGNED_BYTE, buf)
  }
}

/** The colour LUT as a Media3 effect that also works on 10-bit HDR frames (Media3's own LUT effect is SDR-only). */
@androidx.annotation.OptIn(markerClass = [UnstableApi::class])
class HdrGradeEffect(private val lut: IntArray, private val n: Int = Grading.LUT_SIZE) : GlEffect {
  override fun toGlShaderProgram(context: Context, useHdr: Boolean): GlShaderProgram = Program(lut, n, useHdr)

  private class Program(private val lut: IntArray, private val n: Int, private val hdr: Boolean) : BaseGlShaderProgram(hdr, 1) {
    private val program: GlProgram
    private val lutTex = IntArray(1)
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
        uniform sampler2D uLut;
        uniform float uHdr;
        const float N = ${n}.0;
        ${HdrGl.CODEC}
        vec3 lutAt(vec3 c){
          c = clamp(c, 0.0, 1.0) * (N - 1.0);
          float r0 = floor(c.r); float r1 = min(r0 + 1.0, N - 1.0); float f = c.r - r0;
          float y = (c.g + 0.5) / N;
          vec3 a = texture2D(uLut, vec2((r0 * N + c.b + 0.5) / (N * N), y)).rgb;
          vec3 b = texture2D(uLut, vec2((r1 * N + c.b + 0.5) / (N * N), y)).rgb;
          return mix(a, b, f);
        }
        void main(){
          vec3 c = texture2D(uTex, vUv).rgb;
          gl_FragColor = vec4(uHdr > 0.5 ? hdrDec(lutAt(hdrEnc(c))) : lutAt(c), 1.0);
        }
      """
      try {
        program = GlProgram(vs, fs)
        program.setBufferAttribute("aFramePosition", GlUtil.getNormalizedCoordinateBounds(), GlUtil.HOMOGENEOUS_COORDINATE_VECTOR_SIZE)
      } catch (e: GlUtil.GlException) { throw VideoFrameProcessingException(e) }
    }
    override fun configure(inputWidth: Int, inputHeight: Int): Size = Size(inputWidth, inputHeight)
    override fun drawFrame(inputTexId: Int, presentationTimeUs: Long) {
      try {
        program.use()
        if (lutTex[0] == 0) { GLES20.glGenTextures(1, lutTex, 0); HdrGl.uploadLut(lutTex[0], lut, n) }
        program.setSamplerTexIdUniform("uTex", inputTexId, 0)
        program.setSamplerTexIdUniform("uLut", lutTex[0], 1)
        program.setFloatUniform("uHdr", if (hdr) 1f else 0f)
        program.bindAttributesAndUniforms()
        GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP, 0, 4)
      } catch (e: GlUtil.GlException) { throw VideoFrameProcessingException(e, presentationTimeUs) }
    }
    override fun release() {
      super.release()
      if (lutTex[0] != 0) GLES20.glDeleteTextures(1, lutTex, 0)
      try { program.delete() } catch (e: GlUtil.GlException) { throw VideoFrameProcessingException(e) }
    }
  }
}
