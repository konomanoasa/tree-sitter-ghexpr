import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import Parser from "tree-sitter";
import {
  createTreeSitter,
  grammars,
  packageName,
  root,
} from "../scripts/tree-sitter.js";
import { createParser, languages } from "./support/parser.js";

const commandTimeoutMs = 60_000;
const firstThemeColor = 17;

function decodeEntities(text) {
  return text
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&amp;", "&");
}

function renderedCaptures(html, source) {
  const start = html.indexOf("<pre><code>");
  const end = html.indexOf("</code></pre>");
  assert.ok(start >= 0 && end >= start, html);
  const content = html.slice(start + "<pre><code>".length, end);
  const stack = [];
  const captures = [];
  let text = "";
  for (const part of content.matchAll(
    /<span class='([^']*)'>|<[/]span>|([^<]+)/g,
  )) {
    if (part[1] !== undefined) stack.push(part[1].replaceAll(" ", "."));
    else if (part[0] === "</span>") assert.notEqual(stack.pop(), undefined);
    else {
      const decoded = decodeEntities(part[2]);
      text += decoded;
      captures.push(
        ...Array(Buffer.byteLength(decoded)).fill(stack.at(-1) ?? ""),
      );
    }
  }
  assert.equal(stack.length, 0, "unclosed highlight span");
  assert.equal(
    text.replace(/\n$/, ""),
    source.replace(/\n$/, ""),
    "rendered source differs from the input",
  );
  return captures;
}

function createHighlighter({ directory, root, run, captureNames }) {
  const parserDirectory = join(directory, "parsers");
  mkdirSync(parserDirectory);
  symlinkSync(root, join(parserDirectory, "tree-sitter-test"), "junction");
  const configPath = join(directory, "highlight.json");
  const capturePath = join(directory, "captures.txt");
  writeFileSync(
    configPath,
    JSON.stringify({
      "parser-directories": [parserDirectory],
      theme: Object.fromEntries(
        captureNames.map((name, index) => [name, index + firstThemeColor]),
      ),
    }),
  );
  writeFileSync(capturePath, `${captureNames.join("\n")}\n`);

  return (scope, source) => {
    const path = join(directory, "highlight.txt");
    writeFileSync(path, source);
    const parsed = run(["parse", "--cst", "--scope", scope, path]);
    assert.doesNotMatch(parsed, /^[0-9: \t-]+•/m, parsed);
    const captures = renderedCaptures(
      run([
        "highlight",
        "--check",
        "--captures-path",
        capturePath,
        "--config-path",
        configPath,
        "--html",
        "--layout",
        "fragment",
        "--style",
        "classes",
        "--scope",
        scope,
        path,
      ]),
      source,
    );
    for (const capture of captures) {
      assert.ok(
        capture === "" || captureNames.includes(capture),
        `unexpected final capture: ${capture}`,
      );
    }
    return captures;
  };
}

const captureNames = [
  "variable",
  "function.call",
  "variable.member",
  "boolean",
  "constant.builtin",
  "number",
  "operator",
  "punctuation.bracket",
  "punctuation.delimiter",
  "punctuation.special",
  "string",
  "string.escape",
  "string.special.path",
  "character.special",
  "comment",
];

let highlight;

let directory;
let runner;
before(() => {
  directory = mkdtempSync(join(tmpdir(), `${packageName}-highlight-`));
  runner = createTreeSitter();
  highlight = createHighlighter({
    directory,
    root,
    run: assertCommand,
    captureNames,
  });
});
after(() => {
  try {
    runner?.close();
  } finally {
    if (directory) rmSync(directory, { recursive: true, force: true });
  }
});

function assertCommand(arguments_) {
  const result = runner.run(arguments_, {
    timeout: commandTimeoutMs,
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.doesNotMatch(result.stderr, /Non-standard highlight captures/);
  return result.stdout;
}

const finalCaptureCases = [
  {
    name: "glob operators, sets, comments and ordinary expression wildcards",
    source: "hashFiles('! ~/[a-z]?/**\n  #*','*.js',a.*)",
    parts: [
      ["hashFiles", "function.call"],
      ["(", "punctuation.bracket"],
      ["'", "punctuation.delimiter"],
      ["!", "operator"],
      [" ", ""],
      ["~", "string.special.path"],
      ["/", "punctuation.delimiter"],
      ["[", "punctuation.bracket"],
      ["a", "string.special.path"],
      ["-", "operator"],
      ["z", "string.special.path"],
      ["]", "punctuation.bracket"],
      ["?", "character.special"],
      ["/", "punctuation.delimiter"],
      ["**", "character.special"],
      ["\n  ", ""],
      ["#*", "comment"],
      ["','", "punctuation.delimiter"],
      ["*", "character.special"],
      [".js", "string.special.path"],
      ["',", "punctuation.delimiter"],
      ["a", "variable"],
      [".*", "operator"],
      [")", "punctuation.bracket"],
    ],
  },
  {
    name: "format escapes, field and expression delimiters have distinct capture ranges",
    source: `\${{ format('{{{0}}}', x) }}`,
    parts: [
      ["${{", "punctuation.special"],
      [" ", ""],
      ["format", "function.call"],
      ["(", "punctuation.bracket"],
      ["'", "punctuation.delimiter"],
      ["{{", "string.escape"],
      ["{", "punctuation.special"],
      ["0", "number"],
      ["}", "punctuation.special"],
      ["}}", "string.escape"],
      ["',", "punctuation.delimiter"],
      [" ", ""],
      ["x", "variable"],
      [")", "punctuation.bracket"],
      [" ", ""],
      ["}}", "punctuation.special"],
    ],
  },
  {
    name: "format leaves a malformed suffix uncolored and later arguments ordinary",
    source: "format('a{0oops}','{1}')",
    parts: [
      ["format", "function.call"],
      ["(", "punctuation.bracket"],
      ["'", "punctuation.delimiter"],
      ["a", "string"],
      ["{", "punctuation.special"],
      ["0", "number"],
      ["oops", ""],
      ["}", "punctuation.special"],
      ["','", "punctuation.delimiter"],
      ["{1}", "string"],
      ["'", "punctuation.delimiter"],
      [")", "punctuation.bracket"],
    ],
  },
  {
    name: "expression delimiters and matching text inside a quoted argument",
    source: `\${{ f('\${{''}}', a.b) }}`,
    parts: [
      ["$", "punctuation.special"],
      ["{{", "punctuation.special"],
      [" ", ""],
      ["f", "function.call"],
      ["(", "punctuation.bracket"],
      ["'", "punctuation.delimiter"],
      [`\${{`, "string"],
      ["''", "string.escape"],
      ["}}", "string"],
      ["'", "punctuation.delimiter"],
      [",", "punctuation.delimiter"],
      [" ", ""],
      ["a", "variable"],
      [".", "operator"],
      ["b", "variable.member"],
      [")", "punctuation.bracket"],
      [" ", ""],
      ["}}", "punctuation.special"],
    ],
  },
  {
    name: "a missing property preserves the closing delimiter and leaves trailing input uncolored",
    source: `\${{a.}} b`,
    parts: [
      [`\${{`, "punctuation.special"],
      ["a", "variable"],
      [".", "operator"],
      ["}}", "punctuation.special"],
      [" b", ""],
    ],
  },
  {
    name: "a partial closer cannot take the color of a complete delimiter",
    source: `\${{1}`,
    parts: [
      [`\${{`, "punctuation.special"],
      ["1", "number"],
      ["}", ""],
    ],
  },
  {
    name: "an incomplete opening preserves only the prefix color",
    source: `\${`,
    parts: [
      ["$", "punctuation.special"],
      ["{", ""],
    ],
  },
  {
    name: "one spelling used as a callee a variable and a member",
    source: "x(x.x[*], true) && !null",
    parts: [
      ["x", "function.call"],
      ["(", "punctuation.bracket"],
      ["x", "variable"],
      [".", "operator"],
      ["x", "variable.member"],
      ["[", "punctuation.bracket"],
      ["*", "operator"],
      ["]", "punctuation.bracket"],
      [",", "punctuation.delimiter"],
      [" ", ""],
      ["true", "boolean"],
      [")", "punctuation.bracket"],
      [" ", ""],
      ["&&", "operator"],
      [" ", ""],
      ["!", "operator"],
      ["null", "constant.builtin"],
    ],
  },
  {
    name: "numbers comparisons and string escapes with multibyte text",
    source: "-1.2e+3 <= 0o7 || 0xFA != 'あ''b'",
    parts: [
      ["-1.2e+3", "number"],
      [" ", ""],
      ["<=", "operator"],
      [" ", ""],
      ["0o7", "number"],
      [" ", ""],
      ["||", "operator"],
      [" ", ""],
      ["0xFA", "number"],
      [" ", ""],
      ["!=", "operator"],
      [" ", ""],
      ["'", "punctuation.delimiter"],
      ["あ", "string"],
      ["''", "string.escape"],
      ["b", "string"],
      ["'", "punctuation.delimiter"],
    ],
  },
  {
    name: "invalid property prefix and operator leave their neighbors intact",
    source: "a.0.b = 0XAA == Infinity",
    parts: [
      ["a", "variable"],
      [".", "operator"],
      ["0", ""],
      [".", "operator"],
      ["b", "variable.member"],
      [" = 0X", ""],
      ["AA", "number"],
      [" ", ""],
      ["==", "operator"],
      [" ", ""],
      ["Infinity", "number"],
    ],
  },
  {
    name: "missing argument and unfinished string in an open call",
    source: "f(,a.*,'abc",
    parts: [
      ["f", "function.call"],
      ["(", "punctuation.bracket"],
      [",", "punctuation.delimiter"],
      ["a", "variable"],
      [".", "operator"],
      ["*", "operator"],
      [",", "punctuation.delimiter"],
      ["'", "punctuation.delimiter"],
      ["abc", "string"],
    ],
  },
];

for (const { language, name } of languages) {
  test(`${name}: each expression delimiter leaf has a separate capture`, () => {
    const parser = createParser(language);
    const query = new Parser.Query(language, language.HIGHLIGHTS_QUERY);
    const root = parser.parse(`\${{1}}`).rootNode;
    assert.deepEqual(
      query
        .captures(root)
        .map(({ name, node }) => [
          name,
          node.text,
          node.startIndex,
          node.endIndex,
        ]),
      [
        ["punctuation.special", "$", 0, 1],
        ["punctuation.special", "{", 1, 2],
        ["punctuation.special", "{", 2, 3],
        ["number", "1", 3, 4],
        ["punctuation.special", "}", 4, 5],
        ["punctuation.special", "}", 5, 6],
      ],
    );
  });
}

for (const grammar of grammars)
  for (const { name, source, parts } of [
    ...finalCaptureCases,
    {
      name: "only the selected grammar controls backslashes in a glob",
      source: "hashFiles('src\\*.js')",
      parts: [
        ["hashFiles", "function.call"],
        ["(", "punctuation.bracket"],
        ["'", "punctuation.delimiter"],
        ["src", "string.special.path"],
        ...(grammar.name === "ghexpr_windows"
          ? [
              ["\\", "punctuation.delimiter"],
              ["*", "character.special"],
            ]
          : [["\\*", "string.escape"]]),
        [".js", "string.special.path"],
        ["'", "punctuation.delimiter"],
        [")", "punctuation.bracket"],
      ],
    },
  ]) {
    test(`${grammar.name}: ${name}`, () => {
      assert.equal(parts.map(([text]) => text).join(""), source);
      const expected = parts.flatMap(([text, capture]) =>
        Array(Buffer.byteLength(text)).fill(capture),
      );
      const actual = highlight(grammar.scope, source);
      assert.deepEqual(actual.slice(0, expected.length), expected);
    });
  }
