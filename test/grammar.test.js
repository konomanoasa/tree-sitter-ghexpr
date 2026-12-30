import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { issues } from "./support/cst.js";
import { createParser, languages } from "./support/parser.js";

for (const { name, language } of languages) {
  describe(name, () => {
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

    test("operator pairs respect precedence and left association at equal precedence", () => {
      const parser = createParser(language);
      const levels = [["||"], ["&&"], ["==", "!="], ["<", "<=", ">", ">="]];
      for (const first of levels.flat())
        for (const second of levels.flat()) {
          const source = `a ${first} b ${second} c`;
          const root = parser.parse(source).rootNode;
          assert.deepEqual(issues(root), [], source);
          const node = root.childForFieldName("body");
          assert.ok(node);
          const precedence = (op) =>
            levels.findIndex((level) => level.includes(op));
          const left = precedence(first) >= precedence(second);
          assert.equal(
            node.childForFieldName("operator")?.startIndex,
            left ? 5 + first.length : 2,
            source,
          );
          assert.equal(
            node.childForFieldName(left ? "left" : "right")?.type,
            "binary_expression",
            source,
          );
        }
    });

    test("an outer argument separator closes incomplete inner structures at the same position", () => {
      const source = "f((a[0, b)";
      const root = createParser(language).parse(source).rootNode;
      const call = root.childForFieldName("body");
      assert.ok(call);
      assert.deepEqual(issues(root), [
        ["index_access", "invalid_syntax", "missing_index_close", 6, 6],
        ["group", "invalid_syntax", "missing_group_close", 6, 6],
      ]);
      assert.deepEqual(
        call.childrenForFieldName("argument").map((node) => node.text),
        ["(a[0", "b"],
      );
      assert.equal(call.childForFieldName("closing")?.startIndex, 9);
      assert.equal(call.child(3)?.type, ",");
    });

    test("a real closing bracket remains available after a missing call close", () => {
      const root = createParser(language).parse("a[ f(x ]").rootNode;
      assert.deepEqual(issues(root), [
        ["function_call", "invalid_syntax", "missing_call_close", 7, 7],
      ]);
      assert.equal(
        root.firstNamedChild?.childForFieldName("closing")?.text,
        "]",
      );
    });

    test("numeric boundaries distinguish unfinished digits from malformed source", () => {
      const parser = createParser(language);
      for (const { source, reason, start, end } of [
        { source: "0O17", reason: "invalid_number", start: 0, end: 2 },
        { source: "0b11", reason: "invalid_number", start: 1, end: 4 },
        { source: "0o178", reason: "invalid_number", start: 4, end: 5 },
        { source: "-0x1", reason: "invalid_number", start: 2, end: 4 },
        { source: "1_2", reason: "invalid_number", start: 1, end: 3 },
        { source: "-NaN", reason: "invalid_number", start: 1, end: 4 },
        { source: "1e- ", reason: "missing_digits", start: 3, end: 3 },
        { source: "+Inf ", reason: "invalid_number", start: 1, end: 4 },
        { source: "-Ix.y$", reason: "invalid_number", start: 1, end: 6 },
      ]) {
        assert.deepEqual(
          issues(parser.parse(source).rootNode),
          [["number", "invalid_syntax", reason, start, end]],
          source,
        );
      }
      for (const source of ["-", ".", "-.", "0x", "1E+"]) {
        assert.deepEqual(
          issues(parser.parse(source).rootNode),
          [
            [
              "number",
              "incomplete_syntax",
              "missing_digits",
              source.length,
              source.length,
            ],
          ],
          source,
        );
      }
    });

    test("layout cannot consume a missing token or become a spurious error after recovery", () => {
      const parser = createParser(language);
      for (const source of ["", " \r\n\t"]) {
        assert.deepEqual(issues(parser.parse(source).rootNode), [
          [
            "expression",
            "incomplete_syntax",
            "missing_expression",
            source.length,
            source.length,
          ],
        ]);
      }
      for (const char of ["\0", "\ufeff", "\u00a0", "\v", "\f", "\u3000"]) {
        assert.deepEqual(issues(parser.parse(`a${char}`).rootNode), [
          ["expression", "invalid_syntax", "invalid_character", 1, 2],
        ]);
      }
      const root = parser.parse("a \t] \r\n").rootNode;
      assert.equal(root.hasError, false);
      assert.deepEqual(issues(root), [
        ["expression", "invalid_syntax", "unexpected_closing", 3, 4],
      ]);
    });

    test("a sign next to a number starts a new argument after a missing comma", () => {
      const parser = createParser(language);
      for (const number of ["-1", "+.5", "-Infinity"]) {
        const source = `f(a ${number})`;
        const root = parser.parse(source).rootNode;
        assert.deepEqual(
          issues(root),
          [["function_call", "invalid_syntax", "missing_separator", 4, 4]],
          source,
        );
        assert.deepEqual(
          root.firstNamedChild
            ?.childrenForFieldName("argument")
            .map((node) => node.text),
          ["a", number],
          source,
        );
      }
    });

    test("the closing delimiter stops property, number and operand recovery before either brace", () => {
      const parser = createParser(language);
      for (const [body, owner, reason] of [
        ["a.", "property_access", "missing_property"],
        ["1e-", "number", "missing_digits"],
        ["0x", "number", "missing_digits"],
        ["!", "unary_expression", "missing_operand"],
        ["(a", "group", "missing_group_close"],
      ]) {
        const source = `\${{${body}}}`;
        const root = parser.parse(source).rootNode;
        const end = source.length - 2;
        assert.deepEqual(
          issues(root),
          [[owner, "invalid_syntax", reason, end, end]],
          source,
        );
        assert.equal(
          root.childForFieldName("closing")?.startIndex,
          end,
          source,
        );
      }
    });

    test("a single brace at the end leaves inner structures open for more input", () => {
      const parser = createParser(language);
      const open = "incomplete_syntax";
      for (const { source, expected } of [
        {
          source: `\${{}`,
          expected: [
            ["expression", open, "missing_expression", 3, 3],
            ["expression", open, "invalid_expression_close", 3, 4],
          ],
        },
        {
          source: `\${{!}`,
          expected: [
            ["unary_expression", open, "missing_operand", 4, 4],
            ["expression", open, "invalid_expression_close", 4, 5],
          ],
        },
        {
          source: `\${{f(a[}`,
          expected: [
            ["index_access", open, "missing_index", 7, 7],
            ["index_access", open, "missing_index_close", 7, 7],
            ["function_call", open, "missing_call_close", 7, 7],
            ["expression", open, "invalid_expression_close", 7, 8],
          ],
        },
        {
          source: "(a == }",
          expected: [
            ["binary_expression", open, "missing_operand", 6, 6],
            ["group", open, "missing_group_close", 6, 6],
            ["expression", "invalid_syntax", "invalid_character", 6, 7],
          ],
        },
      ])
        assert.deepEqual(
          issues(parser.parse(source).rootNode),
          expected,
          source,
        );
    });

    test("invalid tokens before an operator keep its precedence and left operand", () => {
      const parser = createParser(language);
      for (const [source, left, right] of [
        ["a == b @ < c", "a", "b @ < c"],
        ["a < b @ == c", "a < b", "c"],
        ["a || b @ # && c", "a", "b @ # && c"],
        ["!a \ufffd != b", "!a", "b"],
        ["a == b @ = c", "a == b", "c"],
        ["a && & == c", "a", "& == c"],
      ]) {
        const root = parser.parse(source).rootNode;
        assert.equal(root.hasError, false, source);
        assert.equal(root.childCount, 1, source);
        const body = root.childForFieldName("body");
        assert.equal(body?.childForFieldName("left")?.text, left, source);
        assert.equal(body?.childForFieldName("right")?.text, right, source);
      }
    });

    test("a sign after invalid tokens is an operator only when an expression precedes them", () => {
      const parser = createParser(language);
      const invalid = "invalid_syntax";
      for (const { source, expected } of [
        {
          source: "a @ - b",
          expected: [
            ["binary_expression", invalid, "invalid_character", 2, 3],
            ["binary_expression", invalid, "invalid_operator", 4, 5],
          ],
        },
        {
          source: "@ - b",
          expected: [
            ["expression", invalid, "invalid_character", 0, 1],
            ["number", invalid, "missing_digits", 3, 3],
            ["expression", invalid, "missing_operator", 4, 4],
          ],
        },
      ])
        assert.deepEqual(
          issues(parser.parse(source).rootNode),
          expected,
          source,
        );
    });

    test("after the closing delimiter extra text cannot start another body or hide decoding failures", () => {
      const root = createParser(language).parse(
        `\${{a}} \${{ b }}\udc00 y \t`,
      ).rootNode;
      assert.deepEqual(
        root.childrenForFieldName("body").map((node) => node.text),
        ["a"],
      );
      assert.deepEqual(issues(root), [
        ["expression", "invalid_syntax", "trailing_input", 7, 15],
        ["expression", "invalid_syntax", "invalid_encoding", 15, 16],
        ["expression", "invalid_syntax", "trailing_input", 17, 18],
      ]);
    });

    test("only the whole string argument of a recognized call can select embedded syntax", () => {
      const parser = createParser(language);
      for (const { source, contents } of [
        { source: "formatValue('{0}')", contents: ["{0}"] },
        { source: "hashFiles2('*.js')", contents: ["*.js"] },
        { source: "fromJSON('{0}')", contents: ["{0}"] },
        { source: "contains('**/*.js', '{0}')", contents: ["**/*.js", "{0}"] },
        { source: "format('{0}' == x, '{1}')", contents: ["{0}", "{1}"] },
        { source: "hashFiles(('*.js'), x || '**')", contents: ["*.js", "**"] },
        { source: "hashFiles('*.go'[0])", contents: ["*.go"] },
        { source: "format(, '{0}')", contents: ["{0}"] },
        { source: "format('{0}' '{1}')", contents: ["{0}", "{1}"] },
        { source: "obj.format('{0}')", contents: ["{0}"] },
      ]) {
        const root = parser.parse(source).rootNode;
        assert.equal(root.hasError, false, source);
        assert.deepEqual(
          root
            .descendantsOfType("string")
            .map((node) =>
              node.namedChildren.map((child) => [child.type, child.text]),
            ),
          contents.map((text) => [["string_content", text]]),
          source,
        );
      }
      for (const source of ["format", "hashFiles"]) {
        assert.equal(
          parser.parse(source).rootNode.childForFieldName("body")?.type,
          "identifier",
        );
      }
    });

    test("format keeps quoted apostrophes and leading zeros without checking argument counts", () => {
      const parser = createParser(language);
      const root = parser.parse(
        "FoRmAt \n('it''s {00} {12345678901234567890}', '{1}',)",
      ).rootNode;
      assert.deepEqual(issues(root), []);
      assert.deepEqual(
        root
          .descendantsOfType([
            "format_field",
            "format_index",
            "escape",
            "string_content",
          ])
          .map((node) => [node.type, node.text]),
        [
          ["string_content", "it"],
          ["escape", "''"],
          ["string_content", "s "],
          ["format_field", "{00}"],
          ["format_index", "00"],
          ["string_content", " "],
          ["format_field", "{12345678901234567890}"],
          ["format_index", "12345678901234567890"],
          ["string_content", "{1}"],
        ],
      );
      assert.deepEqual(issues(parser.parse("format('{1}', x)").rootNode), []);
    });

    test("invalid fields retain only the offending ranges and stop at host boundaries", () => {
      const parser = createParser(language);
      const field = "format_field";
      const invalid = "invalid_syntax";
      const incomplete = "incomplete_syntax";
      for (const { source, expected } of [
        {
          source: "format('{}', x)",
          expected: [[field, invalid, "missing_format_index", 9, 9]],
        },
        {
          source: "format('{0oops}', x)",
          expected: [[field, invalid, "invalid_format_index", 10, 14]],
        },
        {
          source: "format('{x}{1}', x)",
          expected: [[field, invalid, "invalid_format_index", 9, 10]],
        },
        {
          source: "format('{0{1}', x)",
          expected: [[field, invalid, "missing_format_close", 10, 10]],
        },
        {
          source: "format('}', x)",
          expected: [["string", invalid, "unexpected_format_close", 8, 9]],
        },
        {
          source: "format('{0",
          expected: [
            [field, incomplete, "missing_format_close", 10, 10],
            ["string", incomplete, "missing_string_close", 10, 10],
            ["function_call", incomplete, "missing_call_close", 10, 10],
          ],
        },
        {
          source: "format('{0}}",
          expected: [
            ["string", incomplete, "unexpected_format_close", 11, 12],
            ["string", incomplete, "missing_string_close", 12, 12],
            ["function_call", incomplete, "missing_call_close", 12, 12],
          ],
        },
      ]) {
        const root = parser.parse(source).rootNode;
        assert.equal(root.hasError, false, source);
        assert.deepEqual(issues(root), expected, source);
      }
    });

    test("hashFiles selects each literal independently across dynamic arguments and commas", () => {
      const parser = createParser(language);
      const root = parser.parse(
        "HASHfiles ('a,b', inputs.path, '!lib/**', 'it''s/*.js', '',)",
      ).rootNode;
      assert.deepEqual(issues(root), []);
      const patterns = root.descendantsOfType("glob_pattern");
      assert.deepEqual(
        patterns.map((node) => node.text),
        ["a,b", "!lib/**", "it''s/*.js"],
      );
      assert.deepEqual(
        patterns.map((node) => node.namedChildren.map((child) => child.type)),
        [
          ["glob_text"],
          ["glob_negation", "glob_text", "glob_separator", "globstar"],
          [
            "glob_text",
            "escape",
            "glob_text",
            "glob_separator",
            "glob_star",
            "glob_text",
          ],
        ],
      );
      const missing = parser.parse("hashFiles(x '*.go', '*.ts')").rootNode;
      assert.deepEqual(issues(missing), [
        ["function_call", "invalid_syntax", "missing_separator", 12, 12],
      ]);
      assert.deepEqual(
        missing.descendantsOfType("glob_pattern").map((node) => node.text),
        ["*.ts"],
      );
    });

    test("glob line starts, component boundaries and quoted apostrophes control special characters", () => {
      const parser = createParser(language);
      for (const { body, expected } of [
        {
          body: "**/*.js",
          expected: [
            ["globstar", "**"],
            ["glob_separator", "/"],
            ["glob_star", "*"],
            ["glob_text", ".js"],
          ],
        },
        {
          body: "a**/**b",
          expected: [
            ["glob_text", "a"],
            ["glob_star", "*"],
            ["glob_star", "*"],
            ["glob_separator", "/"],
            ["glob_star", "*"],
            ["glob_star", "*"],
            ["glob_text", "b"],
          ],
        },
        {
          body: "!!~/~abc",
          expected: [
            ["glob_negation", "!"],
            ["glob_negation", "!"],
            ["glob_home", "~"],
            ["glob_separator", "/"],
            ["glob_text", "~abc"],
          ],
        },
        {
          body: "! #a",
          expected: [
            ["glob_negation", "!"],
            ["glob_whitespace", " "],
            ["glob_text", "#a"],
          ],
        },
        {
          body: "[[:alpha:]]",
          expected: [
            ["glob_set", "[[:alpha:]"],
            ["glob_text", "]"],
          ],
        },
        {
          body: "**''?",
          expected: [
            ["glob_star", "*"],
            ["glob_star", "*"],
            ["escape", "''"],
            ["glob_question", "?"],
          ],
        },
        {
          body: "[abc[*[x?/z[0]",
          expected: [
            ["glob_text", "[abc["],
            ["glob_star", "*"],
            ["glob_text", "[x"],
            ["glob_question", "?"],
            ["glob_separator", "/"],
            ["glob_text", "z"],
            ["glob_set", "[0]"],
          ],
        },
        { body: "abc[]# !", expected: [["glob_text", "abc[]# !"]] },
        {
          body: "src\\**\\a",
          expected:
            name === "ghexpr_windows"
              ? [
                  ["glob_text", "src"],
                  ["glob_separator", "\\"],
                  ["globstar", "**"],
                  ["glob_separator", "\\"],
                  ["glob_text", "a"],
                ]
              : [
                  ["glob_text", "src"],
                  ["glob_escape", "\\*"],
                  ["glob_star", "*"],
                  ["glob_escape", "\\a"],
                ],
        },
        {
          body: "a\\/**\\ b\\",
          expected:
            name === "ghexpr_windows"
              ? [
                  ["glob_text", "a"],
                  ["glob_separator", "\\"],
                  ["glob_separator", "/"],
                  ["globstar", "**"],
                  ["glob_separator", "\\"],
                  ["glob_text", " b"],
                  ["glob_separator", "\\"],
                ]
              : [
                  ["glob_text", "a\\"],
                  ["glob_separator", "/"],
                  ["glob_star", "*"],
                  ["glob_star", "*"],
                  ["glob_escape", "\\ "],
                  ["glob_text", "b\\"],
                ],
        },
        {
          body: "\\''*",
          expected: [
            [name === "ghexpr_windows" ? "glob_separator" : "glob_text", "\\"],
            ["escape", "''"],
            ["glob_star", "*"],
          ],
        },
      ]) {
        const root = parser.parse(`hashFiles('${body}')`).rootNode;
        assert.equal(root.hasError, false, body);
        assert.deepEqual(issues(root), [], body);
        const pattern = root.descendantsOfType("glob_pattern")[0];
        assert.deepEqual(
          pattern.namedChildren.map((child) => [child.type, child.text]),
          expected,
          body,
        );
      }
    });

    test("character sets keep endpoints, literal brackets and trailing hyphens separate", () => {
      const root = createParser(language).parse(
        "hashFiles('[^]a-z😀-🙏-]')",
      ).rootNode;
      assert.deepEqual(issues(root), []);
      const set = root.descendantsOfType("glob_set")[0];
      assert.deepEqual(
        set.children.map((child, i) => [
          set.fieldNameForChild(i) ?? null,
          child.text,
        ]),
        [
          ["opening", "["],
          ["negation", "^"],
          [null, "]"],
          [null, "a-z"],
          [null, "😀-🙏"],
          [null, "-"],
          ["closing", "]"],
        ],
      );
      const range = set.descendantsOfType("glob_range")[1];
      assert.deepEqual(
        range.children.map((child, i) => [
          range.fieldNameForChild(i),
          child.text,
        ]),
        [
          ["start", "😀"],
          ["operator", "-"],
          ["end", "🙏"],
        ],
      );
    });

    test("glob rules stay inside direct hashFiles arguments, including at end of input", () => {
      const parser = createParser(language);
      for (const source of ["format('src\\{0}', x)", "'src\\*.js'"]) {
        const root = parser.parse(source).rootNode;
        assert.deepEqual(issues(root), []);
        assert.deepEqual(root.descendantsOfType("glob_pattern"), []);
      }
      const root = parser.parse("hashFiles('src/*.js").rootNode;
      assert.deepEqual(issues(root), [
        ["string", "incomplete_syntax", "missing_string_close", 19, 19],
        ["function_call", "incomplete_syntax", "missing_call_close", 19, 19],
      ]);
      assert.equal(root.descendantsOfType("glob_pattern")[0].text, "src/*.js");
    });
  });
}
