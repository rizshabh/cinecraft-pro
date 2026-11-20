import Foundation
import React
import Metal

@objc(CineGpuMaskRenderer)
class CineGpuMaskRenderer: NSObject {
  private let device:MTLDevice? = MTLCreateSystemDefaultDevice()
  private let pipelineLock=NSLock()
  private let renderLock=NSLock()
  private var cachedPipeline:MTLComputePipelineState?
  private var cachedQueue:MTLCommandQueue?
  private var textureCache:[String:(MTLTexture,MTLTexture,MTLTexture)]=[:]
  private var textureCacheOrder:[String]=[]
  @objc static func requiresMainQueueSetup()->Bool { false }
  @objc(releaseResources:rejecter:)
  func releaseResources(_ resolve:RCTPromiseResolveBlock,rejecter reject:RCTPromiseRejectBlock) {
    renderLock.lock();defer { renderLock.unlock() }
    pipelineLock.lock()
    textureCache.removeAll();textureCacheOrder.removeAll()
    cachedPipeline=nil;cachedQueue=nil
    pipelineLock.unlock()
    resolve(true)
  }
  @objc func invalidate() {
    renderLock.lock();defer { renderLock.unlock() }
    pipelineLock.lock();textureCache.removeAll();textureCacheOrder.removeAll()
    cachedPipeline=nil;cachedQueue=nil;pipelineLock.unlock()
  }

  private let kernelSource = """
  #include <metal_stdlib>
  using namespace metal;
  kernel void cineMaskedColorGrade(
    texture2d<float, access::read> source [[texture(0)]],
    texture2d<float, access::sample> maskTexture [[texture(1)]],
    texture2d<float, access::write> output [[texture(2)]],
    constant float4 &grade [[buffer(0)]],
    constant float3 &look [[buffer(1)]],
    constant uint &invertMask [[buffer(2)]],
    uint2 gid [[thread_position_in_grid]]) {
    if(gid.x>=output.get_width() || gid.y>=output.get_height()) return;
    float4 original=source.read(gid);
    float2 uv=(float2(gid)+0.5)/float2(output.get_width(),output.get_height());
    float m=maskTexture.sample(sampler(coord::normalized,address::clamp_to_edge,filter::linear),uv).r;
    if(invertMask!=0) m=1.0-m;
    float3 c=(original.rgb-0.5)*clamp(grade.y,0.0,3.0)+0.5;
    float luma=dot(c,float3(0.2126,0.7152,0.0722));
    c=(float3(luma)+(c-float3(luma))*clamp(grade.z,0.0,3.0))*exp2(clamp(grade.x,-5.0,5.0));
    c.r+=grade.w+look.y;c.g+=look.x+look.y;c.b-=grade.w*0.85;c.b+=look.y;
    output.write(float4(mix(original.rgb,clamp(c,0.0,1.0),clamp(m*look.z,0.0,1.0)),original.a),gid);
  }
  """

  private func renderPipeline(_ device:MTLDevice) throws -> (MTLComputePipelineState,MTLCommandQueue) {
    pipelineLock.lock();defer { pipelineLock.unlock() }
    if let pipeline=cachedPipeline,let queue=cachedQueue { return (pipeline,queue) }
    let library=try device.makeLibrary(source:kernelSource,options:nil)
    guard let function=library.makeFunction(name:"cineMaskedColorGrade") else {
      throw NSError(domain:"CineMetal",code:1,userInfo:[NSLocalizedDescriptionKey:"Metal kernel function is missing."])
    }
    let pipeline=try device.makeComputePipelineState(function:function)
    guard let queue=device.makeCommandQueue() else {
      throw NSError(domain:"CineMetal",code:2,userInfo:[NSLocalizedDescriptionKey:"Could not create Metal command queue."])
    }
    cachedPipeline=pipeline;cachedQueue=queue
    return (pipeline,queue)
  }

  private func pooledTextures(device:MTLDevice,width:Int,height:Int,maskWidth:Int,maskHeight:Int)
    throws -> (MTLTexture,MTLTexture,MTLTexture) {
    let key="\\(width)x\\(height)-\\(maskWidth)x\\(maskHeight)"
    pipelineLock.lock();defer { pipelineLock.unlock() }
    if let cached=textureCache[key] { return cached }
    func make(_ format:MTLPixelFormat,_ w:Int,_ h:Int,_ usage:MTLTextureUsage) throws -> MTLTexture {
      let descriptor=MTLTextureDescriptor.texture2DDescriptor(pixelFormat:format,width:w,height:h,mipmapped:false)
      descriptor.usage=usage;descriptor.storageMode = .shared
      guard let texture=device.makeTexture(descriptor:descriptor) else {
        throw NSError(domain:"CineMetal",code:3,userInfo:[NSLocalizedDescriptionKey:"Could not allocate a reusable Metal texture."])
      }
      return texture
    }
    let entry=try (make(.rgba8Unorm,width,height,.shaderRead),
                   make(.r8Unorm,maskWidth,maskHeight,.shaderRead),
                   make(.rgba8Unorm,width,height,.shaderWrite))
    textureCache[key]=entry;textureCacheOrder.append(key)
    while textureCacheOrder.count>1 {
      let evicted=textureCacheOrder.removeFirst();textureCache.removeValue(forKey:evicted)
    }
    return entry
  }

  @objc(getCapabilities:rejecter:)
  func getCapabilities(_ resolve:RCTPromiseResolveBlock,rejecter reject:RCTPromiseRejectBlock) {
    guard let device=device else {resolve(["platform":"ios","available":false,"backend":"none","note":"Metal is unavailable on this device."]);return}
    resolve(["platform":"ios","available":true,"backend":"metal","device":device.name,"maxTextureSize":16384,
             "note":"Metal compute colour-grade kernel is available with cached pipeline and command queue; actual device limits apply."])
  }

  @objc(applyMaskedGrade:maskAlpha:width:height:maskWidth:maskHeight:exposure:contrast:saturation:temperature:tint:fade:maskStrength:invertMask:resolver:rejecter:)
  func applyMaskedGrade(_ rgbaBase64:String,maskAlpha:String,width:NSNumber,height:NSNumber,maskWidth:NSNumber,maskHeight:NSNumber,
                        exposure:NSNumber,contrast:NSNumber,saturation:NSNumber,temperature:NSNumber,tint:NSNumber,fade:NSNumber,maskStrength:NSNumber,
                        invertMask:NSNumber,resolver resolve:RCTPromiseResolveBlock,rejecter reject:RCTPromiseRejectBlock) {
    renderLock.lock();defer { renderLock.unlock() }
    guard let device=device,let rgba=Data(base64Encoded:rgbaBase64),let mask=Data(base64Encoded:maskAlpha) else {
      reject("GPU_MASK_INPUT","Metal device or base64 frame data is unavailable.",nil);return
    }
    let w=width.intValue,h=height.intValue,mw=maskWidth.intValue,mh=maskHeight.intValue
    guard w>0,h>0,mw>0,mh>0,Int64(w)*Int64(h)<=16_777_216,Int64(mw)*Int64(mh)<=4_194_304,
          rgba.count==w*h*4,mask.count==mw*mh else {
      reject("GPU_MASK_DIMENSIONS","RGBA or mask dimensions are invalid.",nil);return
    }
    do {
      let (pipeline,queue)=try renderPipeline(device)
      guard let command=queue.makeCommandBuffer(),let encoder=command.makeComputeCommandEncoder() else {
        throw NSError(domain:"CineMetal",code:2,userInfo:[NSLocalizedDescriptionKey:"Could not create Metal command objects."])
      }
      let (src,msk,dst)=try pooledTextures(device:device,width:w,height:h,maskWidth:mw,maskHeight:mh)
      rgba.withUnsafeBytes { raw in src.replace(region:MTLRegionMake2D(0,0,w,h),mipmapLevel:0,withBytes:raw.baseAddress!,bytesPerRow:w*4) }
      mask.withUnsafeBytes { raw in msk.replace(region:MTLRegionMake2D(0,0,mw,mh),mipmapLevel:0,withBytes:raw.baseAddress!,bytesPerRow:mw) }
      var grade=SIMD4<Float>(exposure.floatValue,contrast.floatValue,saturation.floatValue,temperature.floatValue)
      var look=SIMD3<Float>(tint.floatValue,fade.floatValue,max(0,min(1,maskStrength.floatValue)))
      var invert:UInt32=invertMask.intValue==0 ? 0:1
      encoder.setComputePipelineState(pipeline);encoder.setTexture(src,index:0);encoder.setTexture(msk,index:1);encoder.setTexture(dst,index:2)
      encoder.setBytes(&grade,length:MemoryLayout<SIMD4<Float>>.stride,index:0)
      encoder.setBytes(&look,length:MemoryLayout<SIMD3<Float>>.stride,index:1)
      encoder.setBytes(&invert,length:MemoryLayout<UInt32>.stride,index:2)
      let tw=pipeline.threadExecutionWidth,th=max(1,pipeline.maxTotalThreadsPerThreadgroup/tw)
      encoder.dispatchThreads(MTLSize(width:w,height:h,depth:1),threadsPerThreadgroup:MTLSize(width:tw,height:th,depth:1))
      encoder.endEncoding();command.commit();command.waitUntilCompleted()
      if let error=command.error {throw error}
      var output=Data(count:w*h*4)
      output.withUnsafeMutableBytes { raw in dst.getBytes(raw.baseAddress!,bytesPerRow:w*4,from:MTLRegionMake2D(0,0,w,h),mipmapLevel:0) }
      resolve(["rgbaBase64":output.base64EncodedString(),"width":w,"height":h,"backend":"ios-metal"])
    } catch {reject("GPU_MASK_RENDER",error.localizedDescription,error)}
  }
}
