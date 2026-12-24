// Added to the app target by `plugins/with-headless-react-native.js` (APP-1902).
internal import Expo
internal import EXUpdates
internal import ExpoModulesCore
import React
import UIKit

/**
 Starts React Native without a window when iOS launches Gather in the background, so the
 widgets' background refresh (`gather-home-widgets-refresh`, APP-1839) can run after iOS
 killed the app.

 Under the scene life cycle React Native starts in `ExpoAppSceneDelegate.scene(_:willConnectTo:)`,
 and iOS connects no scene when it launches a killed app for a `BGProcessingTask`. Without
 JavaScript, `expo-task-manager` queues the task and the run expires. Here the React host starts
 instead: the bundle runs `index.ts`, which defines the task, and the queued run goes through.

 When a scene connects later it reuses this host: `RCTRootViewFactory` creates a host only when it
 has none, so the app gets one JavaScript runtime and one React root.

 The bundle is the one the scene would load. With expo-updates on, the scene's handler
 (`ExpoUpdatesReactDelegateHandler`) asks the controller for its launch asset, and a controller
 starts only once; so this starts it, loads that asset, and holds a scene that connects in the
 meantime until the host is up. Debug builds skip all of it: the dev launcher picks their bundle.
 */
@MainActor
final class HeadlessReactNative: NSObject, AppControllerDelegate {
  static let shared = HeadlessReactNative()

  /// A launch that connects no scene in this time is a background launch.
  private static let sceneGrace: TimeInterval = 1

  /// `-GatherHeadlessStart` starts the host just before the first scene connects, for testing the
  /// handover in a release build on the simulator, where iOS never launches an app in the background.
  private static let forced = ProcessInfo.processInfo.arguments.contains("-GatherHeadlessStart")

  private weak var factory: RCTReactNativeFactory?
  private var sceneConnected = false
  private var started = false
  private var startedUpdates = false
  private var waitingForUpdates = false
  private var waitingScenes: [() -> Void] = []
  private var headlessHost: ObjectIdentifier?

  /// From `application(_:didFinishLaunchingWithOptions:)`, once the factory exists.
  func scheduleStart(_ application: UIApplication, factory: RCTReactNativeFactory) {
#if !DEBUG
    self.factory = factory
    if Self.forced { return }
    DispatchQueue.main.asyncAfter(deadline: .now() + Self.sceneGrace) {
      guard !self.sceneConnected, application.applicationState == .background else { return }
      self.start()
    }
#endif
  }

  /// From the scene delegate: runs `connect` now, or once the host started here is up.
  func sceneWillConnect(_ connect: @escaping () -> Void) {
#if !DEBUG
    if Self.forced, !sceneConnected { start() }
#endif
    sceneConnected = true
    if started {
      NSLog("[HeadlessReactNative] A scene connects to the host started without one")
    }
    if waitingForUpdates {
      waitingScenes.append(connect)
    } else {
      connect()
    }
  }

  /// From the scene delegate, after `super` connected the scene.
  func sceneDidConnect() {
    // A launch without an asset leaves the scene's handler waiting for a start this took; it
    // then falls back to the embedded bundle, as the host here did.
    if startedUpdates, AppController.sharedInstance.launchAssetUrl() == nil {
      startedUpdates = false
      let handler = ExpoAppDelegateSubscriberRepository.reactDelegateHandlers
        .compactMap { $0 as? ExpoUpdatesReactDelegateHandler }
        .first
      handler?.appController(AppController.sharedInstance, didStartWithSuccess: false)
    }
    // The evidence for one React root (docs/runbooks/mobile-verification.md).
    guard started, let headlessHost, let factory else { return }
    let host = (factory.rootViewFactory.value(forKey: "reactHost") as AnyObject?).map(ObjectIdentifier.init)
    NSLog(host == headlessHost
      ? "[HeadlessReactNative] The scene's surface runs on the host started without one"
      : "[HeadlessReactNative] The scene started a second React host")
  }

  private func start() {
    // `reactHost` is hidden from Swift (`RCTHost` is Objective-C++), hence KVC.
    guard !started, let factory, factory.rootViewFactory.value(forKey: "reactHost") == nil else { return }
    started = true
    NSLog("[HeadlessReactNative] Starting React Native without a scene")

    AppController.initializeWithoutStarting()
    let controller = AppController.sharedInstance
    guard controller.isActiveController else {
      NSLog("[HeadlessReactNative] Updates off: loading the embedded bundle")
      startHost(bundleURL: nil)
      return
    }
    // Started by a scene that is connecting: it brings React Native up itself.
    guard !controller.isStarted else { return }
    NSLog("[HeadlessReactNative] Waiting for expo-updates to pick the bundle")
    startedUpdates = true
    waitingForUpdates = true
    controller.delegate = self
    controller.start()
  }

  // MARK: AppControllerDelegate

  nonisolated func appController(
    _ appController: AppControllerInterface,
    didStartWithSuccess success: Bool
  ) {
    // expo-updates calls this on the main queue.
    MainActor.assumeIsolated {
      NSLog("[HeadlessReactNative] expo-updates started (success: \(success)); starting the host")
      startHost(bundleURL: success ? appController.launchAssetUrl() : nil)
      waitingForUpdates = false
      let scenes = waitingScenes
      waitingScenes = []
      scenes.forEach { $0() }
    }
  }

  // MARK: Internals

  /// Starts the host the scene will reuse. `nil` keeps the delegate's bundle (the embedded one).
  private func startHost(bundleURL: URL?) {
    guard let factory else { return }
    let rootViewFactory = factory.rootViewFactory
    if let bundleURL,
      let configuration = rootViewFactory.value(forKey: "_configuration") as? RCTRootViewFactoryConfiguration {
      // As `ExpoReactNativeFactory.recreateRootView(withBundleURL:...)` does for the scene.
      configuration.bundleURLBlock = { bundleURL }
    }
    rootViewFactory.initializeReactHost(
      launchOptions: nil,
      bundleConfiguration: ExpoBundleConfiguration.configuration(
        bundleURL: bundleURL ?? factory.delegate?.bundleURL()
      ),
      // Not `RCTDevMenuConfiguration.default()`: release builds have no dev menu, and it returns nil
      // there behind a non-optional Swift type. The host reads the value only with a dev menu.
      devMenuConfiguration: factory.devMenuConfiguration ?? RCTDevMenuConfiguration()
    )
    headlessHost = (rootViewFactory.value(forKey: "reactHost") as AnyObject?).map(ObjectIdentifier.init)
  }
}
