import Foundation
import AVFoundation
import AudioToolbox
import CoreMotion
import Photos
import UIKit
import React

/// Receives one still capture, writes the JPEG to app storage, optionally adds it to the photo library (add-only permission).
final class CinePhotoCaptureDelegate: NSObject, AVCapturePhotoCaptureDelegate {
  private let url: URL
  private let saveToGallery: Bool
  private let completion: (Result<[String: Any], Error>) -> Void
  private var data: Data?
  private var captureError: Error?

  init(url: URL, saveToGallery: Bool, completion: @escaping (Result<[String: Any], Error>) -> Void) {
    self.url = url; self.saveToGallery = saveToGallery; self.completion = completion
  }

  func photoOutput(_ output: AVCapturePhotoOutput, didFinishProcessingPhoto photo: AVCapturePhoto, error: Error?) {
    if let error { captureError = error; return }
    data = photo.fileDataRepresentation()
  }

  func photoOutput(_ output: AVCapturePhotoOutput, didFinishCaptureFor resolvedSettings: AVCaptureResolvedPhotoSettings, error: Error?) {
    if let err = error ?? captureError { completion(.failure(err)); return }
    guard let data else {
      completion(.failure(NSError(domain: "CineCraft", code: 1, userInfo: [NSLocalizedDescriptionKey: "The camera produced no image data."]))); return
    }
    do { try data.write(to: url, options: .atomic) } catch { completion(.failure(error)); return }
    let dims = resolvedSettings.photoDimensions
    var payload: [String: Any] = [
      "uri": url.absoluteString, "width": Int(dims.width), "height": Int(dims.height),
      "bytes": data.count, "format": "jpeg",
    ]
    guard saveToGallery else { completion(.success(payload)); return }
    PHPhotoLibrary.requestAuthorization(for: .addOnly) { status in
      guard status == .authorized || status == .limited else {
        payload["galleryError"] = "Photo library access was not granted; the photo is kept in the app."
        self.completion(.success(payload)); return
      }
      PHPhotoLibrary.shared().performChanges({
        PHAssetCreationRequest.forAsset().addResource(with: .photo, fileURL: self.url, options: nil)
      }) { ok, err in
        if ok { payload["galleryUri"] = "photos://saved" }
        else { payload["galleryError"] = err?.localizedDescription ?? "Saving to the photo library failed." }
        self.completion(.success(payload))
      }
    }
  }
}

@objc(CineCamera)
class CineCamera: NSObject, AVCaptureFileOutputRecordingDelegate {
  private var session: AVCaptureSession { CineCameraPreviewManager.sharedSession }
  private let movieOutput = AVCaptureMovieFileOutput()
  private let sessionQueue = CineCameraPreviewManager.configurationQueue
  private var recordingAudioInput: AVCaptureDeviceInput?
  private var pendingStartResolve: RCTPromiseResolveBlock?
  private var pendingStartReject: RCTPromiseRejectBlock?
  private var recordingStart: Date?
  private var hdrCameraForRestore: AVCaptureDevice?
  private var previousHDRFormat: AVCaptureDevice.Format?
  private var previousHDRColorSpace: AVCaptureColorSpace?
  private var previousHDRMinFrameDuration: CMTime?
  private var previousHDRMaxFrameDuration: CMTime?
  private let horizonMotionManager = CMMotionManager()
  private let horizonQueue = OperationQueue()

  @objc static func requiresMainQueueSetup() -> Bool { false }

  @objc(getAudioMeterSupport:rejecter:)
  func getAudioMeterSupport(_ resolve: RCTPromiseResolveBlock, rejecter reject: RCTPromiseRejectBlock) {
    resolve(["available": false,
             "reason": "Live peak metering is not yet connected to the shared AVFoundation movie-recording audio path on iOS."])
  }

  @objc(getAudioInputs:rejecter:)
  func getAudioInputs(_ resolve: RCTPromiseResolveBlock, rejecter reject: RCTPromiseRejectBlock) {
    let devices = AVCaptureDevice.DiscoverySession(
      deviceTypes: [.microphone, .external], mediaType: .audio, position: .unspecified
    ).devices
    let inputs: [[String: Any]] = devices.map { device in
      let type = device.deviceType == .builtInMicrophone ? "Built-in microphone" :
        (device.deviceType == .external ? "External audio input" : "Audio input")
      return ["id": device.uniqueID, "name": device.localizedName, "type": type, "selectable": true]
    }
    resolve(["inputs": inputs, "explicitRoutingSupported": true,
             "note": "Selection uses an AVFoundation audio capture device; accessory and OS routing constraints still apply."])
  }

  @objc(getCapabilities:rejecter:)
  func getCapabilities(_ resolve: RCTPromiseResolveBlock, rejecter reject: RCTPromiseRejectBlock) {
    let devices = AVCaptureDevice.DiscoverySession(
      deviceTypes: [.builtInWideAngleCamera, .builtInUltraWideCamera, .builtInTelephotoCamera, .builtInDualCamera, .builtInDualWideCamera, .builtInTripleCamera],
      mediaType: .video, position: .unspecified
    ).devices
    let cameras: [[String: Any]] = devices.map { device in
      let formats: [[String: Any]] = device.formats.map { format in
        let dims = CMVideoFormatDescriptionGetDimensions(format.formatDescription)
        let ranges = format.videoSupportedFrameRateRanges
        let colorSpaces = format.supportedColorSpaces.map { colorSpace -> String in
          switch colorSpace {
          case .HLG_BT2020: return "HLG_BT2020"
          case .P3_D65: return "P3_D65"
          case .sRGB: return "sRGB"
          @unknown default: return "UNKNOWN"
          }
        }
        let subtype = CMFormatDescriptionGetMediaSubType(format.formatDescription)
        let pixelFormat = String(format: "%c%c%c%c",
          (subtype >> 24) & 0xff, (subtype >> 16) & 0xff,
          (subtype >> 8) & 0xff, subtype & 0xff)
        return ["width": Int(dims.width), "height": Int(dims.height),
                "minFps": Int(ranges.map { $0.minFrameRate }.min() ?? 1),
                "maxFps": Int(ranges.map { $0.maxFrameRate }.max() ?? 30),
                "supportsHDR": format.isVideoHDRSupported,
                "supports10Bit": format.isVideoHDRSupported,
                "pixelFormat": pixelFormat,
                "supportedColorSpaces": colorSpaces]
      }
      return ["id": device.uniqueID, "name": device.localizedName,
              "facing": device.position == .front ? "front" : "back",
              "formats": formats, "supportsFlash": device.hasFlash,
              "supportsManualExposure": device.isExposureModeSupported(.custom),
              "supportsManualFocus": device.isFocusModeSupported(.locked),
              "supportsWhiteBalanceLock": device.isWhiteBalanceModeSupported(.locked),
              "supportsStabilization": true,
              "supportsHDR": device.formats.contains(where: { $0.isVideoHDRSupported }),
              "supports10Bit": device.formats.contains(where: { $0.isVideoHDRSupported }),
              "dynamicRangeProfiles": Array(Set(device.formats.flatMap { format in
                format.supportedColorSpaces.map { colorSpace -> String in
                  switch colorSpace {
                  case .HLG_BT2020: return "HLG_BT2020"
                  case .P3_D65: return "P3_D65"
                  case .sRGB: return "sRGB"
                  @unknown default: return "UNKNOWN"
                  }
                }
              })).sorted()]
    }
    let output = AVCaptureMovieFileOutput()
    let codecTypes = output.availableVideoCodecTypes
    var codecs: [String] = []
    if codecTypes.contains(.h264) { codecs.append("H264") }
    if codecTypes.contains(.hevc) { codecs.append("HEVC") }
    let profiles: [[String: Any]] = codecTypes.map { ["name": $0.rawValue, "mime": $0.rawValue] }
    let hdrAvailable = devices.contains(where: { $0.formats.contains(where: { $0.isVideoHDRSupported }) })
    resolve(["platform": "ios", "cameras": cameras, "codecs": codecs,
             "codecProfiles": profiles, "hdrAvailable": hdrAvailable,
             "tenBitAvailable": hdrAvailable,
             "dynamicRangeProfiles": Array(Set(devices.flatMap { device in
               device.formats.flatMap { format in
                 format.supportedColorSpaces.map { colorSpace -> String in
                   switch colorSpace {
                   case .HLG_BT2020: return "HLG_BT2020"
                   case .P3_D65: return "P3_D65"
                   case .sRGB: return "sRGB"
                   @unknown default: return "UNKNOWN"
                   }
                 }
               }
             })).sorted()])
  }





  @objc(getStabilizationInfo:resolver:rejecter:)
  func getStabilizationInfo(_ cameraId: String, resolver resolve: RCTPromiseResolveBlock,
                            rejecter reject: RCTPromiseRejectBlock) {
    let devices = AVCaptureDevice.DiscoverySession(
      deviceTypes: [.builtInWideAngleCamera, .builtInUltraWideCamera, .builtInTelephotoCamera, .builtInDualCamera, .builtInDualWideCamera, .builtInTripleCamera],
      mediaType: .video, position: .unspecified).devices
    guard let device = devices.first(where: { $0.uniqueID == cameraId }) else {
      reject("NO_CAMERA", "Selected camera was not found.", nil); return
    }
    let videoSupported = CineCameraPreviewManager.sharedSession.outputs
      .flatMap { $0.connections }
      .contains { $0.isVideoStabilizationSupported }
    resolve([
      "cameraId": device.uniqueID,
      "supportsVideoStabilization": videoSupported,
      "supportsOpticalStabilization": false,
      "videoModes": videoSupported ? ["AVFOUNDATION_AUTO"] : [],
      "note": "AVFoundation exposes video stabilization on active capture connections. Optical lens stabilization, when present, is hardware-managed and is not independently switchable through this app interface."
    ])
  }

  @objc(setStabilization:opticalEnabled:resolver:rejecter:)
  func setStabilization(_ videoEnabled: Bool, opticalEnabled: Bool,
                        resolver resolve: RCTPromiseResolveBlock, rejecter reject: RCTPromiseRejectBlock) {
    CineCameraPreviewManager.configurationQueue.async {
      if opticalEnabled {
        reject("OIS_NOT_CONTROLLABLE", "This AVFoundation path does not expose an independent optical stabilization switch.", nil)
        return
      }
      let connections = CineCameraPreviewManager.sharedSession.outputs.flatMap { $0.connections }
      let videoConnections = connections.filter { $0.inputPorts.contains(where: { $0.mediaType == .video }) }
      if videoEnabled && !videoConnections.contains(where: { $0.isVideoStabilizationSupported }) {
        reject("EIS_UNSUPPORTED", "No active video connection reports stabilization support.", nil)
        return
      }
      for connection in videoConnections where connection.isVideoStabilizationSupported {
        connection.preferredVideoStabilizationMode = videoEnabled ? .standard : .off
      }
      resolve(true)
    }
  }

  @objc(startHorizonUpdates:rejecter:)
  func startHorizonUpdates(_ resolve: RCTPromiseResolveBlock, rejecter reject: RCTPromiseRejectBlock) {
    guard horizonMotionManager.isDeviceMotionAvailable else {
      reject("MOTION_UNAVAILABLE", "Device motion is not available on this device.", nil); return
    }
    if !horizonMotionManager.isDeviceMotionActive {
      horizonMotionManager.deviceMotionUpdateInterval = 1.0 / 15.0
      horizonMotionManager.startDeviceMotionUpdates(to: horizonQueue) { motion, error in
        guard let motion, error == nil else { return }
        let roll = motion.attitude.roll * 180.0 / .pi
        let pitch = motion.attitude.pitch * 180.0 / .pi
        CineCameraAnalysisEmitter.emitHorizon([
          "rollDegrees": roll,
          "pitchDegrees": pitch,
          "level": abs(roll) <= 1.0,
          "timestampMs": Date().timeIntervalSince1970 * 1000.0
        ])
      }
    }
    resolve(true)
  }

  @objc(stopHorizonUpdates:rejecter:)
  func stopHorizonUpdates(_ resolve: RCTPromiseResolveBlock, rejecter reject: RCTPromiseRejectBlock) {
    horizonMotionManager.stopDeviceMotionUpdates()
    resolve(true)
  }

  @objc(getLensInfo:resolver:rejecter:)
  func getLensInfo(_ cameraId: String, resolver resolve: RCTPromiseResolveBlock,
                   rejecter reject: RCTPromiseRejectBlock) {
    let devices = AVCaptureDevice.DiscoverySession(
      deviceTypes: [.builtInWideAngleCamera, .builtInUltraWideCamera, .builtInTelephotoCamera, .builtInDualCamera, .builtInDualWideCamera, .builtInTripleCamera],
      mediaType: .video, position: .unspecified).devices
    guard let device = devices.first(where: { $0.uniqueID == cameraId }) else {
      reject("NO_CAMERA", "Selected camera was not found.", nil); return
    }
    let lensType = device.deviceType.rawValue
    resolve([
      "cameraId": device.uniqueID,
      "lensType": lensType,
      "minZoomFactor": 1.0,
      "maxZoomFactor": Double(device.activeFormat.videoMaxZoomFactor),
      "zoomRatioSupported": true,
      "focalLengthsMm": [],
      "fieldOfViewDegrees": Double(device.activeFormat.videoFieldOfView),
      "note": "AVFoundation reports a per-device maximum video zoom factor. This may be digital crop; physical optical zoom is not inferred from zoom factor."
    ])
  }

  @objc(setZoom:durationMs:resolver:rejecter:)
  func setZoom(_ factor: NSNumber, durationMs: NSNumber,
               resolver resolve: RCTPromiseResolveBlock, rejecter reject: RCTPromiseRejectBlock) {
    CineCameraPreviewManager.configurationQueue.async {
      guard let device = CineCameraPreviewManager.sharedSession.inputs
        .compactMap({ $0 as? AVCaptureDeviceInput })
        .first(where: { $0.device.hasMediaType(.video) })?.device else {
        reject("NO_ACTIVE_CAMERA", "No active video camera is attached to the preview session.", nil); return
      }
      do {
        try device.lockForConfiguration()
        let target = min(max(CGFloat(truncating: factor), 1.0), device.activeFormat.videoMaxZoomFactor)
        let duration = max(0.0, Double(truncating: durationMs)) / 1000.0
        if duration > 0 {
          let rate = Float(max(1.0, min(8.0, Double(abs(target - device.videoZoomFactor)) / duration)))
          device.ramp(toVideoZoomFactor: target, withRate: rate)
        } else {
          device.videoZoomFactor = target
        }
        device.unlockForConfiguration()
        resolve(true)
      } catch {
        reject("ZOOM_ERROR", error.localizedDescription, error)
      }
    }
  }

  @objc(getFocusInfo:resolver:rejecter:)
  func getFocusInfo(_ cameraId: String, resolver resolve: RCTPromiseResolveBlock,
                    rejecter reject: RCTPromiseRejectBlock) {
    let devices = AVCaptureDevice.DiscoverySession(
      deviceTypes: [.builtInWideAngleCamera, .builtInUltraWideCamera, .builtInTelephotoCamera, .builtInDualCamera, .builtInDualWideCamera, .builtInTripleCamera],
      mediaType: .video, position: .unspecified).devices
    guard let device = devices.first(where: { $0.uniqueID == cameraId }) else {
      reject("NO_CAMERA", "Selected camera was not found.", nil); return
    }
    let supported = device.isFocusModeSupported(.locked)
    resolve([
      "cameraId": device.uniqueID,
      "supported": supported,
      "controlScale": "AVFOUNDATION_LENS_POSITION_0_TO_1_FAR_TO_NEAR",
      "fieldOfViewDegrees": Double(device.activeFormat.videoFieldOfView),
      "note": supported
        ? "AVFoundation exposes a normalized lens-position control, not a calibrated subject-distance scale through this interface."
        : "This camera does not support locked manual lens position."
    ])
  }

  @objc(setManualControls:resolver:rejecter:)
  func setManualControls(_ controls: NSDictionary, resolver resolve: RCTPromiseResolveBlock,
                         rejecter reject: RCTPromiseRejectBlock) {
    let cameraId = controls["cameraId"] as? String
    let devices = AVCaptureDevice.DiscoverySession(
      deviceTypes: [.builtInWideAngleCamera, .builtInUltraWideCamera, .builtInTelephotoCamera, .builtInDualCamera, .builtInDualWideCamera, .builtInTripleCamera],
      mediaType: .video, position: .unspecified).devices
    guard let device = devices.first(where: { $0.uniqueID == cameraId }) ??
      devices.first(where: { $0.position == .back }) else {
      reject("NO_CAMERA", "Selected camera was not found.", nil); return
    }
    do {
      try device.lockForConfiguration()
      defer { device.unlockForConfiguration() }
      if let iso = controls["iso"] as? Float, device.isExposureModeSupported(.custom) {
        let durationMs = controls["shutterMs"] as? Double ?? 8.0
        let duration = CMTimeMakeWithSeconds(max(0.0001, durationMs / 1000.0), preferredTimescale: 1_000_000_000)
        let boundedISO = min(max(iso, device.activeFormat.minISO), device.activeFormat.maxISO)
        device.setExposureModeCustom(duration: duration, iso: boundedISO, completionHandler: nil)
      }
      if let focus = controls["focus"] as? Float, device.isFocusModeSupported(.locked) {
        device.setFocusModeLocked(lensPosition: min(max(focus, 0), 1), completionHandler: nil)
      }
      if let kelvin = controls["whiteBalanceKelvin"] as? Float, device.isWhiteBalanceModeSupported(.locked) {
        let temperature = AVCaptureDevice.WhiteBalanceTemperatureAndTintValues(temperature: kelvin, tint: 0)
        let gains = device.deviceWhiteBalanceGains(for: temperature)
        let maxGain = device.maxWhiteBalanceGain
        let safe = AVCaptureDevice.WhiteBalanceGains(
          redGain: min(max(gains.redGain, 1), maxGain),
          greenGain: min(max(gains.greenGain, 1), maxGain),
          blueGain: min(max(gains.blueGain, 1), maxGain))
        device.setWhiteBalanceModeLocked(with: safe, completionHandler: nil)
      }
      resolve(true)
    } catch { reject("MANUAL_CONTROL_ERROR", error.localizedDescription, error) }
  }

  @objc(startPreview:cameraId:resolver:rejecter:)
  func startPreview(_ viewTag: NSNumber, cameraId: String?, resolver resolve: RCTPromiseResolveBlock, rejecter reject: RCTPromiseRejectBlock) {
    reject("PREVIEW_OWNED_BY_VIEW", "The native preview view manages its own AVFoundation preview session.")
  }
  @objc(stopPreview:rejecter:)
  func stopPreview(_ resolve: RCTPromiseResolveBlock, rejecter reject: RCTPromiseRejectBlock) { resolve(nil) }

  @objc(startRecording:resolver:rejecter:)
  func startRecording(_ options: NSDictionary?, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    let configure: () -> Void = {
      self.sessionQueue.async {
      guard AVCaptureDevice.authorizationStatus(for: .video) == .authorized else {
        reject("CAMERA_PERMISSION", "Camera permission has not been granted.", nil); return
      }
      let audioEnabled = options?["audioEnabled"] as? Bool ?? true
      if audioEnabled && AVCaptureDevice.authorizationStatus(for: .audio) != .authorized {
        reject("MIC_PERMISSION", "Microphone permission has not been granted.", nil); return
      }
      guard !self.movieOutput.isRecording && self.pendingStartResolve == nil else {
        reject("ALREADY_RECORDING", "A recording is already active or starting.", nil); return
      }
      let requestedCodec = (options?["codec"] as? String ?? "H264").uppercased()
      let selectedCodec: AVVideoCodecType = requestedCodec == "HEVC" ? .hevc : .h264
      guard self.movieOutput.availableVideoCodecTypes.contains(selectedCodec) else {
        reject("CODEC_UNAVAILABLE", "The selected video codec is not available on this device.", nil); return
      }
      self.session.beginConfiguration()
      self.session.sessionPreset = .inputPriority
      let requested = options?["cameraId"] as? String
      let devices = AVCaptureDevice.DiscoverySession(
        deviceTypes: [.builtInWideAngleCamera, .builtInUltraWideCamera, .builtInTelephotoCamera, .builtInDualCamera, .builtInDualWideCamera, .builtInTripleCamera],
        mediaType: .video, position: .unspecified).devices
      let device = devices.first(where: { $0.uniqueID == requested }) ??
        devices.first(where: { $0.position == .back }) ?? devices.first
      guard let camera = device else {
        self.session.commitConfiguration()
        reject("CAMERA_INPUT", "Unable to locate the selected video camera.", nil); return
      }
      let currentVideoInput = self.session.inputs.compactMap { $0 as? AVCaptureDeviceInput }
        .first(where: { $0.device.hasMediaType(.video) })
      if currentVideoInput?.device.uniqueID != camera.uniqueID {
        if let currentVideoInput { self.session.removeInput(currentVideoInput) }
        guard let videoInput = try? AVCaptureDeviceInput(device: camera),
              self.session.canAddInput(videoInput) else {
          self.session.commitConfiguration()
          reject("CAMERA_INPUT", "Unable to configure the selected video camera.", nil); return
        }
        self.session.addInput(videoInput)
      }

      let requestedWidth = options?["width"] as? Int ?? 1920
      let requestedHeight = options?["height"] as? Int ?? 1080
      let requestedFPS = max(1, min(options?["fps"] as? Int ?? 30, 120))
      let formatCandidates = camera.formats.filter { format in
        let dims = CMVideoFormatDescriptionGetDimensions(format.formatDescription)
        return Int(dims.width) == requestedWidth && Int(dims.height) == requestedHeight
      }
      let fallbackCandidates = camera.formats.filter { format in
        let dims = CMVideoFormatDescriptionGetDimensions(format.formatDescription)
        return Int(dims.width) <= requestedWidth && Int(dims.height) <= requestedHeight
      }
      let requestedHDR = options?["hdr"] as? Bool ?? false
      let requestedColorSpace: AVCaptureColorSpace? = requestedHDR ? .HLG_BT2020 : nil
      let hdrCandidates = camera.formats.filter { format in
        format.isVideoHDRSupported && format.supportedColorSpaces.contains(.HLG_BT2020)
      }
      let chosenFormat: AVCaptureDevice.Format?
      if requestedHDR {
        chosenFormat = hdrCandidates.first(where: { format in
          let dims = CMVideoFormatDescriptionGetDimensions(format.formatDescription)
          return Int(dims.width) == requestedWidth && Int(dims.height) == requestedHeight &&
            format.videoSupportedFrameRateRanges.contains(where: { requestedFPS >= Int($0.minFrameRate) && requestedFPS <= Int($0.maxFrameRate) })
        }) ?? hdrCandidates.filter { format in
          let dims = CMVideoFormatDescriptionGetDimensions(format.formatDescription)
          return Int(dims.width) <= requestedWidth && Int(dims.height) <= requestedHeight
        }.max { left, right in
          let l = CMVideoFormatDescriptionGetDimensions(left.formatDescription)
          let r = CMVideoFormatDescriptionGetDimensions(right.formatDescription)
          return Int64(l.width) * Int64(l.height) < Int64(r.width) * Int64(r.height)
        }
        guard chosenFormat != nil else {
          self.session.commitConfiguration()
          reject("HDR_FORMAT_UNAVAILABLE", "This camera has no HLG HDR format compatible with the requested size.", nil); return
        }
        guard selectedCodec == .hevc else {
          self.session.commitConfiguration()
          reject("HDR_REQUIRES_HEVC", "HLG HDR recording requires HEVC on this capture path. Select HEVC and try again.", nil); return
        }
      } else {
        chosenFormat = formatCandidates.first ?? fallbackCandidates.max { left, right in
          let l = CMVideoFormatDescriptionGetDimensions(left.formatDescription)
          let r = CMVideoFormatDescriptionGetDimensions(right.formatDescription)
          return Int64(l.width) * Int64(l.height) < Int64(r.width) * Int64(r.height)
        }
      }
      do {
        try camera.lockForConfiguration()
        if requestedHDR, let requestedColorSpace {
          guard camera.activeFormat.supportedColorSpaces.contains(requestedColorSpace) ||
                (chosenFormat?.supportedColorSpaces.contains(requestedColorSpace) == true) else {
            camera.unlockForConfiguration()
            self.session.commitConfiguration()
            reject("HDR_COLORSPACE_UNAVAILABLE", "The selected camera format does not support HLG BT.2020.", nil); return
          }
          self.hdrCameraForRestore = camera
          self.previousHDRFormat = camera.activeFormat
          self.previousHDRColorSpace = camera.activeColorSpace
          self.previousHDRMinFrameDuration = camera.activeVideoMinFrameDuration
          self.previousHDRMaxFrameDuration = camera.activeVideoMaxFrameDuration
        }
        if let chosenFormat {
          camera.activeFormat = chosenFormat
          if requestedHDR, let requestedColorSpace {
            guard chosenFormat.supportedColorSpaces.contains(requestedColorSpace) else {
              camera.unlockForConfiguration()
              self.restoreHDRCameraConfiguration()
              self.session.commitConfiguration()
              reject("HDR_COLORSPACE_UNAVAILABLE", "The chosen camera format does not support HLG BT.2020.", nil); return
            }
            camera.activeColorSpace = requestedColorSpace
          }
          let supported = chosenFormat.videoSupportedFrameRateRanges
          let range = supported.first(where: { requestedFPS >= Int($0.minFrameRate) && requestedFPS <= Int($0.maxFrameRate) })
            ?? supported.max(by: { $0.maxFrameRate < $1.maxFrameRate })
          let minSupportedFPS = max(1, Int(range?.minFrameRate ?? 1))
          let maxSupportedFPS = max(minSupportedFPS, Int(range?.maxFrameRate ?? 30))
          let actualFPS = min(max(requestedFPS, minSupportedFPS), maxSupportedFPS)
          let frameDuration = CMTime(value: 1, timescale: CMTimeScale(actualFPS))
          camera.activeVideoMinFrameDuration = frameDuration
          camera.activeVideoMaxFrameDuration = frameDuration
        }
        camera.unlockForConfiguration()
      } catch {
        self.restoreHDRCameraConfiguration()
        self.session.commitConfiguration()
        reject("FORMAT_CONFIG", error.localizedDescription, error); return
      }

      if audioEnabled {
        let requestedAudioInputId = options?["audioInputId"] as? String
        let audioDevices = AVCaptureDevice.DiscoverySession(
          deviceTypes: [.microphone, .external], mediaType: .audio, position: .unspecified
        ).devices
        let selectedMic = requestedAudioInputId.flatMap { id in audioDevices.first(where: { $0.uniqueID == id }) }
          ?? (requestedAudioInputId == nil ? AVCaptureDevice.default(for: .audio) : nil)
        guard let mic = selectedMic,
              let audioInput = try? AVCaptureDeviceInput(device: mic),
              self.session.canAddInput(audioInput) else {
          self.restoreHDRCameraConfiguration()
          self.session.commitConfiguration()
          reject("AUDIO_INPUT", requestedAudioInputId == nil ? "Unable to configure the system microphone input." : "The selected audio input is unavailable or cannot be attached to the capture session.", nil); return
        }
        self.session.addInput(audioInput)
        self.recordingAudioInput = audioInput
      }
      if !self.session.outputs.contains(where: { $0 === self.movieOutput }) {
        guard self.session.canAddOutput(self.movieOutput) else {
          if let audioInput = self.recordingAudioInput { self.session.removeInput(audioInput) }
          self.recordingAudioInput = nil
          self.restoreHDRCameraConfiguration()
          self.session.commitConfiguration()
          reject("MOVIE_OUTPUT", "Unable to attach the movie recording output alongside preview analysis.", nil); return
        }
        self.session.addOutput(self.movieOutput)
      }
      if let connection = self.movieOutput.connection(with: .video) {
        if connection.isVideoStabilizationSupported { connection.preferredVideoStabilizationMode = .auto }
        if requestedHDR {
          guard connection.isVideoHDREnabled || connection.isVideoHDRSupported else {
            if let audioInput = self.recordingAudioInput { self.session.removeInput(audioInput) }
            self.recordingAudioInput = nil
            if self.session.outputs.contains(where: { $0 === self.movieOutput }) { self.session.removeOutput(self.movieOutput) }
            self.restoreHDRCameraConfiguration()
            self.session.commitConfiguration()
            reject("HDR_OUTPUT_UNAVAILABLE", "The movie output connection does not support HDR for this configuration.", nil); return
          }
          if connection.isVideoHDRSupported { connection.isVideoHDREnabled = true }
          guard connection.isVideoHDREnabled else {
            if let audioInput = self.recordingAudioInput { self.session.removeInput(audioInput) }
            self.recordingAudioInput = nil
            if self.session.outputs.contains(where: { $0 === self.movieOutput }) { self.session.removeOutput(self.movieOutput) }
            self.restoreHDRCameraConfiguration()
            self.session.commitConfiguration()
            reject("HDR_ENABLE_FAILED", "AVFoundation did not enable HDR on the movie output connection.", nil); return
          }
        }
      } else if requestedHDR {
        self.restoreHDRCameraConfiguration()
        self.session.commitConfiguration()
        reject("HDR_CONNECTION_UNAVAILABLE", "No movie video connection is available for HDR.", nil); return
      }
      self.session.commitConfiguration()
      let file = FileManager.default.temporaryDirectory
        .appendingPathComponent("CineCraft_\(UUID().uuidString).mp4")
      self.pendingStartResolve = resolve
      self.pendingStartReject = reject
      self.recordingStart = Date()
      if !self.session.isRunning { self.session.startRunning() }
      if let videoConnection = self.movieOutput.connection(with: .video) {
        let bitrate = max(2_000_000, min(options?["bitrate"] as? Int ?? 12_000_000, 100_000_000))
        self.movieOutput.setOutputSettings([
          AVVideoCodecKey: selectedCodec,
          AVVideoCompressionPropertiesKey: [AVVideoAverageBitRateKey: bitrate]
        ], for: videoConnection)
      }
      if audioEnabled, let audioConnection = self.movieOutput.connection(with: .audio) {
        let requestedAudioBitrate = options?["audioBitrate"] as? Int ?? 128_000
        let audioBitrate = max(32_000, min(requestedAudioBitrate, 320_000))
        let requestedSampleRate = options?["audioSampleRate"] as? Int ?? 48_000
        let sampleRate = (requestedSampleRate == 44_100 || requestedSampleRate == 48_000)
          ? requestedSampleRate : 48_000
        let requestedChannels = options?["audioChannels"] as? Int ?? 2
        let channels = min(max(requestedChannels, 1), 2)
        self.movieOutput.setOutputSettings([
          AVFormatIDKey: kAudioFormatMPEG4AAC,
          AVSampleRateKey: sampleRate,
          AVNumberOfChannelsKey: channels,
          AVEncoderBitRateKey: audioBitrate
        ], for: audioConnection)
      }
      self.movieOutput.startRecording(to: file, recordingDelegate: self)
      }
    }
    let audioEnabled = options?["audioEnabled"] as? Bool ?? true
    let audioStatus = AVCaptureDevice.authorizationStatus(for: .audio)
    if audioEnabled && audioStatus == .notDetermined {
      AVCaptureDevice.requestAccess(for: .audio) { granted in
        if granted { configure() } else { reject("MIC_PERMISSION", "Microphone permission was denied.", nil) }
      }
    } else { configure() }
  }

  // Restore every camera property changed for experimental HLG capture.
  // Safe to call from both startup failure paths and the recording delegate.
  private func restoreHDRCameraConfiguration() {
    guard let camera = hdrCameraForRestore,
          let previousFormat = previousHDRFormat,
          let previousColorSpace = previousHDRColorSpace else { return }
    do {
      try camera.lockForConfiguration()
      camera.activeFormat = previousFormat
      if previousFormat.supportedColorSpaces.contains(previousColorSpace) {
        camera.activeColorSpace = previousColorSpace
      }
      if let previousHDRMinFrameDuration {
        camera.activeVideoMinFrameDuration = previousHDRMinFrameDuration
      }
      if let previousHDRMaxFrameDuration {
        camera.activeVideoMaxFrameDuration = previousHDRMaxFrameDuration
      }
      camera.unlockForConfiguration()
    } catch {
      // Do not mask the original recording error; the device may have been
      // reconfigured or disconnected while the capture session was unwinding.
    }
    hdrCameraForRestore = nil
    previousHDRFormat = nil
    previousHDRColorSpace = nil
    previousHDRMinFrameDuration = nil
    previousHDRMaxFrameDuration = nil
  }

  @objc(stopRecording:rejecter:)
  func stopRecording(_ resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    sessionQueue.async {
      guard self.movieOutput.isRecording else {
        reject("NOT_RECORDING", "No active recording session.", nil); return
      }
      self.pendingStopResolve = resolve
      self.pendingStopReject = reject
      self.movieOutput.stopRecording()
    }
  }

  private var pendingStopResolve: RCTPromiseResolveBlock?
  private var pendingStopReject: RCTPromiseRejectBlock?

  func fileOutput(_ output: AVCaptureFileOutput, didStartRecordingTo fileURL: URL,
                  from connections: [AVCaptureConnection]) {
    sessionQueue.async {
      let result = fileURL.absoluteString
      self.pendingStartResolve?(result)
      self.pendingStartResolve = nil
      self.pendingStartReject = nil
    }
  }

  func fileOutput(_ output: AVCaptureFileOutput, didFinishRecordingTo outputFileURL: URL,
                  from connections: [AVCaptureConnection], error: Error?) {
    sessionQueue.async {
      let duration = Int((Date().timeIntervalSince(self.recordingStart ?? Date())) * 1000)
      if let error {
        if self.pendingStartResolve != nil {
          self.pendingStartReject?("RECORD_START", error.localizedDescription, error)
        } else {
          self.pendingStopReject?("RECORD_WRITE", error.localizedDescription, error)
        }
        try? FileManager.default.removeItem(at: outputFileURL)
      } else {
        if self.pendingStartResolve != nil {
          self.pendingStartResolve?(outputFileURL.absoluteString)
        }
        let result: [String: Any] = ["uri": outputFileURL.absoluteString, "durationMs": duration]
        self.pendingStopResolve?(result)
      }
      self.pendingStartResolve = nil
      self.pendingStartReject = nil
      self.pendingStopResolve = nil
      self.pendingStopReject = nil
      self.recordingStart = nil
      self.restoreHDRCameraConfiguration()

      // Keep the preview and analysis session alive; detach only recording-specific inputs/outputs.
      self.session.beginConfiguration()
      if self.session.outputs.contains(where: { $0 === self.movieOutput }) {
        self.session.removeOutput(self.movieOutput)
      }
      if let audioInput = self.recordingAudioInput {
        self.session.removeInput(audioInput)
        self.recordingAudioInput = nil
      }
      self.session.commitConfiguration()
    }
  }

  // MARK: - Still photo capture (Stage 105)

  private let photoOutput = AVCapturePhotoOutput()
  private var activePhotoDelegate: CinePhotoCaptureDelegate?

  @objc(isPhotoCaptureSupported:rejecter:)
  func isPhotoCaptureSupported(_ resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    sessionQueue.async {
      let hasVideoInput = self.session.inputs.contains { ($0 as? AVCaptureDeviceInput)?.device.hasMediaType(.video) == true }
      resolve(hasVideoInput && (self.session.outputs.contains { $0 === self.photoOutput } || self.session.canAddOutput(self.photoOutput)))
    }
  }

  @objc(capturePhoto:resolver:rejecter:)
  func capturePhoto(_ options: NSDictionary?, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    let saveToGallery = (options?["saveToGallery"] as? Bool) ?? false
    // UIDevice orientation must be read on the main thread.
    DispatchQueue.main.async {
      let orientation = UIDevice.current.orientation
      self.sessionQueue.async {
        guard !self.movieOutput.isRecording, self.pendingStartResolve == nil else {
          reject("PHOTO_BUSY", "Stop recording before taking a photo.", nil); return
        }
        guard self.activePhotoDelegate == nil else {
          reject("PHOTO_BUSY", "A photo is already being captured.", nil); return
        }
        guard let input = self.session.inputs.compactMap({ $0 as? AVCaptureDeviceInput }).first(where: { $0.device.hasMediaType(.video) }),
              self.session.isRunning else {
          reject("PHOTO_UNAVAILABLE", "Camera preview is not running.", nil); return
        }
        if !self.session.outputs.contains(where: { $0 === self.photoOutput }) {
          self.session.beginConfiguration()
          let canAdd = self.session.canAddOutput(self.photoOutput)
          if canAdd { self.session.addOutput(self.photoOutput) }
          self.session.commitConfiguration()
          guard canAdd else {
            reject("PHOTO_UNAVAILABLE", "This camera configuration cannot capture still photos.", nil); return
          }
        }
        if #available(iOS 16.0, *) {
          // Largest supported still size up to ~12.6 MP (bounds memory; matches the Android path).
          let best = input.device.activeFormat.supportedMaxPhotoDimensions
            .filter { Int64($0.width) * Int64($0.height) <= 12_600_000 }
            .max { Int64($0.width) * Int64($0.height) < Int64($1.width) * Int64($1.height) }
          if let best, self.photoOutput.maxPhotoDimensions.width != best.width || self.photoOutput.maxPhotoDimensions.height != best.height {
            self.photoOutput.maxPhotoDimensions = best
          }
        }
        let settings: AVCapturePhotoSettings
        if self.photoOutput.availablePhotoCodecTypes.contains(.jpeg) {
          settings = AVCapturePhotoSettings(format: [AVVideoCodecKey: AVVideoCodecType.jpeg])
        } else {
          settings = AVCapturePhotoSettings()
        }
        if #available(iOS 16.0, *) { settings.maxPhotoDimensions = self.photoOutput.maxPhotoDimensions }
        if let connection = self.photoOutput.connection(with: .video) {
          let angle: Int
          switch orientation {
          case .landscapeLeft: angle = 0
          case .landscapeRight: angle = 180
          case .portraitUpsideDown: angle = 270
          default: angle = 90
          }
          if #available(iOS 17.0, *) {
            if connection.isVideoRotationAngleSupported(CGFloat(angle)) { connection.videoRotationAngle = CGFloat(angle) }
          } else if connection.isVideoOrientationSupported {
            switch orientation {
            case .landscapeLeft: connection.videoOrientation = .landscapeRight
            case .landscapeRight: connection.videoOrientation = .landscapeLeft
            case .portraitUpsideDown: connection.videoOrientation = .portraitUpsideDown
            default: connection.videoOrientation = .portrait
            }
          }
        }
        let dir = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("CineCraftPhotos", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let stamp = ISO8601DateFormatter().string(from: Date()).replacingOccurrences(of: ":", with: "-")
        let url = dir.appendingPathComponent("CineCraft_\(stamp)_\(UInt32.random(in: 0..<9999)).jpg")
        let delegate = CinePhotoCaptureDelegate(url: url, saveToGallery: saveToGallery) { [weak self] result in
          self?.sessionQueue.async { self?.activePhotoDelegate = nil }
          switch result {
          case .success(let payload): resolve(payload)
          case .failure(let error): reject("PHOTO_CAPTURE_ERROR", error.localizedDescription, error)
          }
        }
        self.activePhotoDelegate = delegate
        self.photoOutput.capturePhoto(with: settings, delegate: delegate)
      }
    }
  }

  @objc(inspectRecordingMetadata:resolver:rejecter:)
  func inspectRecordingMetadata(_ uriString: String,
                                resolver resolve: @escaping RCTPromiseResolveBlock,
                                rejecter reject: @escaping RCTPromiseRejectBlock) {
    guard let url = URL(string: uriString) else {
      reject("INVALID_MEDIA_URI", "The recording URI is invalid.", nil); return
    }
    let asset = AVURLAsset(url: url)
    Task {
      do {
        let tracks = try await asset.load(.tracks)
        var trackResults: [[String: Any]] = []
        for (index, track) in tracks.enumerated() {
          let descriptions = try await track.load(.formatDescriptions)
          var colorPrimaries: String?
          var transferFunction: String?
          var yCbCrMatrix: String?
          var codecFourCC: String?
          var sampleRate: Double?
          var channelCount: Int?
          if let description = descriptions.first {
            if track.mediaType == .audio,
               let streamDescription = CMAudioFormatDescriptionGetStreamBasicDescription(description) {
              sampleRate = streamDescription.pointee.mSampleRate
              channelCount = Int(streamDescription.pointee.mChannelsPerFrame)
            }
            let extensions = CMFormatDescriptionGetExtensions(description) as NSDictionary
            colorPrimaries = extensions[kCMFormatDescriptionExtension_ColorPrimaries] as? String
            transferFunction = extensions[kCMFormatDescriptionExtension_TransferFunction] as? String
            yCbCrMatrix = extensions[kCMFormatDescriptionExtension_YCbCrMatrix] as? String
            let subtype = CMFormatDescriptionGetMediaSubType(description)
            codecFourCC = String(format: "%c%c%c%c",
              (subtype >> 24) & 0xff, (subtype >> 16) & 0xff,
              (subtype >> 8) & 0xff, subtype & 0xff)
          }
          var item: [String: Any] = [
            "trackIndex": index,
            "mediaType": track.mediaType.rawValue,
            "naturalWidth": Int(track.naturalSize.width),
            "naturalHeight": Int(track.naturalSize.height)
          ]
          if let colorPrimaries { item["colorPrimaries"] = colorPrimaries }
          if let transferFunction { item["transferFunction"] = transferFunction }
          if let yCbCrMatrix { item["yCbCrMatrix"] = yCbCrMatrix }
          if let codecFourCC { item["codecFourCC"] = codecFourCC }
          if let sampleRate { item["sampleRate"] = sampleRate }
          if let channelCount { item["channelCount"] = channelCount }
          // Stage 104: measured frame rate / bitrate for export verification.
          if let fps = try? await track.load(.nominalFrameRate), fps > 0 { item["frameRate"] = Double(fps) }
          if let bps = try? await track.load(.estimatedDataRate), bps > 0 { item["bitRate"] = Double(bps) }
          trackResults.append(item)
        }
        let hasVideo = tracks.contains(where: { $0.mediaType == .video })
        let hasAudio = tracks.contains(where: { $0.mediaType == .audio })
        var response: [String: Any] = [
          "uri": uriString,
          "tracks": trackResults,
          "hasVideoTrack": hasVideo,
          "hasAudioTrack": hasAudio
        ]
        // Stage 104: duration, rotation tag, size and sniffed container.
        if let duration = try? await asset.load(.duration), duration.isNumeric {
          response["durationMs"] = CMTimeGetSeconds(duration) * 1000.0
        }
        if let video = tracks.first(where: { $0.mediaType == .video }),
           let t = try? await video.load(.preferredTransform) {
          let degrees = Int((atan2(t.b, t.a) * 180.0 / .pi).rounded())
          response["rotationDegrees"] = ((degrees % 360) + 360) % 360
        }
        if url.isFileURL {
          if let size = (try? FileManager.default.attributesOfItem(atPath: url.path))?[.size] as? NSNumber {
            response["fileBytes"] = size.doubleValue
          }
          if let handle = try? FileHandle(forReadingFrom: url) {
            defer { try? handle.close() }
            if let head = try? handle.read(upToCount: 12), head.count == 12,
               String(data: head.subdata(in: 4..<8), encoding: .ascii) == "ftyp" {
              let brand = String(data: head.subdata(in: 8..<12), encoding: .ascii) ?? ""
              response["container"] = brand == "qt  " ? "mov" : "mp4"
            }
          }
        }
        resolve(response)
      } catch {
        reject("MEDIA_METADATA_ERROR", "Unable to inspect recording metadata: \(error.localizedDescription)", error)
      }
    }
  }

}
