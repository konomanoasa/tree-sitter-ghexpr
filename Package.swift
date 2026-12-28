// swift-tools-version: 6.0

import PackageDescription

let package = Package(
  name: "TreeSitterGhexpr",
  products: [
    .library(name: "TreeSitterGhexpr", targets: ["TreeSitterGhexpr"])
  ],
  dependencies: [
    .package(
      url: "https://github.com/tree-sitter/swift-tree-sitter", exact: "0.10.0")
  ],
  targets: [
    .target(
      name: "TreeSitterGhexpr",
      path: ".",
      sources: [
        "src/parser.c", "src/scanner.c",
        "ghexpr_windows/src/parser.c", "ghexpr_windows/src/scanner.c",
      ],
      resources: [.copy("bindings/swift/queries")],
      publicHeadersPath: "bindings/swift",
      cSettings: [.headerSearchPath("src")]
    ),
    .testTarget(
      name: "TreeSitterGhexprTests",
      dependencies: [
        "TreeSitterGhexpr",
        .product(name: "SwiftTreeSitter", package: "swift-tree-sitter"),
      ],
      path: "test/swift",
      exclude: ["build.test.js"]
    ),
  ],
  cLanguageStandard: .c17
)
