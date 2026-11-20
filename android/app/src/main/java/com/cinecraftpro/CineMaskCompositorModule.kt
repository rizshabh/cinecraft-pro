package com.cinecraftpro

import android.util.Base64
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import kotlin.math.roundToInt

class CineMaskCompositorModule(context: ReactApplicationContext) :
  ReactContextBaseJavaModule(context) {
  override fun getName() = "CineMaskCompositor"

  @ReactMethod
  fun compositeRgba(
    baseRgba: String,
    effectRgba: String,
    maskAlpha: String,
    width: Int,
    height: Int,
    effectOpacity: Double,
    promise: Promise
  ) {
    try {
      require(width > 0 && height > 0 && width.toLong() * height.toLong() <= 16_777_216L) {
        "Frame dimensions are outside the supported range."
      }
      val pixels = width * height
      val base = Base64.decode(baseRgba, Base64.DEFAULT)
      val effect = Base64.decode(effectRgba, Base64.DEFAULT)
      val mask = Base64.decode(maskAlpha, Base64.DEFAULT)
      require(base.size == pixels * 4 && effect.size == pixels * 4 && mask.size == pixels) {
        "RGBA and mask buffer lengths do not match frame dimensions."
      }
      val opacity = effectOpacity.coerceIn(0.0, 1.0)
      val output = ByteArray(base.size)
      for (pixel in 0 until pixels) {
        val alpha = (mask[pixel].toInt() and 0xff) / 255.0 * opacity
        val offset = pixel * 4
        for (channel in 0..3) {
          val b = base[offset + channel].toInt() and 0xff
          val e = effect[offset + channel].toInt() and 0xff
          output[offset + channel] = (b * (1.0 - alpha) + e * alpha).roundToInt().coerceIn(0, 255).toByte()
        }
      }
      val result = Arguments.createMap()
      result.putString("rgbaBase64", Base64.encodeToString(output, Base64.NO_WRAP))
      result.putInt("width", width)
      result.putInt("height", height)
      result.putString("backend", "android-cpu")
      promise.resolve(result)
    } catch (error: Throwable) {
      promise.reject("MASK_COMPOSITE_FAILED", error.message, error)
    }
  }

  @ReactMethod
  fun getBackendInfo(promise: Promise) {
    val result = Arguments.createMap()
    result.putString("platform", "android")
    result.putString("backend", "cpu")
    result.putBoolean("gpuAvailable", false)
    result.putString("note", "GPU kernels are supplied as a future backend; this bridge currently uses CPU compositing.")
    promise.resolve(result)
  }
}
