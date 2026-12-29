import assert from "node:assert/strict";
import { test } from "node:test";
import { ghexpr, ghexpr_windows } from "@konomanoasa/tree-sitter-ghexpr";
import Parser from "tree-sitter";

const cases = [
  { name: "ghexpr", language: ghexpr },
  { name: "ghexpr_windows", language: ghexpr_windows },
];

for (const { name, language } of cases) {
  test(`Node.js parses empty input and runs the bundled highlights query for ${name}`, () => {
    const parser = new Parser();
    parser.setLanguage(language);
    assert.equal(parser.getLanguage(), language);
    const root = parser.parse("").rootNode;
    assert.ok(root);
    assert.ok(language.nodeTypeInfo.length > 0);
    const query = new Parser.Query(language, language.HIGHLIGHTS_QUERY);
    query.captures(root);
  });
}
