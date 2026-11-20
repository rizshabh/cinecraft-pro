import Foundation
import React

@objc(CineCameraAnalysisEmitter)
class CineCameraAnalysisEmitter: RCTEventEmitter {
  private static let notificationName = Notification.Name("CineCameraFrameAnalysisNotification")
  private static let horizonNotificationName = Notification.Name("CineCameraHorizonNotification")
  private var observer: NSObjectProtocol?
  private var horizonObserver: NSObjectProtocol?

  override static func requiresMainQueueSetup() -> Bool { true }

  override func supportedEvents() -> [String]! {
    return ["CineCameraFrameAnalysis", "CineCameraHorizon"]
  }

  override func startObserving() {
    observer = NotificationCenter.default.addObserver(
      forName: Self.notificationName, object: nil, queue: .main
    ) { [weak self] notification in
      if let payload = notification.userInfo {
        self?.sendEvent(withName: "CineCameraFrameAnalysis", body: payload)
      }
    }
    horizonObserver = NotificationCenter.default.addObserver(
      forName: Self.horizonNotificationName, object: nil, queue: .main
    ) { [weak self] notification in
      if let payload = notification.userInfo {
        self?.sendEvent(withName: "CineCameraHorizon", body: payload)
      }
    }
  }

  override func stopObserving() {
    if let observer { NotificationCenter.default.removeObserver(observer) }
    if let horizonObserver { NotificationCenter.default.removeObserver(horizonObserver) }
    observer = nil
    horizonObserver = nil
  }

  @objc static func emit(_ payload: [String: Any]) {
    NotificationCenter.default.post(name: notificationName, object: nil, userInfo: payload)
  }

  @objc static func emitHorizon(_ payload: [String: Any]) {
    NotificationCenter.default.post(name: horizonNotificationName, object: nil, userInfo: payload)
  }

  deinit { stopObserving() }
}
