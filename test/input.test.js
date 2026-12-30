import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { createTreeSitter } from "../scripts/tree-sitter.js";
import { issues, snapshot } from "./support/cst.js";
import { createParser, languages } from "./support/parser.js";

const commandTimeoutMs = 30_000;

for (const { name, scope, language } of languages) {
  describe(name, () => {
    test("UTF-8 decoding reports original byte ranges and preserves string boundaries", () => {
      using runner = createTreeSitter();
      const path = join(runner.directory, "expression.txt");
      function parseUtf8(input) {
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

      assert.deepEqual(parseUtf8(Buffer.from([0xc3])), [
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
      assert.deepEqual(parseUtf8(input), [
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
        parseUtf8(glob).filter((line) =>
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
        parseUtf8(format).filter((line) =>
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
      const expectedTree = snapshot(parser.parse(source).rootNode);
      for (let size = 1; size <= source.length; size++) {
        const root = parser.parse((index) =>
          source.slice(index, index + size),
        ).rootNode;
        assert.deepEqual(snapshot(root), expectedTree, `chunk size ${size}`);
        assert.equal(root.hasError, false);
        assert.deepEqual(issues(root), []);
        assert.equal(root.firstNamedChild?.firstNamedChild?.endIndex, 5);
      }
      for (const { input, owner, start, end } of [
        { input: "\udc00", owner: "expression", start: 0, end: 1 },
        { input: "x == \ud800", owner: "binary_expression", start: 5, end: 6 },
        { input: "1e-\udc00", owner: "number", start: 3, end: 4 },
        { input: "0x\udc00a", owner: "number", start: 2, end: 3 },
        { input: "a.\udc00", owner: "property_access", start: 2, end: 3 },
        { input: "a.\udc00b", owner: "property_access", start: 2, end: 3 },
        {
          input: `\${{a.\udc00}}`,
          owner: "property_access",
          start: 5,
          end: 6,
        },
        {
          input: "format('{0\udc001}')",
          owner: "format_field",
          start: 10,
          end: 11,
        },
        {
          input: "hashFiles('[\udc00\udc00]')",
          owner: "glob_set",
          start: 12,
          end: 14,
        },
        { input: "'a\ud800\ud800b'", owner: "string", start: 2, end: 4 },
      ]) {
        assert.deepEqual(issues(parser.parse(input).rootNode), [
          [owner, "invalid_syntax", "invalid_encoding", start, end],
        ]);
      }
    });

    test("supplementary characters stay inside one malformed token across input chunks", () => {
      const parser = createParser(language);
      for (const { source, owner, reason, start, end } of [
        {
          source: "1😀x",
          owner: "number",
          reason: "invalid_number",
          start: 1,
          end: 4,
        },
        {
          source: "a.0😀x == b",
          owner: "property_access",
          reason: "invalid_property",
          start: 2,
          end: 6,
        },
      ])
        for (let size = 1; size <= source.length; size++)
          assert.deepEqual(
            issues(
              parser.parse((index) => source.slice(index, index + size))
                .rootNode,
            ),
            [[owner, "invalid_syntax", reason, start, end]],
            `${source} chunk size ${size}`,
          );
    });

    test("included ranges end the input and join a token that continues in the next range", () => {
      const parser = createParser(language);
      function parseRanges(source, ...ranges) {
        return parser.parse(source, null, {
          includedRanges: ranges.map(([startIndex, endIndex]) => ({
            startIndex,
            endIndex,
            startPosition: { row: 0, column: startIndex },
            endPosition: { row: 0, column: endIndex },
          })),
        }).rootNode;
      }

      const root = parseRanges("if: a == }} ) b", [4, 8]);
      assert.deepEqual([root.startIndex, root.endIndex], [4, 8]);
      assert.deepEqual(issues(root), [
        ["binary_expression", "incomplete_syntax", "missing_operand", 8, 8],
      ]);
      const joined = parseRanges("a =)] = b", [0, 3], [6, 9]);
      assert.deepEqual(issues(joined), []);
      const operator = joined.firstNamedChild?.childForFieldName("operator");
      assert.deepEqual(
        [operator?.type, operator?.startIndex, operator?.endIndex],
        ["==", 2, 7],
      );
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
