import Foundation
import React

@objc(CineMaskCompositor)
class CineMaskCompositor: NSObject {
  @objc static func requiresMainQueueSetup() -> Bool { false }

  @objc(compositeRgba:effectRgba:maskAlpha:width:height:effectOpacity:resolver:rejecter:)
  func compositeRgba(
    _ baseRgba: String,
    effectRgba: String,
    maskAlpha: String,
    width: NSNumber,
    height: NSNumber,
    effectOpacity: NSNumber,
    resolver resolve: RCTPromiseResolveBlock,
    rejecter reject: RCTPromiseRejectBlock
  ) {
    let w = width.intValue
    let h = height.intValue
    guard w > 0, h > 0, Int64(w) * Int64(h) <= 16_777_216 else {
      reject("MASK_INVALID_DIMENSIONS", "Frame dimensions are outside the supported range.", nil); return
    }
    guard let base = Data(base64Encoded: baseRgba),
          let effect = Data(base64Encoded: effectRgba),
          let mask = Data(base64Encoded: maskAlpha) else {
      reject("MASK_INVALID_BASE64", "One or more pixel buffers are not valid base64.", nil); return
    }
    let pixels = w * h
    guard base.count == pixels * 4, effect.count == pixels * 4, mask.count == pixels else {
      reject("MASK_BUFFER_SIZE", "RGBA and mask buffer lengths do not match frame dimensions.", nil); return
    }
    let opacity = max(0.0, min(1.0, effectOpacity.doubleValue))
    var result = [UInt8](repeating: 0, count: base.count)
    base.withUnsafeBytes { baseBytes in
      effect.withUnsafeBytes { effectBytes in
        mask.withUnsafeBytes { maskBytes in
          guard let b = baseBytes.bindMemory(to: UInt8.self).baseAddress,
                let e = effectBytes.bindMemory(to: UInt8.self).baseAddress,
                let m = maskBytes.bindMemory(to: UInt8.self).baseAddress else { return }
          for pixel in 0..<pixels {
            let alpha = Double(m[pixel]) / 255.0 * opacity
            let offset = pixel * 4
            for channel in 0..<4 {
              result[offset + channel] = UInt8(max(0, min(255,
                (Double(b[offset + channel]) * (1 - alpha) +
                 Double(e[offset + channel]) * alpha).rounded())))
            }
          }
        }
      }
    }
    let encoded = Data(result).base64EncodedString()
    resolve(["rgbaBase64": encoded, "width": w, "height": h, "backend": "ios-cpu"])
  }

  @objc(getBackendInfo:rejecter:)
  func getBackendInfo(_ resolve: RCTPromiseResolveBlock, rejecter reject: RCTPromiseRejectBlock) {
    resolve(["platform": "ios", "backend": "cpu", "gpuAvailable": false,
             "note": "Metal kernel source is included as a future backend; this bridge currently uses CPU compositing."])
  }
}
