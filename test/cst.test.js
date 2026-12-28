import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import windowsTypes from "../ghexpr_windows/src/node-types.json" with {
  type: "json",
};
import { createTreeSitter } from "../scripts/tree-sitter.js";
import mainTypes from "../src/node-types.json" with { type: "json" };
import { issues } from "./support/cst.js";
import { createParser, languages } from "./support/parser.js";

const commandTimeoutMs = 30_000;

for (const { name, scope, language } of languages) {
  describe(name, () => {
    const nodeTypes = name === "ghexpr" ? mainTypes : windowsTypes;

    test("UTF-8 decoding reports original byte ranges and preserves string boundaries", () => {
      using runner = createTreeSitter();
      const path = join(runner.directory, "expression.txt");
      function parseCst(input) {
        writeFileSync(path, input);
        const result = runner.run(
          [
            "parse",
            "--config-path",
            runner.configPath,
            "--scope",
            scope,
            "--encoding",
            "utf8",
            "--cst",
            path,
          ],
          { timeout: commandTimeoutMs },
        );
        assert.ifError(result.error);
        assert.equal(result.status, 0, result.stdout + result.stderr);
        return result.stdout
          .trim()
          .split(/\r?\n/)
          .map((line) => line.replace(/\s+/g, " ").split(" `")[0]);
      }

      assert.deepEqual(parseCst(Buffer.from([0xc3])), [
        "0:0 - 0:1 expression",
        "0:0 - 0:1 issue: syntax_issue",
        "0:0 - 0:1 invalid_syntax",
        "0:0 - 0:1 invalid_encoding",
      ]);
      const input = Buffer.concat([
        Buffer.from("\uFEFF'😀"),
        Buffer.from([0xff]),
        Buffer.from("\uFFFD\0'"),
      ]);
      assert.deepEqual(parseCst(input), [
        "0:3 - 0:14 expression",
        "0:3 - 0:14 body: string",
        '0:3 - 0:4 "\'"',
        "0:4 - 0:8 string_content",
        "0:8 - 0:9 issue: syntax_issue",
        "0:8 - 0:9 invalid_syntax",
        "0:8 - 0:9 invalid_encoding",
        "0:9 - 0:13 string_content",
        '0:13 - 0:14 "\'"',
      ]);
      const glob = Buffer.concat([
        Buffer.from("hashFiles('😀\0"),
        Buffer.from([0xff]),
        Buffer.from("/*.go\r\n?')"),
      ]);
      assert.deepEqual(
        parseCst(glob).filter((line) =>
          / (glob_text|glob_separator|glob_star|glob_newline|glob_question|invalid_encoding)$/.test(
            line,
          ),
        ),
        [
          "0:11 - 0:16 glob_text",
          "0:16 - 0:17 invalid_encoding",
          "0:17 - 0:18 glob_separator",
          "0:18 - 0:19 glob_star",
          "0:19 - 0:22 glob_text",
          "0:22 - 1:0 glob_newline",
          "1:0 - 1:1 glob_question",
        ],
      );
      const format = Buffer.concat([
        Buffer.from("format('😀{0"),
        Buffer.from([0xfe]),
        Buffer.from("}',x)"),
      ]);
      assert.deepEqual(
        parseCst(format).filter((line) =>
          / (format_field|format_index|invalid_encoding)$/.test(line),
        ),
        [
          "0:12 - 0:16 format_field",
          "0:13 - 0:14 index: format_index",
          "0:14 - 0:15 invalid_encoding",
        ],
      );
    });

    test("UTF-16 positions include the initial BOM and retain CR LF NUL and supplementary text", () => {
      const source = "\ufeff'😀\0\r\n\ufeff\uFFFD'";
      const root = createParser(language).parse(source).rootNode;
      assert.equal(root.startIndex, 1);
      assert.equal(root.endIndex, source.length);
      const text = root.firstNamedChild?.firstNamedChild;
      assert.ok(text);
      assert.equal(text.type, "string_content");
      assert.equal(text.text, "😀\0\r\n\ufeff\uFFFD");
      assert.deepEqual(text.startPosition, { row: 0, column: 2 });
      assert.deepEqual(text.endPosition, { row: 1, column: 2 });
      assert.deepEqual(issues(root), []);
    });

    test("unpaired surrogates remain distinct from valid pairs across input chunks", () => {
      const parser = createParser(language);
      const source = "'a😀b'";
      for (let size = 1; size <= source.length; size++) {
        const root = parser.parse((index) =>
          source.slice(index, index + size),
        ).rootNode;
        assert.equal(root.hasError, false);
        assert.deepEqual(issues(root), []);
        assert.equal(root.firstNamedChild?.firstNamedChild?.endIndex, 5);
      }
      for (const { input, owner, start, end } of [
        { input: "\udc00", owner: "expression", start: 0, end: 1 },
        { input: "x == \ud800", owner: "binary_expression", start: 5, end: 6 },
        { input: "1e-\udc00", owner: "number", start: 3, end: 4 },
        { input: "a.\udc00", owner: "property_access", start: 2, end: 3 },
        { input: "'a\ud800\ud800b'", owner: "string", start: 2, end: 4 },
      ]) {
        assert.deepEqual(issues(parser.parse(input).rootNode), [
          [owner, "invalid_syntax", "invalid_encoding", start, end],
        ]);
      }
    });

    test("anonymous delimiters and operators keep their fields and exact source ranges", () => {
      const source = "f(!a.b[0], 'x') != (y)";
      const root = createParser(language).parse(source).rootNode;
      const leaves = [];
      function visit(node) {
        node.children.forEach((child, index) => {
          if (!child.isNamed)
            leaves.push([
              node.fieldNameForChild(index),
              child.text,
              child.startIndex,
              child.endIndex,
            ]);
          else visit(child);
        });
      }
      visit(root);
      assert.deepEqual(leaves, [
        ["opening", "(", 1, 2],
        ["operator", "!", 2, 3],
        ["operator", ".", 4, 5],
        ["opening", "[", 6, 7],
        ["closing", "]", 8, 9],
        [undefined, ",", 9, 10],
        ["opening", "'", 11, 12],
        ["closing", "'", 13, 14],
        ["closing", ")", 14, 15],
        ["operator", "!=", 16, 18],
        ["opening", "(", 19, 20],
        ["closing", ")", 21, 22],
      ]);
    });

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

    test("delimiting a complete expression leaves the body and its relative positions intact", () => {
      const parser = createParser(language);
      function compare(left, right, offset) {
        assert.equal(left.type, right.type);
        assert.equal(left.isNamed, right.isNamed);
        assert.equal(left.startIndex + offset, right.startIndex);
        assert.equal(left.endIndex + offset, right.endIndex);
        assert.equal(left.childCount, right.childCount);
        if (!left.childCount) assert.equal(left.text, right.text);
        left.children.forEach((child, i) => {
          assert.equal(left.fieldNameForChild(i), right.fieldNameForChild(i));
          compare(child, right.child(i), offset);
        });
      }
      for (const source of [
        "github.ref == 'main'",
        "!contains(github.event.issue.labels.*.name, '}}') && (a[0x10] != null)",
        `'😀\${{''}}' ==\n'abc' || x[*].true`,
        "1.5e-2 < +Infinity",
      ]) {
        const bare = parser.parse(source).rootNode;
        const wrapped = parser.parse(`\${{${source}}}`).rootNode;
        assert.equal(bare.childCount, 1);
        assert.equal(wrapped.childCount, 6);
        for (const root of [bare, wrapped]) {
          assert.equal(root.hasError, false, source);
          assert.deepEqual(issues(root), [], source);
        }
        compare(
          bare.childForFieldName("body"),
          wrapped.childForFieldName("body"),
          3,
        );
      }
    });

    test("glob lines and format fields preserve source positions across UTF-16 chunks", () => {
      const parser = createParser(language);
      const glob = "hashFiles('😀\0\r\n  #x\n\n*.go \t')";
      const format = "format('😀\0{00}\udc00', x)";
      for (const size of [1, 2, 7, glob.length]) {
        const root = parser.parse((index) =>
          glob.slice(index, index + size),
        ).rootNode;
        assert.equal(root.hasError, false);
        assert.deepEqual(issues(root), []);
        const string = root.descendantsOfType("string")[0];
        assert.deepEqual(
          string.namedChildren.map((node) => [
            node.type,
            node.text,
            node.startIndex,
            node.endIndex,
          ]),
          [
            ["glob_pattern", "😀\0", 11, 14],
            ["glob_newline", "\r\n", 14, 16],
            ["glob_whitespace", "  ", 16, 18],
            ["glob_pattern", "#x", 18, 20],
            ["glob_newline", "\n", 20, 21],
            ["glob_newline", "\n", 21, 22],
            ["glob_pattern", "*.go", 22, 26],
            ["glob_whitespace", " \t", 26, 28],
          ],
        );
        assert.deepEqual(
          string.descendantsOfType("glob_star")[0].startPosition,
          { row: 3, column: 0 },
        );
        const body = parser.parse((index) =>
          format.slice(index, index + size),
        ).rootNode;
        assert.deepEqual(issues(body), [
          ["string", "invalid_syntax", "invalid_encoding", 15, 16],
        ]);
        const field = body.descendantsOfType("format_field")[0];
        assert.deepEqual(
          field.children.map((node, i) => [
            field.fieldNameForChild(i),
            node.text,
            node.startIndex,
            node.endIndex,
          ]),
          [
            ["opening", "{", 11, 12],
            ["index", "00", 12, 14],
            ["closing", "}", 14, 15],
          ],
        );
      }
    });
  });
}
