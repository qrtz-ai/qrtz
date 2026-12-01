// swift-tools-version: 6.0
// QRT bench (dev only, never built into qrtz): the local speech model bake-off for Flow's recogniser.
// Separate package so the shipped helper's FluidAudio pin (native/qrtz-helper) is untouched. See README.md.
import PackageDescription

let package = Package(
    name: "asr-models-bench",
    platforms: [.macOS(.v14)],
    dependencies: [
        .package(url: "https://github.com/FluidInference/FluidAudio.git", exact: "0.18.5"),
        .package(url: "https://github.com/argmaxinc/WhisperKit.git", exact: "1.1.1"),
    ],
    targets: [
        .executableTarget(
            name: "asr-bench",
            dependencies: [
                .product(name: "FluidAudio", package: "FluidAudio"),
                .product(name: "WhisperKit", package: "WhisperKit"),
            ],
            swiftSettings: [.swiftLanguageMode(.v5)]
        )
    ]
)
