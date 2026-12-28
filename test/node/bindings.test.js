import assert from "node:assert/strict";
import { test } from "node:test";
import { ghexpr, ghexpr_windows } from "@konomanoasa/tree-sitter-ghexpr";
import Parser from "tree-sitter";

const source = "hashFiles('src\\*.js')";
const cases = [
  {
    name: "ghexpr",
    language: ghexpr,
    expected: [["string.escape", "glob_escape", "\\*"]],
  },
  {
    name: "ghexpr_windows",
    language: ghexpr_windows,
    expected: [
      ["punctuation.delimiter", "glob_separator", "\\"],
      ["character.special", "glob_star", "*"],
    ],
  },
];

for (const { name, language, expected } of cases) {
  test(`Node.js ${name} parses its syntax with the scanner and exposes node metadata and highlights`, () => {
    const parser = new Parser();
    parser.setLanguage(language);
    assert.equal(parser.getLanguage(), language);
    const root = parser.parse(source).rootNode;
    assert.equal(root.type, "expression");
    assert.equal(root.hasError, false);
    assert.equal(root.text, source);
    assert.equal(root.descendantsOfType("syntax_issue").length, 0);
    assert.ok(
      language.nodeTypeInfo.some(
        (node) => node.type === "glob_pattern" && node.named,
      ),
    );
    const query = new Parser.Query(language, language.HIGHLIGHTS_QUERY);
    assert.deepEqual(
      query
        .captures(root)
        .filter(({ node }) => node.startIndex >= 14 && node.endIndex <= 16)
        .map(({ name, node }) => [name, node.type, node.text]),
      expected,
    );
  });
}
