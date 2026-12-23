// swift-tools-version:5.9
import PackageDescription

// 「新しいバージョンが公開されています」の帯。Costra 以外のアプリでもそのまま使える。
let package = Package(
    name: "UpdateBanner",
    defaultLocalization: "ja",
    platforms: [.iOS(.v17)],
    products: [
        .library(name: "UpdateBanner", targets: ["UpdateBanner"]),
    ],
    targets: [
        .target(name: "UpdateBanner"),
        .testTarget(name: "UpdateBannerTests", dependencies: ["UpdateBanner"]),
    ]
)
