import assert from "node:assert/strict";
import { describe, test } from "node:test";
import windowsTypes from "../ghexpr_windows/src/node-types.json" with {
  type: "json",
};
import mainTypes from "../src/node-types.json" with { type: "json" };
import { issues } from "./support/cst.js";
import { createParser, languages } from "./support/parser.js";

for (const { name, language } of languages) {
  describe(name, () => {
    const nodeTypes = name === "ghexpr" ? mainTypes : windowsTypes;

    test("each issue has a single direct owner and the same range as its outcome and reason", () => {
      const parser = createParser(language);
      function check(node, source) {
        for (const [index, child] of node.children.entries()) {
          if (child.type === "syntax_issue") {
            assert.equal(node.fieldNameForChild(index), "issue", source);
            assert.equal(child.childCount, 1, source);
            const outcome = child.firstNamedChild;
            assert.equal(outcome.childCount, 1, source);
            for (const part of [outcome, outcome.firstNamedChild]) {
              assert.equal(part.startIndex, child.startIndex, source);
              assert.equal(part.endIndex, child.endIndex, source);
            }
          }
          check(child, source);
        }
      }
      for (const source of [
        "",
        "f(,",
        "f(a..b, , (true.x())",
        "a[1e-]",
        "'abc",
        "a = ] ",
        "a.b(,x).",
        "a[!",
      ]) {
        const root = parser.parse(source).rootNode;
        assert.equal(root.hasError, false, source);
        assert.ok(issues(root).length > 0, source);
        check(root, source);
      }
    });

    test("each field lookup returns the first direct child of its owner", () => {
      const parser = createParser(language);
      const fields = new Set(
        nodeTypes.flatMap((node) =>
          "fields" in node ? Object.keys(node.fields ?? {}) : [],
        ),
      );
      function check(node, source) {
        const direct = new Map();
        for (const [index, child] of node.children.entries()) {
          const field = node.fieldNameForChild(index);
          if (field && !direct.has(field)) direct.set(field, child.id);
          check(child, source);
        }
        for (const field of fields) {
          assert.equal(
            node.childForFieldName(field)?.id,
            direct.get(field),
            `${source} ${node.type} ${field}`,
          );
        }
      }
      for (const source of [
        "format('{0}', x)",
        "format('{', x)",
        "format('}",
        "hashFiles('*.js', x)",
        "hashFiles('a",
        "hashFiles('[\udc00]')",
        "f(a[true.b], (c",
      ]) {
        check(parser.parse(source).rootNode, source);
      }
    });

    test("public metadata describes one outcome and one reason for each issue", () => {
      assert.deepEqual(language.nodeTypeInfo, nodeTypes);
      const nodes = new Map(nodeTypes.map((node) => [node.type, node]));
      function children(type) {
        const node = nodes.get(type);
        assert.ok(node && "children" in node && node.children, type);
        return node.children;
      }
      const issue = children("syntax_issue");
      assert.deepEqual(
        issue.types.map((node) => node.type),
        ["incomplete_syntax", "invalid_syntax"],
      );
      for (const node of [
        issue,
        ...issue.types.map(({ type }) => children(type)),
      ]) {
        assert.equal(node.required, true);
        assert.equal(node.multiple, false);
        for (const { type, named } of node.types) {
          assert.equal(named, true);
          assert.ok(nodes.has(type), type);
        }
      }
      for (const type of [
        "expression",
        "binary_expression",
        "unary_expression",
        "property_access",
        "index_access",
        "group",
        "function_call",
        "string",
        "format_field",
        "glob_pattern",
        "glob_set",
        "glob_comment",
        "number",
      ]) {
        const node = nodes.get(type);
        assert.ok(node && "fields" in node && node.fields, type);
        assert.deepEqual(
          node.fields.issue?.types,
          [{ type: "syntax_issue", named: true }],
          type,
        );
      }
    });

    test("expression fields distinguish the prefix and both delimiters in UTF-16", () => {
      const source = `\ufeff \t\${{\r\n'😀''}}'\n}}\t`;
      const root = createParser(language).parse(source).rootNode;
      assert.deepEqual(issues(root), []);
      assert.deepEqual(
        root.children.map((child, index) => [
          root.fieldNameForChild(index),
          child.type,
          child.isNamed,
          child.startIndex,
          child.endIndex,
          child.text,
        ]),
        [
          ["prefix", "$", false, 3, 4, "$"],
          ["opening", "{", false, 4, 5, "{"],
          ["opening", "{", false, 5, 6, "{"],
          ["body", "string", true, 8, 16, "'😀''}}'"],
          ["closing", "}", false, 17, 18, "}"],
          ["closing", "}", false, 18, 19, "}"],
        ],
      );
      assert.deepEqual(root.childForFieldName("closing")?.startPosition, {
        row: 2,
        column: 0,
      });
      const expression = nodeTypes.find((node) => node.type === "expression");
      assert.ok(expression?.fields);
      for (const [field, type] of [
        ["prefix", "$"],
        ["opening", "{"],
        ["closing", "}"],
      ]) {
        assert.deepEqual(expression.fields[field], {
          multiple: field !== "prefix",
          required: false,
          types: [{ type, named: false }],
        });
      }
    });
  });
}
