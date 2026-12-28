import Foundation
import SwiftTreeSitter
import TreeSitterGhexpr
import XCTest

final class TreeSitterGhexprTests: XCTestCase {
  func testGhexprHighlightsGlobBackslashes() throws {
    try checkExpression(
      Language(language: tree_sitter_ghexpr()), grammar: "ghexpr",
      expected: ["string.escape": NSRange(location: 14, length: 2)])
  }

  func testGhexprWindowsHighlightsGlobBackslashes() throws {
    try checkExpression(
      Language(language: tree_sitter_ghexpr_windows()),
      grammar: "ghexpr_windows",
      expected: [
        "punctuation.delimiter": NSRange(location: 14, length: 1),
        "character.special": NSRange(location: 15, length: 1),
      ])
  }

  private func checkExpression(
    _ language: Language, grammar: String, expected: [String: NSRange]
  ) throws {
    let source = #"hashFiles('src\*.js')"#
    let parser = Parser()
    try parser.setLanguage(language)
    let tree = try XCTUnwrap(parser.parse(source))
    let root = try XCTUnwrap(tree.rootNode)
    XCTAssertEqual(root.nodeType, "expression")
    XCTAssertFalse(root.hasError)
    XCTAssertEqual(root.range, NSRange(location: 0, length: source.utf16.count))

    let query = try Query(
      language: language, data: bundledHighlights(for: grammar))
    let highlights = query.execute(in: tree).resolve(
      with: .init(string: source)
    ).highlights()
    let selected = highlights.filter { (14..<16).contains($0.range.location) }
    XCTAssertEqual(selected.count, expected.count)
    for (name, range) in expected {
      XCTAssertEqual(selected.filter { $0.name == name }.map(\.range), [range])
    }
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
