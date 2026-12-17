package com.cinecraftpro

import android.media.MediaCodecList
import android.media.MediaFormat

/**
 * What the phone's video encoders can really do. The camera may list a size (e.g. 8K) that the encoder
 * cannot record at a given frame rate or bitrate, which makes MediaRecorder fail. Ask here first.
 */
object VideoEncoders {
  const val H264 = MediaFormat.MIMETYPE_VIDEO_AVC
  const val HEVC = MediaFormat.MIMETYPE_VIDEO_HEVC
  private val FPS_STEPS = intArrayOf(240, 120, 60, 50, 48, 30, 25, 24)

  private val encoders by lazy {
    MediaCodecList(MediaCodecList.REGULAR_CODECS).codecInfos.filter { it.isEncoder }
  }

  private fun caps(mime: String) = encoders.mapNotNull { info ->
    if (info.supportedTypes.none { it.equals(mime, true) }) null
    else runCatching { info.getCapabilitiesForType(mime).videoCapabilities }.getOrNull()
  }

  /** True if some encoder can take w×h at fps (either orientation). */
  fun supports(mime: String, w: Int, h: Int, fps: Int): Boolean = caps(mime).any { v ->
    runCatching { v.areSizeAndRateSupported(w, h, fps.toDouble()) || v.areSizeAndRateSupported(h, w, fps.toDouble()) }.getOrDefault(false)
  }

  /** Highest common frame rate an encoder accepts at this size, or 0 if the size cannot be encoded at all. */
  fun maxFps(mime: String, w: Int, h: Int): Int = FPS_STEPS.firstOrNull { supports(mime, w, h, it) } ?: 0

  /** Highest bitrate any encoder of this type accepts at this size (0 = unknown). */
  fun maxBitrate(mime: String, w: Int, h: Int): Int = caps(mime)
    .filter { v -> runCatching { v.isSizeSupported(w, h) || v.isSizeSupported(h, w) }.getOrDefault(false) }
    .maxOfOrNull { it.bitrateRange.upper } ?: 0
}
