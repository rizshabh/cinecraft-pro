import UIKit
import AVFoundation
import React
import CoreVideo

@objc(CineCameraPreviewManager)
class CineCameraPreviewManager: RCTViewManager {
  // Shared native session: preview, frame analysis and movie recording attach to this owner.
  static let sharedSession = AVCaptureSession()
  static let sharedAnalysisOutput = AVCaptureVideoDataOutput()
  static let configurationQueue = DispatchQueue(label: "com.cinecraftpro.ios.camera-session", qos: .userInitiated)

  override static func requiresMainQueueSetup() -> Bool { true }
  override func view() -> UIView! { CineCameraPreviewView() }
}

final class CineCameraPreviewView: UIView, AVCaptureVideoDataOutputSampleBufferDelegate {
  private let session = CineCameraPreviewManager.sharedSession
  private let previewLayer = AVCaptureVideoPreviewLayer()
  private let analysisOutput = CineCameraPreviewManager.sharedAnalysisOutput
  private let analysisQueue = DispatchQueue(label: "com.cinecraftpro.ios.frame-analysis", qos: .userInitiated)
  private var currentCameraId: String?
  private var lastAnalysisTime = CFAbsoluteTimeGetCurrent()
  private var zebraThresholdValue = 230
  private var focusThresholdValue = 36
  private let gridWidth = 32
  private let gridHeight = 18

  override init(frame: CGRect) {
    super.init(frame: frame)
    backgroundColor = .black
    previewLayer.session = session
    previewLayer.videoGravity = .resizeAspectFill
    layer.addSublayer(previewLayer)
    analysisOutput.alwaysDiscardsLateVideoFrames = true
    analysisOutput.videoSettings = [
      kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange
    ]
    analysisOutput.setSampleBufferDelegate(self, queue: analysisQueue)
  }

  required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

  override func layoutSubviews() {
    super.layoutSubviews()
    previewLayer.frame = bounds
  }

  @objc var cameraId: NSString? {
    didSet {
      let requested = cameraId as String?
      guard requested != currentCameraId else { return }
      currentCameraId = requested
      configureSession(deviceId: requested)
    }
  }

  @objc var zebraThreshold: NSNumber? {
    didSet { zebraThresholdValue = min(max(zebraThreshold?.intValue ?? 230, 180), 250) }
  }

  @objc var focusThreshold: NSNumber? {
    didSet { focusThresholdValue = min(max(focusThreshold?.intValue ?? 36, 8), 100) }
  }

  private func configureSession(deviceId: String?) {
    let status = AVCaptureDevice.authorizationStatus(for: .video)
    guard status == .authorized else {
      if status == .notDetermined {
        AVCaptureDevice.requestAccess(for: .video) { [weak self] granted in
          if granted { DispatchQueue.main.async { self?.configureSession(deviceId: deviceId) } }
        }
      }
      return
    }

    CineCameraPreviewManager.configurationQueue.async { [weak self] in
      guard let self else { return }
      let session = CineCameraPreviewManager.sharedSession
      session.beginConfiguration()
      session.sessionPreset = .high

      // Keep the shared analysis output attached; replace only the video input.
      for input in session.inputs {
        if let deviceInput = input as? AVCaptureDeviceInput,
           deviceInput.device.hasMediaType(.video) {
          session.removeInput(input)
        }
      }

      let devices = AVCaptureDevice.DiscoverySession(
      deviceTypes: [.builtInWideAngleCamera, .builtInUltraWideCamera, .builtInTelephotoCamera, .builtInDualCamera, .builtInDualWideCamera, .builtInTripleCamera],
      mediaType: .video, position: .unspecified
    ).devices
    let device = devices.first(where: { $0.uniqueID == deviceId }) ??
      devices.first(where: { $0.position == .back }) ?? devices.first

      if let device, let input = try? AVCaptureDeviceInput(device: device), session.canAddInput(input) {
        session.addInput(input)
      }
      if !session.outputs.contains(where: { $0 === self.analysisOutput }),
         session.canAddOutput(self.analysisOutput) {
        session.addOutput(self.analysisOutput)
      }
      if let connection = self.analysisOutput.connection(with: .video), connection.isVideoOrientationSupported {
        connection.videoOrientation = .portrait
      }
      session.commitConfiguration()
      if !session.isRunning { session.startRunning() }
    }
  }

  func captureOutput(_ output: AVCaptureOutput, didOutput sampleBuffer: CMSampleBuffer,
                    from connection: AVCaptureConnection) {
    let now = CFAbsoluteTimeGetCurrent()
    guard now - lastAnalysisTime >= 0.20 else { return }
    lastAnalysisTime = now
    guard let pixelBuffer = CMSampleBufferGetImageBuffer(sampleBuffer) else { return }
    CVPixelBufferLockBaseAddress(pixelBuffer, .readOnly)
    defer { CVPixelBufferUnlockBaseAddress(pixelBuffer, .readOnly) }

    guard CVPixelBufferGetPlaneCount(pixelBuffer) >= 1,
          let base = CVPixelBufferGetBaseAddressOfPlane(pixelBuffer, 0) else { return }
    let width = CVPixelBufferGetWidthOfPlane(pixelBuffer, 0)
    let height = CVPixelBufferGetHeightOfPlane(pixelBuffer, 0)
    let stride = CVPixelBufferGetBytesPerRowOfPlane(pixelBuffer, 0)
    guard width > 0, height > 0,
          CVPixelBufferGetPlaneCount(pixelBuffer) >= 2,
          let chromaBase = CVPixelBufferGetBaseAddressOfPlane(pixelBuffer, 1) else { return }
    let chromaWidth = CVPixelBufferGetWidthOfPlane(pixelBuffer, 1)
    let chromaStride = CVPixelBufferGetBytesPerRowOfPlane(pixelBuffer, 1)

    let bytes = base.assumingMemoryBound(to: UInt8.self)
    let chroma = chromaBase.assumingMemoryBound(to: UInt8.self)
    let count = gridWidth * gridHeight
    var histogram = [Int](repeating: 0, count: 64)
    var redHistogram = [Int](repeating: 0, count: 32)
    var greenHistogram = [Int](repeating: 0, count: 32)
    var blueHistogram = [Int](repeating: 0, count: 32)
    var waveform = [Int](repeating: 0, count: gridWidth * 24)
    var zebra = [Int](repeating: 0, count: count)
    var peaking = [Int](repeating: 0, count: count)
    var falseColour = [Int](repeating: 0, count: count)
    var sum = 0.0
    var shadowCount = 0
    var highlightCount = 0
    var sampleCount = 0
    var previousRow = [Int](repeating: 0, count: gridWidth)

    for gy in 0..<gridHeight {
      let sy = min(height - 1, gy * height / gridHeight + height / (gridHeight * 2))
      for gx in 0..<gridWidth {
        let sx = min(width - 1, gx * width / gridWidth + width / (gridWidth * 2))
        let y = Int(bytes[sy * stride + sx])
        let index = gy * gridWidth + gx
        histogram[min(63, y * 64 / 256)] += 1

        // Approximate BT.601 limited-range YUV-to-RGB conversion.
        let uvX = min(max(0, sx / 2), max(0, chromaWidth - 1))
        let uvY = min(max(0, sy / 2), max(0, CVPixelBufferGetHeightOfPlane(pixelBuffer, 1) - 1))
        let uvOffset = uvY * chromaStride + uvX * 2
        let cb = Double(chroma[uvOffset]) - 128.0
        let cr = Double(chroma[uvOffset + 1]) - 128.0
        let c = max(0.0, Double(y) - 16.0)
        let r = min(255, max(0, Int(1.164 * c + 1.596 * cr)))
        let g = min(255, max(0, Int(1.164 * c - 0.392 * cb - 0.813 * cr)))
        let b = min(255, max(0, Int(1.164 * c + 2.017 * cb)))
        redHistogram[min(31, r * 32 / 256)] += 1
        greenHistogram[min(31, g * 32 / 256)] += 1
        blueHistogram[min(31, b * 32 / 256)] += 1

        let waveY = min(23, max(0, (255 - y) * 24 / 256))
        waveform[waveY * gridWidth + gx] += 1
        sum += Double(y)
        sampleCount += 1
        if y <= 16 { shadowCount += 1 }
        if y >= 235 { highlightCount += 1 }
        zebra[index] = y >= zebraThresholdValue ? 1 : 0

        let band: Int
        if y < 32 { band = 1 }
        else if y < 75 { band = 2 }
        else if y < 170 { band = 3 }
        else if y < 220 { band = 4 }
        else { band = 5 }
        falseColour[index] = band

        let leftX = max(0, sx - max(1, width / gridWidth))
        let rightX = min(width - 1, sx + max(1, width / gridWidth))
        let horizontalEdge = abs(Int(bytes[sy * stride + rightX]) - Int(bytes[sy * stride + leftX]))
        let verticalEdge: Int
        if gy > 0 {
          let prevY = max(0, sy - max(1, height / gridHeight))
          verticalEdge = abs(y - Int(bytes[prevY * stride + sx]))
        } else { verticalEdge = 0 }
        peaking[index] = max(horizontalEdge, verticalEdge) >= focusThresholdValue ? 1 : 0
        previousRow[gx] = y
      }
    }

    let payload: [String: Any] = [
      "cameraId": currentCameraId ?? "",
      "histogram": histogram,
      "redHistogram": redHistogram,
      "greenHistogram": greenHistogram,
      "blueHistogram": blueHistogram,
      "waveform": waveform,
      "zebraMask": zebra,
      "focusPeakingMask": peaking,
      "falseColorMask": falseColour,
      "zebraThreshold": zebraThresholdValue,
      "focusThreshold": focusThresholdValue,
      "overlayWidth": gridWidth,
      "overlayHeight": gridHeight,
      "waveformWidth": gridWidth,
      "waveformHeight": 24,
      "meanLuma": sampleCount > 0 ? sum / Double(sampleCount) : 0,
      "shadowClipPercent": sampleCount > 0 ? Double(shadowCount) * 100.0 / Double(sampleCount) : 0,
      "highlightClipPercent": sampleCount > 0 ? Double(highlightCount) * 100.0 / Double(sampleCount) : 0,
      "sampleCount": sampleCount,
      "timestampMs": Int(Date().timeIntervalSince1970 * 1000)
    ]
    CineCameraAnalysisEmitter.emit(payload)
  }

  // The shared session is owned by the native camera coordinator, not by an individual view.
  // Do not stop it here: the recording module may still be using the same session.
}
