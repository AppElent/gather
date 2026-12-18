// swift-tools-version:5.10
// The watch app's Foundation-only core (`watch-core/`), and the iPhone
// widgets' (`widgets/core/`, APP-1256), as a package so their unit tests run
// on the Mac with `pnpm --filter @gather/mobile watch:test` (APP-654,
// docs/runbooks/mobile-verification.md). The targets compile the same files
// through `@bacons/apple-targets`; this package is only for tests and is not
// part of any build.
import PackageDescription

let package = Package(
  name: "GatherWatchCore",
  platforms: [.macOS(.v14)],
  targets: [
    .target(name: "GatherWatchCore", path: "watch-core"),
    .testTarget(
      name: "GatherWatchCoreTests", dependencies: ["GatherWatchCore"], path: "watch-core-tests",
      // `cards.json`: every format as the server encodes it (APP-657).
      resources: [.copy("Fixtures")]),
    .target(name: "GatherHomeWidgetsCore", path: "widgets/core"),
    .testTarget(
      name: "GatherHomeWidgetsCoreTests", dependencies: ["GatherHomeWidgetsCore"], path: "home-widgets-tests"),
  ]
)
