import Foundation
import SwiftTreeSitter
import TreeSitterGhexpr
import XCTest

final class TreeSitterGhexprTests: XCTestCase {
  func testGhexprParsesEmptyInputAndRunsHighlights() throws {
    try checkLanguage(
      Language(language: tree_sitter_ghexpr()), grammar: "ghexpr")
  }

  func testGhexprWindowsParsesEmptyInputAndRunsHighlights() throws {
    try checkLanguage(
      Language(language: tree_sitter_ghexpr_windows()),
      grammar: "ghexpr_windows")
  }

  private func checkLanguage(_ language: Language, grammar: String) throws {
    let parser = Parser()
    try parser.setLanguage(language)
    let tree = try XCTUnwrap(parser.parse(""))
    _ = try XCTUnwrap(tree.rootNode)

    let query = try Query(
      language: language, data: bundledHighlights(for: grammar))
    for _ in query.execute(in: tree) {}
  }

  private func bundledHighlights(for grammar: String) throws -> Data {
    #if os(macOS)
      let runner = Bundle(for: Self.self).bundleURL
    #else
      let runner = URL(fileURLWithPath: CommandLine.arguments[0])
        .resolvingSymlinksInPath()
    #endif
    let products = runner.deletingLastPathComponent()
    let entries = try FileManager.default.contentsOfDirectory(
      at: products, includingPropertiesForKeys: nil)
    let target = "TreeSitterGhexpr"
    let resources = try XCTUnwrap(
      entries.first {
        $0.deletingPathExtension().lastPathComponent.hasSuffix("_\(target)")
      },
      "Missing \(target) resources in \(products.path)")
    let root = Bundle(url: resources)?.resourceURL ?? resources
    return try Data(
      contentsOf: root.appendingPathComponent(
        "queries/\(grammar)/highlights.scm"))
  }
}
