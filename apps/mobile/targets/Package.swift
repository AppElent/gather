// swift-tools-version:5.10
// The watch app's Foundation-only core (`watch/Core/`), as a package so its
// unit tests run on the Mac with `pnpm --filter @gather/mobile watch:test` (APP-654,
// docs/runbooks/mobile-verification.md). The watch target compiles the same
// files through `@bacons/apple-targets`; this package is only for tests and
// is not part of any build.
import PackageDescription

let package = Package(
  name: "GatherWatchCore",
  platforms: [.macOS(.v14)],
  targets: [
    .target(name: "GatherWatchCore", path: "watch/Core"),
    .testTarget(
      name: "GatherWatchCoreTests", dependencies: ["GatherWatchCore"], path: "watch-core-tests",
      // `cards.json`: every format as the server encodes it (APP-657).
      resources: [.copy("Fixtures")]),
  ]
)
