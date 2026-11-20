package com.cinecraftpro

import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaFormat
import android.media.MediaMuxer
import android.util.Base64
import com.facebook.react.bridge.*
import java.io.File
import java.nio.ByteBuffer
import java.util.UUID
import kotlin.math.max
import kotlin.math.min

/**
 * Surface-free MP4 export adapter. RGBA frames are converted to planar YUV420
 * and fed to a hardware/software AVC/HEVC encoder; PCM16 is encoded as AAC.
 * Calls must be made sequentially for a session.
 */
class CineVideoExportModule(private val context: ReactApplicationContext) :
  ReactContextBaseJavaModule(context) {
  override fun getName() = "CineVideoExport"

  private data class Sample(val track: Int, val bytes: ByteArray, val info: MediaCodec.BufferInfo)
  private data class Session(
    val id: String, val file: File, val muxer: MediaMuxer,
    val video: MediaCodec, val audio: MediaCodec,
    var videoTrack: Int = -1, var audioTrack: Int = -1,
    var muxerStarted: Boolean = false, var videoEos: Boolean = false, var audioEos: Boolean = false,
    val pending: MutableList<Sample> = mutableListOf(),
    var videoFrames: Int = 0, var audioSamples: Long = 0,
    val width: Int, val height: Int, val fps: Int, val sampleRate: Int, val channels: Int,
    var lastVideoPtsUs: Long = 0
  )
  private val sessions = mutableMapOf<String, Session>()

  override fun getConstants(): Map<String, Any> = emptyMap()

  @ReactMethod
  fun getCapabilities(promise: Promise) {
    val result = Arguments.createMap()
    val video = Arguments.createArray().apply { pushString("h264"); pushString("hevc") }
    val audio = Arguments.createArray().apply { pushString("aac") }
    result.putString("platform", "android")
    result.putBoolean("available", true)
    result.putArray("videoCodecs", video)
    result.putArray("audioCodecs", audio)
    result.putBoolean("acceptsRgbaFrames", true)
    result.putBoolean("acceptsPcm16Audio", true)
    result.putBoolean("writesMp4", true)
    result.putString("note", "MediaCodec + MediaMuxer adapter; actual codec availability depends on this device.")
    promise.resolve(result)
  }

  @ReactMethod
  fun begin(config: ReadableMap, promise: Promise) {
    var video: MediaCodec? = null
    var audio: MediaCodec? = null
    var muxer: MediaMuxer? = null
    try {
      val width = config.getInt("width")
      val height = config.getInt("height")
      val fps = config.getInt("fps")
      val bitrate = config.getInt("bitrate")
      val codecName = config.getString("codec") ?: "h264"
      require(width in 16..4096 && height in 16..4096 && width % 2 == 0 && height % 2 == 0) { "Video dimensions must be even and between 16 and 4096." }
      require(fps in 1..120 && bitrate in 100_000..200_000_000) { "FPS or bitrate is outside supported limits." }
      val mime = if (codecName == "hevc") MediaFormat.MIMETYPE_VIDEO_HEVC else MediaFormat.MIMETYPE_VIDEO_AVC
      val format = MediaFormat.createVideoFormat(mime, width, height).apply {
        setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatYUV420Flexible)
        setInteger(MediaFormat.KEY_BIT_RATE, bitrate)
        setInteger(MediaFormat.KEY_FRAME_RATE, fps)
        setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 2)
        if (android.os.Build.VERSION.SDK_INT >= 24) {
          setInteger(MediaFormat.KEY_COLOR_STANDARD, MediaFormat.COLOR_STANDARD_BT709)
          setInteger(MediaFormat.KEY_COLOR_TRANSFER, MediaFormat.COLOR_TRANSFER_SDR_VIDEO)
          setInteger(MediaFormat.KEY_COLOR_RANGE, MediaFormat.COLOR_RANGE_LIMITED)
        }
      }
      video = MediaCodec.createEncoderByType(mime)
      video.configure(format, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
      val sampleRate = if (config.hasKey("audioSampleRate")) config.getInt("audioSampleRate") else 48000
      val channels = if (config.hasKey("audioChannels")) config.getInt("audioChannels") else 2
      require(sampleRate in 8000..192000 && channels in 1..2) { "Audio format is unsupported." }
      val audioFormat = MediaFormat.createAudioFormat(MediaFormat.MIMETYPE_AUDIO_AAC, sampleRate, channels).apply {
        setInteger(MediaFormat.KEY_AAC_PROFILE, MediaCodecInfo.CodecProfileLevel.AACObjectLC)
        setInteger(MediaFormat.KEY_BIT_RATE, 192000)
        setInteger(MediaFormat.KEY_MAX_INPUT_SIZE, 16384)
      }
      audio = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_AUDIO_AAC)
      audio.configure(audioFormat, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
      val requested = config.getString("outputUri") ?: ""
      val file = if (requested.startsWith("file://")) File(requested.removePrefix("file://")) else File(requested)
      require(file.isAbsolute) { "outputUri must be an absolute app-writable file path or file:// URI." }
      file.parentFile?.mkdirs()
      if (file.exists()) file.delete()
      muxer = MediaMuxer(file.absolutePath, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
      video.start(); audio.start()
      val id = UUID.randomUUID().toString()
      sessions[id] = Session(id, file, muxer, video, audio, width=width, height=height, fps=fps, sampleRate=sampleRate, channels=channels)
      val result = Arguments.createMap().apply { putString("sessionId", id); putString("outputUri", "file://${file.absolutePath}") }
      promise.resolve(result)
    } catch (e: Throwable) {
      try { video?.stop() } catch (_: Throwable) {}
      try { video?.release() } catch (_: Throwable) {}
      try { audio?.stop() } catch (_: Throwable) {}
      try { audio?.release() } catch (_: Throwable) {}
      try { muxer?.release() } catch (_: Throwable) {}
      promise.reject("VIDEO_EXPORT_BEGIN", e.message, e)
    }
  }

  @ReactMethod
  fun writeRgbaFrame(id:String,rgbaBase64:String,width:Int,height:Int,ptsUs:Double,promise:Promise) {
    try {
      val s=session(id)
      require(width==s.width && height==s.height) { "Frame dimensions must match the configured export size." }
      queueRgbaFrame(s,{Base64.decode(rgbaBase64,Base64.DEFAULT)},ptsUs,promise)
    } catch(e:Throwable) { promise.reject("VIDEO_EXPORT_FRAME",e.message,e) }
  }

  @ReactMethod
  fun writeRgbaFrameHandle(id:String,frameHandle:String,ptsUs:Double,promise:Promise) {
    try {
      val s=session(id)
      queueRgbaFrame(s,{CineNativeFrameRegistry.take(frameHandle)},ptsUs,promise)
    } catch(e:Throwable) { promise.reject("VIDEO_EXPORT_FRAME_HANDLE",e.message,e) }
  }

  private fun queueRgbaFrame(s:Session,bytes:()->ByteArray,ptsUs:Double,promise:Promise) {
    try {
      val width=s.width;val height=s.height
      val index=s.video.dequeueInputBuffer(10_000)
      require(index>=0) { "Video encoder input is back-pressured; retry this frame." }
      val rgba=bytes()
      require(rgba.size==width*height*4) { "RGBA buffer size mismatch." }
      val input=s.video.getInputBuffer(index) ?: error("Video encoder input buffer unavailable.")
      input.clear()
      input.clear()
      val image = s.video.getInputImage(index)
      var queuedSize = 0
      if (image != null) {
        try {
          val planes = image.planes
          val y = planes[0]; val u = planes[1]; val v = planes[2]
          val yBuf = y.buffer; val uBuf = u.buffer; val vBuf = v.buffer
          for (row in 0 until height) for (col in 0 until width) {
            val p = (row * width + col) * 4
            val r = rgba[p].toInt() and 255; val g = rgba[p+1].toInt() and 255; val b = rgba[p+2].toInt() and 255
            val yy = ((66*r + 129*g + 25*b + 128) shr 8) + 16
            yBuf.put(row * y.rowStride + col * y.pixelStride, yy.coerceIn(0,255).toByte())
          }
          for (row in 0 until height step 2) for (col in 0 until width step 2) {
            var rs=0; var gs=0; var bs=0
            for (dy in 0..1) for (dx in 0..1) {
              val p=((row+dy)*width+col+dx)*4
              rs += rgba[p].toInt() and 255; gs += rgba[p+1].toInt() and 255; bs += rgba[p+2].toInt() and 255
            }
            val r=rs/4; val g=gs/4; val b=bs/4
            val uu=((-38*r - 74*g + 112*b + 128) shr 8) + 128
            val vv=((112*r - 94*g - 18*b + 128) shr 8) + 128
            uBuf.put((row/2)*u.rowStride+(col/2)*u.pixelStride, uu.coerceIn(0,255).toByte())
            vBuf.put((row/2)*v.rowStride+(col/2)*v.pixelStride, vv.coerceIn(0,255).toByte())
          }
        } finally { image.close() }
        queuedSize = width * height * 3 / 2
      } else {
        // Fallback packed I420 input for encoders which do not expose Image.
        val ySize=width*height; val required=ySize+ySize/2
        require(input.remaining()>=required) { "Encoder input buffer cannot hold I420 frame." }
        val y=ByteArray(ySize); val u=ByteArray(ySize/4); val v=ByteArray(ySize/4)
        for(row in 0 until height) for(col in 0 until width) {
          val p=(row*width+col)*4; val r=rgba[p].toInt() and 255; val g=rgba[p+1].toInt() and 255; val b=rgba[p+2].toInt() and 255
          y[row*width+col]=(((66*r+129*g+25*b+128) shr 8)+16).coerceIn(0,255).toByte()
        }
        for(row in 0 until height step 2) for(col in 0 until width step 2) {
          val p=(row*width+col)*4; val r=rgba[p].toInt() and 255; val g=rgba[p+1].toInt() and 255; val b=rgba[p+2].toInt() and 255
          val q=(row/2)*(width/2)+col/2
          u[q]=(((-38*r-74*g+112*b+128) shr 8)+128).coerceIn(0,255).toByte()
          v[q]=(((112*r-94*g-18*b+128) shr 8)+128).coerceIn(0,255).toByte()
        }
        input.put(y); input.put(u); input.put(v)
        queuedSize = input.position()
      }
      s.video.queueInputBuffer(index,0,queuedSize,ptsUs.toLong(),0)
      s.videoFrames++
      s.lastVideoPtsUs = ptsUs.toLong()
      drain(s,s.video,false)
      promise.resolve(null)
    } catch(e:Throwable) { promise.reject("VIDEO_EXPORT_FRAME",e.message,e) }
  }

  @ReactMethod
  fun writePcm16Audio(id:String, pcmBase64:String, sampleRate:Int, channels:Int, ptsUs:Double, promise:Promise) {
    try {
      val s=session(id); require(sampleRate == s.sampleRate && channels == s.channels) { "PCM format must match the configured audio track." }
      val bytes=Base64.decode(pcmBase64,Base64.DEFAULT)
      require(bytes.isNotEmpty() && bytes.size%(2*channels)==0) { "PCM16 data must be channel aligned." }
      val index=s.audio.dequeueInputBuffer(10_000); require(index>=0) { "Audio encoder input is back-pressured; retry this packet." }
      val input=s.audio.getInputBuffer(index) ?: error("Audio encoder input buffer unavailable.")
      input.clear(); require(input.remaining()>=bytes.size) { "PCM packet exceeds AAC encoder input capacity." }
      input.put(bytes)
      s.audio.queueInputBuffer(index,0,bytes.size,ptsUs.toLong(),0)
      s.audioSamples += bytes.size/(2*channels)
      drain(s,s.audio,false)
      promise.resolve(null)
    } catch(e:Throwable) { promise.reject("VIDEO_EXPORT_AUDIO",e.message,e) }
  }

  @ReactMethod
  fun finish(id:String,promise:Promise) {
    val s = try { session(id) } catch(e:Throwable) { promise.reject("VIDEO_EXPORT_SESSION",e.message,e); return }
    try {
      var vi=-1; var ai=-1; var eosWait=0
      while((vi<0 || ai<0) && eosWait++<100) { if(vi<0) vi=s.video.dequeueInputBuffer(10_000); if(ai<0) ai=s.audio.dequeueInputBuffer(10_000) }
      require(vi>=0 && ai>=0) { "Could not acquire encoder EOS buffers." }
      s.video.queueInputBuffer(vi,0,0,s.lastVideoPtsUs,MediaCodec.BUFFER_FLAG_END_OF_STREAM)
      s.audio.queueInputBuffer(ai,0,0,if(s.audioSamples>0) (s.audioSamples*1_000_000L/s.sampleRate) else 0L,MediaCodec.BUFFER_FLAG_END_OF_STREAM)
      var attempts=0
      while ((!s.videoEos || !s.audioEos) && attempts++<500) {
        drain(s,s.video,true); drain(s,s.audio,true); Thread.sleep(2)
      }
      require(s.videoEos && s.audioEos) { "Encoder did not finish before timeout." }
      require(s.muxerStarted && s.videoFrames > 0) { "No encoded video track or frames were produced." }
      if(s.muxerStarted) s.muxer.stop()
      val bytes=if(s.file.exists()) s.file.length() else 0L
      val result=Arguments.createMap().apply {
        putString("outputUri","file://${s.file.absolutePath}")
        putDouble("durationMs", if(s.videoFrames>0) s.lastVideoPtsUs/1000.0 + 1000.0/s.fps else 0.0)
        putDouble("bytesWritten",bytes.toDouble())
      }
      release(s); sessions.remove(id); promise.resolve(result)
    } catch(e:Throwable) { abortSession(s); sessions.remove(id); promise.reject("VIDEO_EXPORT_FINISH",e.message,e) }
  }

  @ReactMethod
  fun cancel(id:String,promise:Promise) {
    try { val s=session(id); abortSession(s); sessions.remove(id); promise.resolve(null) }
    catch(e:Throwable) { promise.reject("VIDEO_EXPORT_CANCEL",e.message,e) }
  }

  private fun session(id:String)=sessions[id] ?: throw IllegalStateException("Unknown export session.")
  private fun drain(s:Session,codec:MediaCodec,untilEos:Boolean) {
    val info=MediaCodec.BufferInfo()
    var loops=0
    while(loops++<100) {
      val index=codec.dequeueOutputBuffer(info,if(untilEos) 10_000 else 0)
      when {
        index==MediaCodec.INFO_TRY_AGAIN_LATER -> return
        index==MediaCodec.INFO_OUTPUT_FORMAT_CHANGED -> {
          val track=s.muxer.addTrack(codec.outputFormat)
          if(codec===s.video) s.videoTrack=track else s.audioTrack=track
          if(s.videoTrack>=0 && s.audioTrack>=0 && !s.muxerStarted) {
            s.muxer.start(); s.muxerStarted=true
            s.pending.forEach { writeSample(s,it) }; s.pending.clear()
          }
        }
        index>=0 -> {
          val buffer=codec.getOutputBuffer(index)
          if(info.size>0 && buffer!=null && (info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG)==0) {
            buffer.position(info.offset); buffer.limit(info.offset+info.size)
            val copy=ByteArray(info.size); buffer.get(copy)
            val copyInfo=MediaCodec.BufferInfo().apply { set(0,info.size,info.presentationTimeUs,info.flags) }
            val track=if(codec===s.video) s.videoTrack else s.audioTrack
            val sample=Sample(track,copy,copyInfo)
            if(s.muxerStarted) writeSample(s,sample) else s.pending.add(sample)
          }
          val eos=(info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM)!=0
          codec.releaseOutputBuffer(index,false)
          if(eos) { if(codec===s.video) s.videoEos=true else s.audioEos=true; return }
        }
      }
    }
  }
  private fun writeSample(s:Session,sample:Sample) {
    if(sample.track<0 || !s.muxerStarted) return
    val b=ByteBuffer.wrap(sample.bytes)
    s.muxer.writeSampleData(sample.track,b,sample.info)
  }
  private fun release(s:Session) {
    try{s.video.stop()}catch(_:Throwable){}; try{s.video.release()}catch(_:Throwable){}
    try{s.audio.stop()}catch(_:Throwable){}; try{s.audio.release()}catch(_:Throwable){}
    try{s.muxer.release()}catch(_:Throwable){}
  }
  private fun abortSession(s:Session) {
    release(s); if(s.file.exists()) s.file.delete()
  }
}
