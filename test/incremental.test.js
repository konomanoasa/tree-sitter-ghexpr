import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { issues, snapshot } from "./support/cst.js";
import { createParser, languages } from "./support/parser.js";

const editSeed = 1738;
const editsPerHistory = 64;
const maxDeleteCount = 3;

function position(source, index) {
  const prefix = source.slice(0, index);
  return {
    row: prefix.split("\n").length - 1,
    column: index - 1 - prefix.lastIndexOf("\n"),
  };
}

for (const { name, language } of languages) {
  describe(name, () => {
    function assertHistory(initial, edits) {
      const parser = createParser(language);
      let source = initial;
      let tree = parser.parse(source);
      for (const [step, edit] of edits.entries()) {
        const { startIndex, deleteCount = 0, insert = "", expected } = edit;
        const message = JSON.stringify({
          initial,
          step: step + 1,
          source,
          edit,
        });
        const oldEndIndex = startIndex + deleteCount;
        const newEndIndex = startIndex + insert.length;
        assert.ok(
          startIndex >= 0 && deleteCount >= 0 && oldEndIndex <= source.length,
          message,
        );
        const next =
          source.slice(0, startIndex) + insert + source.slice(oldEndIndex);
        tree.edit({
          startIndex,
          oldEndIndex,
          newEndIndex,
          startPosition: position(source, startIndex),
          oldEndPosition: position(source, oldEndIndex),
          newEndPosition: position(next, newEndIndex),
        });
        tree = parser.parse(next, tree);
        assert.equal(tree.rootNode.hasError, false, message);
        assert.deepEqual(
          snapshot(tree.rootNode),
          snapshot(parser.parse(next).rootNode),
          message,
        );
        if (expected)
          assert.deepEqual(issues(tree.rootNode), expected, message);
        source = next;
      }
    }

    test("a closing parenthesis changes the operand outcome until repair", () => {
      const operand = "binary_expression";
      const incomplete = "incomplete_syntax";
      assertHistory("github.ref == 'main'", [
        {
          startIndex: 13,
          deleteCount: 7,
          expected: [[operand, incomplete, "missing_operand", 13, 13]],
        },
        {
          startIndex: 0,
          insert: "(",
          expected: [
            [operand, incomplete, "missing_operand", 14, 14],
            ["group", incomplete, "missing_group_close", 14, 14],
          ],
        },
        {
          startIndex: 14,
          insert: ")",
          expected: [[operand, "invalid_syntax", "missing_operand", 14, 14]],
        },
        { startIndex: 14, insert: " 'main'", expected: [] },
      ]);
    });

    test("a missing property moves across whitespace then changes outcome at the same offset", () => {
      const missing = (kind, at) => [
        "property_access",
        kind,
        "missing_property",
        at,
        at,
      ];
      assertHistory("a.b", [
        {
          startIndex: 2,
          deleteCount: 1,
          expected: [missing("incomplete_syntax", 2)],
        },
        {
          startIndex: 2,
          insert: "\r\n ",
          expected: [missing("incomplete_syntax", 5)],
        },
        {
          startIndex: 5,
          insert: "[0]",
          expected: [missing("invalid_syntax", 5)],
        },
        { startIndex: 5, insert: "*", expected: [] },
      ]);
    });

    test("different histories converge on the same missing index and repaired call", () => {
      const expected = [
        ["index_access", "invalid_syntax", "missing_index", 4, 4],
      ];
      const repair = { startIndex: 4, insert: "*", expected: [] };
      assertHistory("f(a[x], b)", [
        { startIndex: 4, deleteCount: 1, expected },
        repair,
      ]);
      assertHistory("f(a, b)", [
        { startIndex: 3, insert: "[]", expected },
        repair,
      ]);
      assertHistory("f(a[", [
        { startIndex: 4, insert: "], b)", expected },
        repair,
      ]);
    });

    test("edits revisit string escapes surrogate pairs and the closing quote", () => {
      assertHistory("'😀''a'", [
        {
          startIndex: 2,
          deleteCount: 1,
          expected: [["string", "invalid_syntax", "invalid_encoding", 1, 2]],
        },
        { startIndex: 2, insert: "\ude00", expected: [] },
        {
          startIndex: 6,
          deleteCount: 1,
          expected: [
            ["string", "incomplete_syntax", "missing_string_close", 6, 6],
          ],
        },
        {
          startIndex: 3,
          deleteCount: 2,
          expected: [
            ["string", "incomplete_syntax", "missing_string_close", 4, 4],
          ],
        },
        { startIndex: 4, insert: "'", expected: [] },
      ]);
    });

    test("decimal exponents distinguish missing digits before whitespace and at EOF", () => {
      assertHistory("1e-2", [
        {
          startIndex: 3,
          deleteCount: 1,
          expected: [["number", "incomplete_syntax", "missing_digits", 3, 3]],
        },
        {
          startIndex: 3,
          insert: " ",
          expected: [["number", "invalid_syntax", "missing_digits", 3, 3]],
        },
        { startIndex: 3, insert: "2", expected: [] },
        { startIndex: 0, deleteCount: 4, insert: "0xFa", expected: [] },
        {
          startIndex: 1,
          deleteCount: 1,
          insert: "X",
          expected: [["number", "invalid_syntax", "invalid_number", 0, 2]],
        },
      ]);
    });

    test("seeded edits preserve the complete tree across token boundaries and nested recovery", () => {
      const fragments = [
        "",
        " ",
        "\n",
        "a-",
        "true",
        "0",
        "0x",
        ".",
        "+",
        "-",
        ",",
        "(",
        ")",
        "]",
        "[",
        "=",
        "'",
        "&&",
        "||",
        "|",
        "!",
        "*",
        ">",
        "\0",
        "😀",
        "\udc00",
        "α",
      ];
      let seed = editSeed;
      function choose(limit) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed % limit;
      }
      for (const source of [
        "f(a[b], g(c))",
        "a.*.b || !x",
        "0o7 == 1e-3",
        "'😀''a'",
        "(x && (a || b))",
        "format('{{{00}}}', '😀')",
        "hashFiles('src\\[a-z]/**', 'it''s')",
        "",
      ]) {
        let length = source.length;
        const edits = Array.from({ length: editsPerHistory }, () => {
          const startIndex = choose(length + 1);
          const deleteCount = choose(
            Math.min(maxDeleteCount, length - startIndex) + 1,
          );
          const insert = fragments[choose(fragments.length)];
          length += insert.length - deleteCount;
          return { startIndex, deleteCount, insert };
        });
        assertHistory(source, edits);
      }
    });

    test("invalid characters between expressions and missing operators never overlap", () => {
      assertHistory("(a b)", [
        {
          startIndex: 2,
          insert: "@",
          expected: [["group", "invalid_syntax", "invalid_character", 2, 3]],
        },
        {
          startIndex: 2,
          deleteCount: 1,
          insert: "\udc00",
          expected: [["group", "invalid_syntax", "invalid_encoding", 2, 3]],
        },
        {
          startIndex: 2,
          deleteCount: 1,
          expected: [["group", "invalid_syntax", "missing_operator", 3, 3]],
        },
        { startIndex: 2, insert: "==", expected: [] },
      ]);
    });

    test("an operator beyond invalid tokens takes them between its operands until it is removed", () => {
      const invalid = "invalid_syntax";
      assertHistory("a @ # b", [
        {
          startIndex: 6,
          insert: "== ",
          expected: [
            ["binary_expression", invalid, "invalid_character", 2, 3],
            ["binary_expression", invalid, "invalid_character", 4, 5],
          ],
        },
        {
          startIndex: 6,
          deleteCount: 3,
          expected: [
            ["expression", invalid, "invalid_character", 2, 3],
            ["expression", invalid, "invalid_character", 4, 5],
          ],
        },
      ]);
    });

    test("typing and removing the delimiters one character at a time preserves the body", () => {
      const issue = (outcome, reason, start, end = start) => [
        "expression",
        outcome,
        reason,
        start,
        end,
      ];
      const incomplete = "incomplete_syntax";
      const invalid = "invalid_syntax";
      const missing = [issue(incomplete, "missing_expression_close", 4)];
      const partial = [issue(incomplete, "invalid_expression_close", 4, 5)];
      assertHistory("", [
        {
          startIndex: 0,
          insert: "$",
          expected: [issue(incomplete, "missing_expression_open", 1)],
        },
        {
          startIndex: 1,
          insert: "{",
          expected: [issue(incomplete, "invalid_expression_open", 1, 2)],
        },
        {
          startIndex: 2,
          insert: "{",
          expected: [
            issue(incomplete, "missing_expression", 3),
            issue(incomplete, "missing_expression_close", 3),
          ],
        },
        { startIndex: 3, insert: "a", expected: missing },
        { startIndex: 4, insert: "}", expected: partial },
        { startIndex: 5, insert: "}", expected: [] },
        { startIndex: 5, deleteCount: 1, expected: partial },
        { startIndex: 4, deleteCount: 1, expected: missing },
        {
          startIndex: 2,
          deleteCount: 1,
          expected: [issue(invalid, "invalid_expression_open", 1, 2)],
        },
        {
          startIndex: 1,
          deleteCount: 1,
          expected: [issue(invalid, "missing_expression_open", 1)],
        },
        { startIndex: 0, deleteCount: 1, expected: [] },
        {
          startIndex: 1,
          insert: "}}",
          expected: [issue(invalid, "unexpected_closing", 1, 3)],
        },
        { startIndex: 0, insert: `\${{`, expected: [] },
      ]);
    });

    test("closing the expression changes the operand outcome until the right side is restored", () => {
      assertHistory(`\${{a==b}}`, [
        {
          startIndex: 6,
          deleteCount: 3,
          expected: [
            ["binary_expression", "incomplete_syntax", "missing_operand", 6, 6],
            [
              "expression",
              "incomplete_syntax",
              "missing_expression_close",
              6,
              6,
            ],
          ],
        },
        {
          startIndex: 6,
          insert: "}}",
          expected: [
            ["binary_expression", "invalid_syntax", "missing_operand", 6, 6],
          ],
        },
        { startIndex: 6, insert: "b", expected: [] },
      ]);
    });

    test("editing a quote transfers the closing delimiter into and out of string content", () => {
      assertHistory(`\${{'x'}}`, [
        {
          startIndex: 5,
          deleteCount: 1,
          expected: [
            ["string", "incomplete_syntax", "missing_string_close", 7, 7],
            [
              "expression",
              "incomplete_syntax",
              "missing_expression_close",
              7,
              7,
            ],
          ],
        },
        { startIndex: 7, insert: "'}}", expected: [] },
        {
          startIndex: 5,
          insert: "'",
          expected: [["expression", "invalid_syntax", "trailing_input", 8, 11]],
        },
        { startIndex: 8, deleteCount: 3, expected: [] },
      ]);
    });

    test("repairing a field clears only its own diagnostics", () => {
      assertHistory("format('{0}', x)", [
        {
          startIndex: 10,
          deleteCount: 1,
          expected: [
            ["format_field", "invalid_syntax", "missing_format_close", 10, 10],
          ],
        },
        { startIndex: 10, insert: "}", expected: [] },
        {
          startIndex: 9,
          deleteCount: 1,
          expected: [
            ["format_field", "invalid_syntax", "missing_format_index", 9, 9],
          ],
        },
        { startIndex: 9, insert: "00", expected: [] },
      ]);
    });

    test("changing the callee, argument position or following operator reclassifies the literal", () => {
      assertHistory("format('{0}', x)", [
        { startIndex: 0, deleteCount: 6, insert: "other", expected: [] },
        { startIndex: 0, deleteCount: 5, insert: "FoRmAt", expected: [] },
        { startIndex: 7, insert: "'{1}', ", expected: [] },
        { startIndex: 7, deleteCount: 7, expected: [] },
        { startIndex: 12, insert: " == x", expected: [] },
        { startIndex: 12, deleteCount: 5, expected: [] },
        { startIndex: 6, insert: " \n", expected: [] },
        { startIndex: 6, deleteCount: 2, expected: [] },
      ]);
      assertHistory("hashFiles('src/*.js')", [
        { startIndex: 14, deleteCount: 1, insert: "\\", expected: [] },
        { startIndex: 14, deleteCount: 1, insert: "/", expected: [] },
        { startIndex: 0, deleteCount: 9, insert: "contains", expected: [] },
        { startIndex: 0, deleteCount: 8, insert: "hashFiles", expected: [] },
        { startIndex: 20, insert: " == x", expected: [] },
        { startIndex: 20, deleteCount: 5, expected: [] },
      ]);
    });

    test("edits move spaces between glob negation, path text and line end", () => {
      assertHistory("hashFiles('! a')", [
        { startIndex: 11, insert: "x", expected: [] },
        { startIndex: 11, deleteCount: 1, expected: [] },
        { startIndex: 13, deleteCount: 1, expected: [] },
        { startIndex: 13, insert: "**", expected: [] },
      ]);
    });

    test("a distant set closer, doubled quote and globstar boundary invalidate lookahead", () => {
      assertHistory("hashFiles('src/[a-z]?.js')", [
        { startIndex: 19, deleteCount: 1, expected: [] },
        { startIndex: 19, insert: "]", expected: [] },
        { startIndex: 15, deleteCount: 5, insert: "**/", expected: [] },
        { startIndex: 17, insert: "x", expected: [] },
        { startIndex: 17, deleteCount: 1, expected: [] },
      ]);
      assertHistory("format('it''s {0}', x)", [
        { startIndex: 10, deleteCount: 1 },
        { startIndex: 10, insert: "'", expected: [] },
        {
          startIndex: 14,
          insert: "{",
          expected: [
            ["string", "invalid_syntax", "unexpected_format_close", 17, 18],
          ],
        },
        { startIndex: 14, deleteCount: 1, expected: [] },
      ]);
    });
  });
}
