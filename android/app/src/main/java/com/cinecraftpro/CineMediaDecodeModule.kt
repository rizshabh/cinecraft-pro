package com.cinecraftpro

import android.media.MediaCodec
import android.media.AudioFormat
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.util.Base64
import com.facebook.react.bridge.*
import java.nio.ByteBuffer
import java.util.UUID


internal object CineNativeFrameRegistry {
  private val frames = java.util.concurrent.ConcurrentHashMap<String, Pair<String,ByteArray>>()
  fun put(sessionId:String,bytes:ByteArray):String {
    if(frames.size>=3) throw IllegalStateException("Native frame handoff is full; consume the pending frame before decoding another.")
    val id=UUID.randomUUID().toString(); frames[id]=sessionId to bytes; return id
  }
  fun take(id:String):ByteArray = frames.remove(id)?.second ?: throw IllegalStateException("Native frame handle is expired or already consumed.")
  fun release(id:String) { frames.remove(id) }
  fun releaseSession(sessionId:String) { frames.entries.filter { it.value.first==sessionId }.forEach { frames.remove(it.key,it.value) } }
}

/** Pull-based decoder: one decoded video frame or PCM audio chunk is returned per call. */
class CineMediaDecodeModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  override fun getName() = "CineMediaDecode"
  private data class TrackDecoder(
    val extractor: MediaExtractor, val codec: MediaCodec, val mime: String,
    var inputEos: Boolean = false, var outputEos: Boolean = false,
    var width: Int = 0, var height: Int = 0, var sampleRate: Int = 0, var channels: Int = 0, var pcmEncoding: Int = AudioFormat.ENCODING_PCM_16BIT
  )
  private data class Session(val id:String, val video:TrackDecoder?, val audio:TrackDecoder?, val durationMs:Long)
  private val sessions=mutableMapOf<String,Session>()


@ReactMethod fun open(uri:String,options:ReadableMap?,promise:Promise) {
  var v:TrackDecoder?=null; var a:TrackDecoder?=null
  try {
    val wantVideo=if(options!=null && options.hasKey("video")) options.getBoolean("video") else true
    val wantAudio=if(options!=null && options.hasKey("audio")) options.getBoolean("audio") else true
    if(wantVideo) {
      val videoExtractor=MediaExtractor()
      setSource(videoExtractor,uri)
      val videoIndex=(0 until videoExtractor.trackCount).firstOrNull { videoExtractor.getTrackFormat(it).getString(MediaFormat.KEY_MIME)?.startsWith("video/")==true }
      if(videoIndex!=null) {
        videoExtractor.selectTrack(videoIndex)
        val format=videoExtractor.getTrackFormat(videoIndex); val mime=format.getString(MediaFormat.KEY_MIME)!!
        val codec=MediaCodec.createDecoderByType(mime); codec.configure(format,null,null,0); codec.start()
        v=TrackDecoder(videoExtractor,codec,mime,width=format.getInteger(MediaFormat.KEY_WIDTH),height=format.getInteger(MediaFormat.KEY_HEIGHT))
      } else videoExtractor.release()
    }
    if(wantAudio) {
      val audioExtractor=MediaExtractor()
      setSource(audioExtractor,uri)
      val audioIndex=(0 until audioExtractor.trackCount).firstOrNull { audioExtractor.getTrackFormat(it).getString(MediaFormat.KEY_MIME)?.startsWith("audio/")==true }
      if(audioIndex!=null) {
        audioExtractor.selectTrack(audioIndex)
        val format=audioExtractor.getTrackFormat(audioIndex); val mime=format.getString(MediaFormat.KEY_MIME)!!
        val codec=MediaCodec.createDecoderByType(mime); codec.configure(format,null,null,0); codec.start()
        a=TrackDecoder(audioExtractor,codec,mime,sampleRate=if(format.containsKey(MediaFormat.KEY_SAMPLE_RATE)) format.getInteger(MediaFormat.KEY_SAMPLE_RATE) else 48000,
          channels=if(format.containsKey(MediaFormat.KEY_CHANNEL_COUNT)) format.getInteger(MediaFormat.KEY_CHANNEL_COUNT) else 2)
      } else audioExtractor.release()
    }
    val retriever=MediaMetadataRetriever()
    val duration=try { retriever.setDataSource(context,Uri.parse(uri)); retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: 0L } finally { retriever.release() }
    val id=UUID.randomUUID().toString(); sessions[id]=Session(id,v,a,duration)
    val result=Arguments.createMap().apply {
      putString("sessionId",id); putDouble("durationMs",duration.toDouble())
      putBoolean("hasVideo",v!=null); putBoolean("hasAudio",a!=null)
      if(v!=null){putInt("width",v.width);putInt("height",v.height);putString("videoMime",v.mime)}
      if(a!=null){putInt("sampleRate",a.sampleRate);putInt("channels",a.channels);putString("audioMime",a.mime)}
    }
    promise.resolve(result)
  } catch(e:Throwable) {
    closeTrack(v); closeTrack(a); promise.reject("MEDIA_DECODE_OPEN",e.message,e)
  }
}
  @ReactMethod fun readNextVideoHandle(sessionId:String,promise:Promise) {
    try {
      val track=sessions[sessionId]?.video ?: throw IllegalStateException("Video decoder is not available.")
      promise.resolve(readDecoded(sessionId,track,true,true))
    } catch(e:Throwable){promise.reject("MEDIA_DECODE_HANDLE",e.message,e)}
  }
  @ReactMethod fun releaseVideoFrameHandle(frameHandle:String,promise:Promise) {
    CineNativeFrameRegistry.release(frameHandle); promise.resolve(null)
  }
  @ReactMethod fun readNextVideo(sessionId:String,promise:Promise) {
    try {
      val track=sessions[sessionId]?.video ?: throw IllegalStateException("Video decoder is not available.")
      val result=readDecoded(sessionId,track,true,false)
      promise.resolve(result)
    } catch(e:Throwable){promise.reject("MEDIA_DECODE_VIDEO",e.message,e)}
  }
  @ReactMethod fun readNextAudio(sessionId:String,promise:Promise) {
    try {
      val track=sessions[sessionId]?.audio ?: throw IllegalStateException("Audio decoder is not available.")
      val result=readDecoded(sessionId,track,false)
      promise.resolve(result)
    } catch(e:Throwable){promise.reject("MEDIA_DECODE_AUDIO",e.message,e)}
  }
  @ReactMethod fun close(sessionId:String,promise:Promise) {
    val s=sessions.remove(sessionId)
    if(s!=null){CineNativeFrameRegistry.releaseSession(sessionId);closeTrack(s.video);closeTrack(s.audio)}
    promise.resolve(null)
  }
  private fun setSource(extractor:MediaExtractor,raw:String) {
    val uri=Uri.parse(raw)
    if(uri.scheme=="content" || uri.scheme=="android.resource") extractor.setDataSource(context,uri,null)
    else if(uri.scheme=="file") extractor.setDataSource(uri.path!!)
    else extractor.setDataSource(raw)
  }
  private fun readDecoded(sessionId:String,track:TrackDecoder,video:Boolean,asHandle:Boolean=false):WritableMap {
    if(track.outputEos) return Arguments.createMap().apply { putBoolean("done",true) }
    val info=MediaCodec.BufferInfo()
    var loops=0
    while(loops++<1000) {
      if(!track.inputEos) {
        val inputIndex=track.codec.dequeueInputBuffer(10_000)
        if(inputIndex>=0) {
          val input=track.codec.getInputBuffer(inputIndex)!!
          val size=track.extractor.readSampleData(input,0)
          if(size<0) {
            track.codec.queueInputBuffer(inputIndex,0,0,0,MediaCodec.BUFFER_FLAG_END_OF_STREAM); track.inputEos=true
          } else {
            track.codec.queueInputBuffer(inputIndex,0,size,track.extractor.sampleTime,0)
            track.extractor.advance()
          }
        }
      }
      val outputIndex=track.codec.dequeueOutputBuffer(info,10_000)
      if(outputIndex==MediaCodec.INFO_OUTPUT_FORMAT_CHANGED && !video) {
        val outputFormat=track.codec.outputFormat
        if(outputFormat.containsKey(MediaFormat.KEY_SAMPLE_RATE)) track.sampleRate=outputFormat.getInteger(MediaFormat.KEY_SAMPLE_RATE)
        if(outputFormat.containsKey(MediaFormat.KEY_CHANNEL_COUNT)) track.channels=outputFormat.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
        if(outputFormat.containsKey(MediaFormat.KEY_PCM_ENCODING)) track.pcmEncoding=outputFormat.getInteger(MediaFormat.KEY_PCM_ENCODING)
        require(track.pcmEncoding==AudioFormat.ENCODING_PCM_16BIT) { "This decoder outputs a PCM format other than 16-bit integer." }
      }
      if(outputIndex>=0) {
        if((info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM)!=0) track.outputEos=true
        if(info.size>0) {
          val data=if(video) {
            val image=track.codec.getOutputImage(outputIndex)
            if(image!=null) try { yuvImageToRgba(image) } finally { image.close() }
            else throw IllegalStateException("This decoder does not expose YUV image planes; RGBA conversion is unavailable.")

          } else {
            val buffer=track.codec.getOutputBuffer(outputIndex)!!.duplicate()
            val bytes=ByteArray(info.size); buffer.position(info.offset); buffer.get(bytes); bytes
          }
          val result=Arguments.createMap().apply {
            putBoolean("done",false)
            if(video && asHandle) putString("frameHandle",CineNativeFrameRegistry.put(sessionId,data))
            else putString("dataBase64",Base64.encodeToString(data,Base64.NO_WRAP))
            putDouble("presentationTimeUs",info.presentationTimeUs.toDouble())
            if(video){putInt("width",track.width);putInt("height",track.height);putString("pixelFormat","rgba8888")}
            else {putInt("sampleRate",track.sampleRate);putInt("channels",track.channels);putString("sampleFormat","pcm16")}
          }
          track.codec.releaseOutputBuffer(outputIndex,false)
          return result
        }
        track.codec.releaseOutputBuffer(outputIndex,false)
        if(track.outputEos) return Arguments.createMap().apply { putBoolean("done",true) }
      }
    }
    throw IllegalStateException("Decoder made no progress; retry reading this track.")
  }
  private fun yuvImageToRgba(image:android.media.Image):ByteArray {
    val w=image.width; val h=image.height; val planes=image.planes
    val out=ByteArray(w*h*4)
    val y=planes[0]; val u=planes[1]; val v=planes[2]
    for(row in 0 until h) for(col in 0 until w) {
      val yy=y.buffer.get(row*y.rowStride+col*y.pixelStride).toInt() and 255
      val uu=(u.buffer.get((row/2)*u.rowStride+(col/2)*u.pixelStride).toInt() and 255)-128
      val vv=(v.buffer.get((row/2)*v.rowStride+(col/2)*v.pixelStride).toInt() and 255)-128
      val c=maxOf(0,yy-16)
      val r=((298*c+409*vv+128) shr 8).coerceIn(0,255)
      val g=((298*c-100*uu-208*vv+128) shr 8).coerceIn(0,255)
      val b=((298*c+516*uu+128) shr 8).coerceIn(0,255)
      val p=(row*w+col)*4; out[p]=r.toByte();out[p+1]=g.toByte();out[p+2]=b.toByte();out[p+3]=255.toByte()
    }
    return out
  }
  private fun closeTrack(t:TrackDecoder?){if(t!=null){try{t.codec.stop()}catch(_:Throwable){};try{t.codec.release()}catch(_:Throwable){};try{t.extractor.release()}catch(_:Throwable){}}}
}
