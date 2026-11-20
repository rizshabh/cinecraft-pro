import Foundation
import AVFoundation
import CoreVideo
import React


final class CineNativeFrameRegistry {
  private static let lock=NSLock()
  private static var frames:[String:(String,Data)]=[:]
  static func put(_ sessionId:String,_ data:Data)->String {
    lock.lock(); defer {lock.unlock()}
    if frames.count>=3 { throw NSError(domain:"CineFrameRegistry",code:1,userInfo:[NSLocalizedDescriptionKey:"Native frame handoff is full."]) }
    let id=UUID().uuidString;frames[id]=(sessionId,data);return id
  }
  static func take(_ id:String)->Data? {
    lock.lock();defer{lock.unlock()};return frames.removeValue(forKey:id)?.1
  }
  static func release(_ id:String) {
    lock.lock();defer{lock.unlock()};frames.removeValue(forKey:id)
  }
  static func releaseSession(_ id:String) {
    lock.lock();defer{lock.unlock()};frames=frames.filter{$0.value.0 != id}
  }
}

@objc(CineMediaDecode)
class CineMediaDecode: NSObject {
  private final class Session {
    let id:String; let reader:AVAssetReader
    let videoOutput:AVAssetReaderTrackOutput?
    let audioOutput:AVAssetReaderTrackOutput?
    let width:Int; let height:Int; let sampleRate:Int; let channels:Int; let durationMs:Double
    init(id:String,reader:AVAssetReader,video:AVAssetReaderTrackOutput?,audio:AVAssetReaderTrackOutput?,
         width:Int,height:Int,sampleRate:Int,channels:Int,durationMs:Double) {
      self.id=id;self.reader=reader;self.videoOutput=video;self.audioOutput=audio
      self.width=width;self.height=height;self.sampleRate=sampleRate;self.channels=channels;self.durationMs=durationMs
    }
  }
  private var sessions:[String:Session]=[:]
  @objc static func requiresMainQueueSetup()->Bool { false }

  @objc(open:options:resolver:rejecter:)
  func open(_ raw:String,options:NSDictionary?,resolver resolve:RCTPromiseResolveBlock,rejecter reject:RCTPromiseRejectBlock) {
    do {
      let wantVideo=options?["video"] as? Bool ?? true
      let wantAudio=options?["audio"] as? Bool ?? true
      let url:URL
      if raw.hasPrefix("file://"),let parsed=URL(string:raw) {url=parsed}
      else {url=URL(fileURLWithPath:raw)}
      let asset=AVURLAsset(url:url)
      let semaphore=DispatchSemaphore(value:0)
      var videoTracks:[AVAssetTrack]=[],audioTracks:[AVAssetTrack]=[]
      asset.loadValuesAsynchronously(forKeys:["tracks","duration"]) {
        videoTracks=(try? asset.tracks(withMediaType:.video)) ?? []
        audioTracks=(try? asset.tracks(withMediaType:.audio)) ?? []
        semaphore.signal()
      }
      semaphore.wait()

      let reader=try AVAssetReader(asset:asset)
      var videoOutput:AVAssetReaderTrackOutput?
      var audioOutput:AVAssetReaderTrackOutput?
      var width=0,height=0,sampleRate=48000,channels=2
      if wantVideo,let track=videoTracks.first {
        let settings:[String:Any]=[kCVPixelBufferPixelFormatTypeKey as String:kCVPixelFormatType_32BGRA]
        let output=AVAssetReaderTrackOutput(track:track,outputSettings:settings)
        output.alwaysCopiesSampleData=false
        guard reader.canAdd(output) else {throw NSError(domain:"CineMediaDecode",code:2,userInfo:[NSLocalizedDescriptionKey:"Cannot add video reader output."])}
        reader.add(output);videoOutput=output
        if let desc=track.formatDescriptions.first as? CMFormatDescription {
          let dim=CMVideoFormatDescriptionGetDimensions(desc);width=Int(dim.width);height=Int(dim.height)
        }
      }
      if wantAudio,let track=audioTracks.first {
        let settings:[String:Any]=[
          AVFormatIDKey:kAudioFormatLinearPCM,AVSampleRateKey:48000,AVNumberOfChannelsKey:2,
          AVLinearPCMBitDepthKey:16,AVLinearPCMIsFloatKey:false,AVLinearPCMIsBigEndianKey:false,AVLinearPCMIsNonInterleaved:false
        ]
        let output=AVAssetReaderTrackOutput(track:track,outputSettings:settings)
        output.alwaysCopiesSampleData=false
        guard reader.canAdd(output) else {throw NSError(domain:"CineMediaDecode",code:3,userInfo:[NSLocalizedDescriptionKey:"Cannot add audio reader output."])}
        reader.add(output);audioOutput=output;sampleRate=48000;channels=2
      }
      if videoOutput != nil || audioOutput != nil {
        guard reader.startReading() else {throw reader.error ?? NSError(domain:"CineMediaDecode",code:4,userInfo:[NSLocalizedDescriptionKey:"Could not start AVAssetReader."])}
      }
      let id=UUID().uuidString
      let duration=CMTimeGetSeconds(asset.duration)
      sessions[id]=Session(id:id,reader:reader,video:videoOutput,audio:audioOutput,width:width,height:height,
                           sampleRate:sampleRate,channels:channels,durationMs:duration.isFinite ? duration*1000:0)
      resolve(["sessionId":id,"durationMs":duration.isFinite ? duration*1000:0,"hasVideo":videoOutput != nil,
               "hasAudio":audioOutput != nil,"width":width,"height":height,"sampleRate":sampleRate,"channels":channels])
    } catch {reject("MEDIA_DECODE_OPEN",error.localizedDescription,error)}
  }

  @objc(readNextVideo:resolver:rejecter:)
  func readNextVideo(_ id:String,resolver resolve:RCTPromiseResolveBlock,rejecter reject:RCTPromiseRejectBlock) {
    guard let s=sessions[id],let output=s.videoOutput else {reject("MEDIA_DECODE_VIDEO","Video track is unavailable.",nil);return}
    guard let sample=output.copyNextSampleBuffer() else {resolve(["done":true]);return}
    guard let pixel=CMSampleBufferGetImageBuffer(sample) else {resolve(["done":true]);return}
    CVPixelBufferLockBaseAddress(pixel,.readOnly)
    defer {CVPixelBufferUnlockBaseAddress(pixel,.readOnly)}
    guard let base=CVPixelBufferGetBaseAddress(pixel) else {reject("MEDIA_DECODE_FRAME","Video pixel buffer has no base address.",nil);return}
    let width=CVPixelBufferGetWidth(pixel),height=CVPixelBufferGetHeight(pixel),stride=CVPixelBufferGetBytesPerRow(pixel)
    var rgba=Data(count:width*height*4)
    rgba.withUnsafeMutableBytes { raw in
      let dst=raw.bindMemory(to:UInt8.self).baseAddress!
      let src=base.assumingMemoryBound(to:UInt8.self)
      for y in 0..<height {for x in 0..<width {
        let si=y*stride+x*4,di=(y*width+x)*4
        dst[di]=src[si+2];dst[di+1]=src[si+1];dst[di+2]=src[si];dst[di+3]=src[si+3]
      }}
    }
    let pts=CMSampleBufferGetPresentationTimeStamp(sample)
    resolve(["done":false,"dataBase64":rgba.base64EncodedString(),"presentationTimeUs":CMTimeGetSeconds(pts)*1_000_000,
             "width":width,"height":height,"pixelFormat":"rgba8888"])
  }


  @objc(readNextVideoHandle:resolver:rejecter:)
  func readNextVideoHandle(_ id:String,resolver resolve:RCTPromiseResolveBlock,rejecter reject:RCTPromiseRejectBlock) {
    guard let s=sessions[id],let output=s.videoOutput else {reject("MEDIA_DECODE_VIDEO","Video track is unavailable.",nil);return}
    guard let sample=output.copyNextSampleBuffer(),let pixel=CMSampleBufferGetImageBuffer(sample) else {resolve(["done":true]);return}
    CVPixelBufferLockBaseAddress(pixel,.readOnly)
    defer {CVPixelBufferUnlockBaseAddress(pixel,.readOnly)}
    guard let base=CVPixelBufferGetBaseAddress(pixel) else {reject("MEDIA_DECODE_FRAME","Video pixel buffer has no base address.",nil);return}
    let width=CVPixelBufferGetWidth(pixel),height=CVPixelBufferGetHeight(pixel),stride=CVPixelBufferGetBytesPerRow(pixel)
    var rgba=Data(count:width*height*4)
    rgba.withUnsafeMutableBytes { raw in
      let dst=raw.bindMemory(to:UInt8.self).baseAddress!
      let src=base.assumingMemoryBound(to:UInt8.self)
      for y in 0..<height {for x in 0..<width {
        let si=y*stride+x*4,di=(y*width+x)*4
        dst[di]=src[si+2];dst[di+1]=src[si+1];dst[di+2]=src[si];dst[di+3]=src[si+3]
      }}
    }
    do {
      let handle=try CineNativeFrameRegistry.put(id,rgba)
      let pts=CMSampleBufferGetPresentationTimeStamp(sample)
      resolve(["done":false,"frameHandle":handle,"presentationTimeUs":CMTimeGetSeconds(pts)*1_000_000,"width":width,"height":height,"pixelFormat":"rgba8888"])
    } catch {reject("MEDIA_FRAME_HANDOFF",error.localizedDescription,error)}
  }
  @objc(releaseVideoFrameHandle:resolver:rejecter:)
  func releaseVideoFrameHandle(_ handle:String,resolver resolve:RCTPromiseResolveBlock,rejecter reject:RCTPromiseRejectBlock) {
    CineNativeFrameRegistry.release(handle);resolve(nil)
  }

  @objc(readNextAudio:resolver:rejecter:)
  func readNextAudio(_ id:String,resolver resolve:RCTPromiseResolveBlock,rejecter reject:RCTPromiseRejectBlock) {
    guard let s=sessions[id],let output=s.audioOutput else {reject("MEDIA_DECODE_AUDIO","Audio track is unavailable.",nil);return}
    guard let sample=output.copyNextSampleBuffer(),let block=CMSampleBufferGetDataBuffer(sample) else {resolve(["done":true]);return}
    let length=CMBlockBufferGetDataLength(block)
    var bytes=Data(count:length)
    let status=bytes.withUnsafeMutableBytes { raw in
      CMBlockBufferCopyDataBytes(block,atOffset:0,dataLength:length,destination:raw.baseAddress!)
    }
    guard status==kCMBlockBufferNoErr else {reject("MEDIA_DECODE_AUDIO_BUFFER","Could not copy decoded audio samples.",nil);return}
    let pts=CMSampleBufferGetPresentationTimeStamp(sample)
    resolve(["done":false,"dataBase64":bytes.base64EncodedString(),"presentationTimeUs":CMTimeGetSeconds(pts)*1_000_000,
             "sampleRate":s.sampleRate,"channels":s.channels,"sampleFormat":"pcm16"])
  }

  @objc(close:resolver:rejecter:)
  func close(_ id:String,resolver resolve:RCTPromiseResolveBlock,rejecter reject:RCTPromiseRejectBlock) {
    CineNativeFrameRegistry.releaseSession(id)
    if let s=sessions.removeValue(forKey:id){s.reader.cancelReading()}
    resolve(nil)
  }
}
