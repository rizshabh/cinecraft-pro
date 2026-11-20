import Foundation
import React
import AVFoundation
import CoreVideo
import AudioToolbox

@objc(CineVideoExport)
class CineVideoExport: NSObject {
  private final class Session {
    let id: String
    let url: URL
    let writer: AVAssetWriter
    let videoInput: AVAssetWriterInput
    let audioInput: AVAssetWriterInput
    let adaptor: AVAssetWriterInputPixelBufferAdaptor
    let width: Int
    let height: Int
    let fps: Int
    let sampleRate: Int
    let channels: Int
    var frames = 0
    var audioSamples: Int64 = 0
    var lastVideoTimeUs: Int64 = 0
    init(id: String, url: URL, writer: AVAssetWriter, videoInput: AVAssetWriterInput,
         audioInput: AVAssetWriterInput, adaptor: AVAssetWriterInputPixelBufferAdaptor,
         width: Int, height: Int, fps: Int, sampleRate: Int, channels: Int) {
      self.id=id; self.url=url; self.writer=writer; self.videoInput=videoInput
      self.audioInput=audioInput; self.adaptor=adaptor; self.width=width; self.height=height; self.fps=fps; self.sampleRate=sampleRate; self.channels=channels
    }
  }
  private var sessions: [String: Session] = [:]
  @objc static func requiresMainQueueSetup() -> Bool { false }

  @objc(getCapabilities:rejecter:)
  func getCapabilities(_ resolve: RCTPromiseResolveBlock, rejecter reject: RCTPromiseRejectBlock) {
    resolve(["platform":"ios","available":true,"videoCodecs":["h264","hevc"],"audioCodecs":["aac"],
             "acceptsRgbaFrames":true,"acceptsPcm16Audio":true,"writesMp4":true,
             "note":"AVAssetWriter H.264/HEVC + AAC adapter; codec availability is device-dependent."])
  }

  @objc(begin:resolver:rejecter:)
  func begin(_ config: NSDictionary, resolver resolve: RCTPromiseResolveBlock, rejecter reject: RCTPromiseRejectBlock) {
    do {
      let width=config["width"] as? Int ?? 0, height=config["height"] as? Int ?? 0
      let fps=config["fps"] as? Int ?? 30, bitrate=config["bitrate"] as? Int ?? 12_000_000
      guard width >= 16, height >= 16, width <= 4096, height <= 4096, width % 2 == 0, height % 2 == 0,
            fps >= 1, fps <= 120 else { throw NSError(domain:"CineVideoExport",code:1,userInfo:[NSLocalizedDescriptionKey:"Invalid output dimensions or frame rate."]) }
      let codecName=config["codec"] as? String ?? "h264"
      let codec: AVVideoCodecType = codecName == "hevc" ? .hevc : .h264
      let raw=config["outputUri"] as? String ?? ""
      let url = raw.hasPrefix("file://") ? URL(string:raw)! : URL(fileURLWithPath:raw)
      try FileManager.default.createDirectory(at:url.deletingLastPathComponent(),withIntermediateDirectories:true)
      try? FileManager.default.removeItem(at:url)
      let writer=try AVAssetWriter(outputURL:url,fileType:.mp4)
      let videoSettings:[String:Any]=[
        AVVideoCodecKey:codec, AVVideoWidthKey:width, AVVideoHeightKey:height,
        AVVideoCompressionPropertiesKey:[AVVideoAverageBitRateKey:bitrate,AVVideoExpectedSourceFrameRateKey:fps,AVVideoMaxKeyFrameIntervalKey:fps*2],
        AVVideoColorPropertiesKey:[
          AVVideoColorPrimariesKey:AVVideoColorPrimaries_ITU_R_709_2,
          AVVideoTransferFunctionKey:AVVideoTransferFunction_ITU_R_709_2,
          AVVideoYCbCrMatrixKey:AVVideoYCbCrMatrix_ITU_R_709_2
        ]
      ]
      let videoInput=AVAssetWriterInput(mediaType:.video,outputSettings:videoSettings)
      videoInput.expectsMediaDataInRealTime=false
      let attributes:[String:Any]=[
        kCVPixelBufferPixelFormatTypeKey as String:kCVPixelFormatType_32BGRA,
        kCVPixelBufferWidthKey as String:width,kCVPixelBufferHeightKey as String:height,
        kCVPixelBufferCGImageCompatibilityKey as String:true,kCVPixelBufferCGBitmapContextCompatibilityKey as String:true
      ]
      let adaptor=AVAssetWriterInputPixelBufferAdaptor(assetWriterInput:videoInput,sourcePixelBufferAttributes:attributes)
      let sampleRate=config["audioSampleRate"] as? Int ?? 48000
      let channels=config["audioChannels"] as? Int ?? 2
      let audioSettings:[String:Any]=[
        AVFormatIDKey:kAudioFormatMPEG4AAC,AVSampleRateKey:sampleRate,AVNumberOfChannelsKey:channels,AVEncoderBitRateKey:192000
      ]
      let audioInput=AVAssetWriterInput(mediaType:.audio,outputSettings:audioSettings)
      audioInput.expectsMediaDataInRealTime=false
      guard writer.canAdd(videoInput),writer.canAdd(audioInput) else { throw NSError(domain:"CineVideoExport",code:2,userInfo:[NSLocalizedDescriptionKey:"AVAssetWriter cannot add requested tracks."]) }
      writer.add(videoInput); writer.add(audioInput)
      guard writer.startWriting() else { throw writer.error ?? NSError(domain:"CineVideoExport",code:3,userInfo:[NSLocalizedDescriptionKey:"Could not start AVAssetWriter."]) }
      writer.startSession(atSourceTime:.zero)
      let id=UUID().uuidString
      sessions[id]=Session(id:id,url:url,writer:writer,videoInput:videoInput,audioInput:audioInput,adaptor:adaptor,width:width,height:height,fps:fps,sampleRate:sampleRate,channels:channels)
      resolve(["sessionId":id,"outputUri":url.absoluteString])
    } catch { reject("VIDEO_EXPORT_BEGIN",error.localizedDescription,error) }
  }

  @objc(writeRgbaFrame:rgbaBase64:width:height:presentationTimeUs:resolver:rejecter:)
  func writeRgbaFrame(_ id:String,rgbaBase64:String,width:NSNumber,height:NSNumber,presentationTimeUs:NSNumber,
                      resolver resolve:RCTPromiseResolveBlock,rejecter reject:RCTPromiseRejectBlock) {
    guard let s=sessions[id],width.intValue==s.width,height.intValue==s.height,let data=Data(base64Encoded:rgbaBase64),
          data.count==s.width*s.height*4 else {reject("VIDEO_EXPORT_FRAME","Invalid RGBA frame dimensions or buffer.",nil);return}
    appendRgbaFrame(s,data:data,presentationTimeUs:presentationTimeUs.int64Value,resolver:resolve,rejecter:reject)
  }

  @objc(writeRgbaFrameHandle:frameHandle:presentationTimeUs:resolver:rejecter:)
  func writeRgbaFrameHandle(_ id:String,frameHandle:String,presentationTimeUs:NSNumber,
                            resolver resolve:RCTPromiseResolveBlock,rejecter reject:RCTPromiseRejectBlock) {
    guard let s=sessions[id] else {reject("VIDEO_EXPORT_SESSION","Unknown export session.",nil);return}
    guard s.videoInput.isReadyForMoreMediaData else {reject("VIDEO_EXPORT_BACKPRESSURE","Video writer is not ready; retry frame.",nil);return}
    guard let data=CineNativeFrameRegistry.take(frameHandle),data.count==s.width*s.height*4 else {
      reject("VIDEO_EXPORT_FRAME_HANDLE","Native frame handle is invalid or expired.",nil);return
    }
    appendRgbaFrame(s,data:data,presentationTimeUs:presentationTimeUs.int64Value,resolver:resolve,rejecter:reject)
  }

  private func appendRgbaFrame(_ s:Session,data:Data,presentationTimeUs:Int64,
                               resolver resolve:RCTPromiseResolveBlock,rejecter reject:RCTPromiseRejectBlock) {
    guard s.videoInput.isReadyForMoreMediaData else {reject("VIDEO_EXPORT_BACKPRESSURE","Video writer is not ready; retry frame.",nil);return}
    var pixel:CVPixelBuffer?
    let status=CVPixelBufferPoolCreatePixelBuffer(kCFAllocatorDefault,s.adaptor.pixelBufferPool!,&pixel)
    guard status==kCVReturnSuccess,let buffer=pixel else {reject("VIDEO_EXPORT_PIXEL_BUFFER","Could not allocate output pixel buffer.",nil);return}
    CVPixelBufferLockBaseAddress(buffer,[])
    if let base=CVPixelBufferGetBaseAddress(buffer) {
      let dst=base.assumingMemoryBound(to:UInt8.self),stride=CVPixelBufferGetBytesPerRow(buffer)
      data.withUnsafeBytes { raw in
        let src=raw.bindMemory(to:UInt8.self).baseAddress!
        for y in 0..<s.height {for x in 0..<s.width {
          let si=(y*s.width+x)*4,di=y*stride+x*4
          dst[di]=src[si+2];dst[di+1]=src[si+1];dst[di+2]=src[si];dst[di+3]=src[si+3]
        }}
      }
    }
    CVPixelBufferUnlockBaseAddress(buffer,[])
    let pts=CMTime(value:presentationTimeUs,timescale:1_000_000)
    guard s.adaptor.append(buffer,withPresentationTime:pts) else {reject("VIDEO_EXPORT_APPEND",s.writer.error?.localizedDescription ?? "Could not append video frame.",s.writer.error);return}
    s.frames += 1;s.lastVideoTimeUs=presentationTimeUs;resolve(nil)
  }

  @objc(writePcm16Audio:pcm16Base64:sampleRate:channels:presentationTimeUs:resolver:rejecter:)
  func writePcm16Audio(_ id:String,pcm16Base64:String,sampleRate:NSNumber,channels:NSNumber,presentationTimeUs:NSNumber,
                       resolver resolve:RCTPromiseResolveBlock,rejecter reject:RCTPromiseRejectBlock) {
    guard let s=sessions[id],let data=Data(base64Encoded:pcm16Base64),
          sampleRate.intValue==s.sampleRate,channels.intValue==s.channels,
          data.count % (2*channels.intValue)==0 else { reject("VIDEO_EXPORT_AUDIO","Invalid PCM16 packet.",nil); return }
    guard s.audioInput.isReadyForMoreMediaData else { reject("VIDEO_EXPORT_AUDIO_BACKPRESSURE","Audio writer is not ready; retry packet.",nil); return }
    let frames=data.count/(2*channels.intValue)
    var block:CMBlockBuffer?
    var status=CMBlockBufferCreateWithMemoryBlock(allocator:kCFAllocatorDefault,memoryBlock:nil,blockLength:data.count,blockAllocator:kCFAllocatorDefault,customBlockSource:nil,offsetToData:0,dataLength:data.count,flags:0,blockBufferOut:&block)
    guard status==kCMBlockBufferNoErr,let bb=block else { reject("VIDEO_EXPORT_AUDIO_BUFFER","Could not allocate audio sample buffer.",nil); return }
    status=data.withUnsafeBytes { raw in CMBlockBufferReplaceDataBytes(with:raw.baseAddress!,blockBuffer:bb,offsetIntoDestination:0,dataLength:data.count) }
    guard status==kCMBlockBufferNoErr else { reject("VIDEO_EXPORT_AUDIO_COPY","Could not copy PCM data.",nil); return }
    var asbd=AudioStreamBasicDescription(mSampleRate:Double(sampleRate.intValue),mFormatID:kAudioFormatLinearPCM,
      mFormatFlags:kAudioFormatFlagIsSignedInteger | kAudioFormatFlagIsPacked,mBytesPerPacket:UInt32(2*channels.intValue),
      mFramesPerPacket:1,mBytesPerFrame:UInt32(2*channels.intValue),mChannelsPerFrame:UInt32(channels.intValue),mBitsPerChannel:16,mReserved:0)
    var format: CMAudioFormatDescription?
    status=CMAudioFormatDescriptionCreate(allocator:kCFAllocatorDefault,streamDescription:&asbd, layoutSize:0,layout:nil,
      magicCookieSize:0,magicCookie:nil,extensions:nil,formatDescriptionOut:&format)
    guard status==noErr,let fmt=format else { reject("VIDEO_EXPORT_AUDIO_FORMAT","Could not create PCM format description.",nil); return }
    var timing=CMSampleTimingInfo(duration:CMTime(value:1,timescale:CMTimeScale(sampleRate.intValue)),
      presentationTimeStamp:CMTime(value:presentationTimeUs.int64Value,timescale:1_000_000),decodeTimeStamp:.invalid)
    var sample:CMSampleBuffer?
    status=CMSampleBufferCreateReady(allocator:kCFAllocatorDefault,dataBuffer:bb,formatDescription:fmt,sampleCount:frames,sampleTimingEntryCount:1,sampleTimingArray:&timing,sampleSizeEntryCount:0,sampleSizeArray:nil,sampleBufferOut:&sample)
    guard status==noErr,let sb=sample,s.audioInput.append(sb) else { reject("VIDEO_EXPORT_AUDIO_APPEND",s.writer.error?.localizedDescription ?? "Could not append audio packet.",s.writer.error); return }
    s.audioSamples += Int64(frames); resolve(nil)
  }

  @objc(finish:resolver:rejecter:)
  func finish(_ id:String,resolver resolve:RCTPromiseResolveBlock,rejecter reject:RCTPromiseRejectBlock) {
    guard let s=sessions[id] else { reject("VIDEO_EXPORT_SESSION","Unknown export session.",nil); return }
    s.videoInput.markAsFinished(); s.audioInput.markAsFinished()
    s.writer.finishWriting {
      self.sessions.removeValue(forKey:id)
      if s.writer.status == .completed {
        let attrs=(try? FileManager.default.attributesOfItem(atPath:s.url.path)) ?? [:]
        let bytes=(attrs[.size] as? NSNumber)?.doubleValue ?? 0
        resolve(["outputUri":s.url.absoluteString,"durationMs":Double(s.lastVideoTimeUs)/1000.0 + (s.frames > 0 ? 1000.0/Double(s.fps) : 0),"bytesWritten":bytes])
      } else { reject("VIDEO_EXPORT_FINISH",s.writer.error?.localizedDescription ?? "AVAssetWriter failed.",s.writer.error) }
    }
  }

  @objc(cancel:resolver:rejecter:)
  func cancel(_ id:String,resolver resolve:RCTPromiseResolveBlock,rejecter reject:RCTPromiseRejectBlock) {
    guard let s=sessions.removeValue(forKey:id) else { reject("VIDEO_EXPORT_SESSION","Unknown export session.",nil); return }
    s.writer.cancelWriting(); try? FileManager.default.removeItem(at:s.url); resolve(nil)
  }
}
