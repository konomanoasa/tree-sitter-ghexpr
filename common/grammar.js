const binary = [
  [["or", "||"]],
  [["and", "&&"]],
  [
    ["equal", "=="],
    ["not_equal", "!="],
  ],
  [
    ["less", "<"],
    ["less_equal", "<="],
    ["greater", ">"],
    ["greater_equal", ">="],
  ],
];

const missing = [
  "expression",
  "operand",
  "property",
  "index",
  "digits",
  "expression_open",
  "group_close",
  "call_close",
  "index_close",
  "format_index",
  "format_close",
];
const issues = [
  ...missing.flatMap((name) =>
    ["invalid", "incomplete"].map((kind) => [
      `${kind}_missing_${name}`,
      kind,
      `missing_${name}`,
    ]),
  ),
  [
    "incomplete_missing_expression_close",
    "incomplete",
    "missing_expression_close",
  ],
  ["incomplete_expression_open", "incomplete", "invalid_expression_open"],
  ["incomplete_expression_close", "incomplete", "invalid_expression_close"],
  ["incomplete_missing_string_close", "incomplete", "missing_string_close"],
  ["missing_left", "invalid", "missing_operand"],
  ["incomplete_operator", "incomplete", "invalid_operator"],
  ["incomplete_number", "incomplete", "invalid_number"],
  ["invalid_hex_prefix", "invalid", "invalid_number"],
  ["invalid_octal_prefix", "invalid", "invalid_number"],
  ["invalid_digits", "invalid", "invalid_number"],
  ["invalid_digit_encoding", "invalid", "invalid_encoding"],
  ...[
    "missing_argument",
    "missing_separator",
    "missing_operator",
    "invalid_encoding",
    "invalid_character",
    "invalid_expression_open",
    "trailing_input",
    "invalid_operator",
    "invalid_property",
    "invalid_format_index",
    "unexpected_format_close",
    "invalid_number",
  ].map((name) => [name, "invalid", name]),
];

const structured = [
  "invalid_object",
  "invalid_function",
  "unexpected_closing",
  "unexpected_separator",
];
const issueRules = Object.fromEntries(
  [
    ...issues,
    ...structured.map((name) => [name, "invalid", name]),
    ["invalid_format_escape", "invalid", "invalid_format_index"],
  ].flatMap(([name, kind, reason]) => [
    [`_${name}_outcome`, ($) => alias($[`_${name}`], $[reason])],
    [
      `_${name}_issue`,
      ($) => alias($[`_${name}_outcome`], $[`${kind}_syntax`]),
    ],
  ]),
);

function issue($, name) {
  return field("issue", alias($[`_${name}_issue`], $.syntax_issue));
}

function absent($, name) {
  return choice(
    issue($, `invalid_missing_${name}`),
    issue($, `incomplete_missing_${name}`),
  );
}

function close($, part, symbol) {
  return choice(
    field("closing", alias($[`_${part}_close`], symbol)),
    absent($, `${part}_close`),
  );
}

function unexpected($, role, ...other) {
  return seq(
    choice(
      issue($, "invalid_character"),
      issue($, "invalid_encoding"),
      ...other,
    ),
    optional(seq($._resume, field(role, $._expression))),
  );
}

function value($, role, part) {
  return choice(
    field(role, $._expression),
    part === "argument" ? issue($, "missing_argument") : absent($, part),
    unexpected($, role, issue($, "invalid_operator")),
  );
}

function continuation($, role, ...other) {
  return seq(
    choice(
      seq(
        issue(
          $,
          role === "argument" ? "missing_separator" : "missing_operator",
        ),
        field(role, $._expression),
      ),
      unexpected($, role, ...other),
    ),
    $._end,
  );
}

function body($) {
  return seq(value($, "body", "expression"), $._end);
}

function call($, callee, first, next) {
  return seq(
    callee,
    field("opening", alias($._call_open, "(")),
    optional(seq(first, repeat(next), optional(alias($._comma, ",")))),
    close($, "call", ")"),
  );
}

function literalArgument($, literal) {
  return choice(
    $._argument,
    seq(field("argument", alias(literal, $.string)), $._end),
  );
}

function nextArgument($, argument) {
  return choice(
    seq(alias($._comma, ","), argument),
    continuation($, "argument"),
  );
}

function quoted($, opening, content) {
  return seq(
    field("opening", alias(opening, "'")),
    content,
    choice(
      field("closing", alias($._quote_close, "'")),
      issue($, "incomplete_missing_string_close"),
    ),
  );
}

function stringBody($, ...parts) {
  return repeat(
    choice($.string_content, $.escape, issue($, "invalid_encoding"), ...parts),
  );
}

function digits($, token) {
  return choice(
    token,
    absent($, "digits"),
    issue($, "invalid_digits"),
    issue($, "invalid_digit_encoding"),
  );
}

export default function defineGrammar(name) {
  return grammar({
    name,
    externals: ($) => [
      $.identifier,
      $._format_name,
      $._hash_files_name,
      $.property_name,
      $.wildcard,
      $.boolean,
      $._null_literal,
      $._dot,
      $._not,
      ...binary.flat().map(([name]) => $[`_${name}`]),
      $._prefix,
      $._expression_open,
      $._expression_close,
      $._group_open,
      $._group_close,
      $._call_open,
      $._call_close,
      $._comma,
      $._index_open,
      $._index_close,
      $._quote_open,
      $._format_open,
      $._glob_open,
      $._quote_close,
      $.string_content,
      $.escape,
      $.glob_newline,
      $.glob_whitespace,
      $._glob_comment_open,
      $._glob_comment_text,
      $.glob_negation,
      $.glob_home,
      $.glob_separator,
      $.glob_star,
      $._globstar_start,
      $._globstar_end,
      $.glob_question,
      $.glob_escape,
      $._glob_text,
      $._glob_set_open,
      $._glob_set_negation,
      $._glob_set_close,
      $.glob_character,
      $._glob_dash,
      $._unclosed_bracket,
      $._glob_rest_text,
      $.format_escape,
      $._format_field_open,
      $.format_index,
      $._format_close,
      $.number_sign,
      $.integer_digits,
      $.decimal_point,
      $.fraction_digits,
      $.exponent_marker,
      $.exponent_sign,
      $.exponent_digits,
      $.hex_prefix,
      $.hex_digits,
      $.octal_prefix,
      $.octal_digits,
      $.special_number,
      $._number_end,
      $._end,
      $._end_of_file,
      $._resume,
      $._unexpected_expression_close,
      $._unexpected_group_close,
      $._unexpected_index_close,
      $._unexpected_comma,
      ...issues.map(([name]) => $[`_${name}`]),
      $._error_sentinel,
    ],
    extras: ($) => [$._unmatchable],
    rules: {
      expression: ($) =>
        seq(choice($._root_body, $._delimited_expression), $._end_of_file),
      _delimited_expression: ($) =>
        seq(
          field("prefix", alias($._prefix, "$")),
          choice(
            seq(
              field("opening", alias($._expression_open, "{")),
              field("opening", token.immediate("{")),
              $._root_body,
              choice(
                seq(
                  field("closing", alias($._expression_close, "}")),
                  field("closing", token.immediate("}")),
                ),
                issue($, "incomplete_missing_expression_close"),
                issue($, "incomplete_expression_close"),
              ),
              repeat(
                choice(
                  issue($, "trailing_input"),
                  issue($, "invalid_encoding"),
                ),
              ),
            ),
            seq(
              choice(
                absent($, "expression_open"),
                issue($, "invalid_expression_open"),
                issue($, "incomplete_expression_open"),
              ),
              optional($._root_body),
            ),
          ),
        ),
      _root_body: ($) =>
        seq(
          body($),
          repeat(
            continuation(
              $,
              "body",
              issue($, "unexpected_closing"),
              issue($, "unexpected_separator"),
            ),
          ),
        ),
      _expression: ($) =>
        choice($._object, $._literal, $.unary_expression, $.binary_expression),
      _literal: ($) =>
        choice($.string, $.number, $.boolean, alias($._null_literal, $.null)),
      _object: ($) => choice($.identifier, $._compound),
      _compound: ($) =>
        choice($.property_access, $.index_access, $.function_call, $.group),
      _invalid_object: ($) => $._literal,
      _invalid_function: ($) => choice($._literal, $._compound),
      _unexpected_closing: ($) =>
        choice(
          seq(alias($._unexpected_expression_close, "}"), token.immediate("}")),
          alias($._unexpected_group_close, ")"),
          alias($._unexpected_index_close, "]"),
        ),
      _unexpected_separator: ($) => alias($._unexpected_comma, ","),
      _target: ($) =>
        choice(field("object", $._object), issue($, "invalid_object")),
      property_access: ($) =>
        seq(
          $._target,
          field("operator", alias($._dot, ".")),
          choice(
            field("property", choice($.property_name, $.wildcard)),
            absent($, "property"),
            issue($, "invalid_property"),
            issue($, "invalid_encoding"),
          ),
        ),
      index_access: ($) =>
        seq(
          $._target,
          field("opening", alias($._index_open, "[")),
          choice(field("index", $.wildcard), value($, "index", "index")),
          $._end,
          repeat(continuation($, "index")),
          close($, "index", "]"),
        ),
      function_call: ($) =>
        choice($._ordinary_call, $._format_call, $._hash_files_call),
      _ordinary_call: ($) =>
        call(
          $,
          choice(field("function", $.identifier), issue($, "invalid_function")),
          $._argument,
          $._next_argument,
        ),
      _format_call: ($) =>
        call(
          $,
          field("function", alias($._format_name, $.identifier)),
          literalArgument($, $._format_string),
          $._next_argument,
        ),
      _hash_files_call: ($) =>
        call(
          $,
          field("function", alias($._hash_files_name, $.identifier)),
          $._glob_argument,
          $._next_glob_argument,
        ),
      _argument: ($) => seq(value($, "argument", "argument"), $._end),
      _glob_argument: ($) => literalArgument($, $._glob_string),
      _next_argument: ($) => nextArgument($, $._argument),
      _next_glob_argument: ($) => nextArgument($, $._glob_argument),
      group: ($) =>
        seq(
          field("opening", alias($._group_open, "(")),
          body($),
          repeat(continuation($, "body")),
          close($, "group", ")"),
        ),
      unary_expression: ($) =>
        prec.right(
          binary.length + 1,
          seq(
            field("operator", alias($._not, "!")),
            value($, "operand", "operand"),
          ),
        ),
      binary_expression: ($) =>
        choice(
          ...binary.map((operators, i) =>
            prec.left(
              i + 1,
              seq(
                choice(field("left", $._expression), issue($, "missing_left")),
                field(
                  "operator",
                  choice(
                    ...operators.map(([name, spelling]) =>
                      alias($[`_${name}`], spelling),
                    ),
                  ),
                ),
                value($, "right", "operand"),
              ),
            ),
          ),
          prec.left(
            0,
            seq(
              field("left", $._expression),
              choice(
                seq(issue($, "invalid_operator"), value($, "right", "operand")),
                issue($, "incomplete_operator"),
              ),
            ),
          ),
        ),
      string: ($) => quoted($, $._quote_open, stringBody($)),
      _format_string: ($) =>
        quoted(
          $,
          $._format_open,
          stringBody(
            $,
            $.format_escape,
            $.format_field,
            issue($, "unexpected_format_close"),
          ),
        ),
      format_field: ($) =>
        seq(
          field("opening", alias($._format_field_open, "{")),
          choice(
            absent($, "format_index"),
            seq(
              choice(field("index", $.format_index), $._bad_index),
              repeat($._bad_index),
            ),
          ),
          close($, "format", "}"),
        ),
      _bad_index: ($) =>
        choice(
          issue($, "invalid_format_index"),
          issue($, "invalid_format_escape"),
          issue($, "invalid_encoding"),
        ),
      _invalid_format_escape: ($) => $.escape,
      _glob_string: ($) =>
        quoted(
          $,
          $._glob_open,
          seq(
            optional($._glob_line),
            repeat(seq($.glob_newline, optional($._glob_line))),
          ),
        ),
      _glob_line: ($) =>
        choice(
          $.glob_whitespace,
          seq(
            optional($.glob_whitespace),
            $.glob_pattern,
            optional($.glob_whitespace),
          ),
        ),
      glob_pattern: ($) =>
        choice(
          $.glob_comment,
          seq(repeat1($.glob_negation), optional($._glob_path)),
          $._glob_path,
        ),
      glob_comment: ($) =>
        seq(
          alias($._glob_comment_open, "#"),
          repeat(
            choice(
              alias($._glob_comment_text, $.glob_text),
              $.escape,
              issue($, "invalid_encoding"),
            ),
          ),
        ),
      _glob_path: ($) =>
        choice(
          seq(choice($.glob_home, $._glob_component), repeat($._glob_tail)),
          repeat1($._glob_tail),
        ),
      _glob_tail: ($) => seq($.glob_separator, optional($._glob_component)),
      _glob_component: ($) =>
        choice(
          $.globstar,
          repeat1($._glob_part),
          seq(
            repeat($._glob_part),
            alias($._unclosed_text, $.glob_text),
            repeat($._glob_rest),
          ),
        ),
      _glob_part: ($) => choice($.glob_text, $.glob_set, $._glob_atom),
      _glob_rest: ($) => choice(alias($._rest_text, $.glob_text), $._glob_atom),
      _glob_atom: ($) =>
        choice(
          $.glob_star,
          $.glob_question,
          $.glob_escape,
          $.escape,
          issue($, "invalid_encoding"),
        ),
      glob_text: ($) => prec.right(repeat1($._glob_text)),
      _unclosed_text: ($) =>
        prec.right(
          seq(
            repeat($._glob_text),
            $._unclosed_bracket,
            repeat($._glob_rest_text),
          ),
        ),
      _rest_text: ($) => prec.right(repeat1($._glob_rest_text)),
      globstar: ($) => seq($._globstar_start, $._globstar_end),
      glob_set: ($) =>
        seq(
          field("opening", alias($._glob_set_open, "[")),
          optional(
            field("negation", alias($._glob_set_negation, $.glob_negation)),
          ),
          repeat1(
            choice($._glob_element, $.glob_range, issue($, "invalid_encoding")),
          ),
          field("closing", alias($._glob_set_close, "]")),
        ),
      _glob_element: ($) => choice($.glob_character, $.glob_escape, $.escape),
      glob_range: ($) =>
        seq(
          field("start", $._glob_element),
          field("operator", alias($._glob_dash, "-")),
          field("end", $._glob_element),
        ),
      number: ($) =>
        seq(
          choice(
            seq(
              choice($.hex_prefix, issue($, "invalid_hex_prefix")),
              digits($, $.hex_digits),
            ),
            seq(
              choice($.octal_prefix, issue($, "invalid_octal_prefix")),
              digits($, $.octal_digits),
            ),
            seq(
              optional($.number_sign),
              choice(
                $.special_number,
                $._decimal,
                issue($, "incomplete_number"),
              ),
            ),
          ),
          optional(issue($, "invalid_number")),
          $._number_end,
        ),
      _decimal: ($) =>
        seq(
          choice(
            seq(
              digits($, $.integer_digits),
              optional(seq($.decimal_point, optional($.fraction_digits))),
            ),
            seq($.decimal_point, digits($, $.fraction_digits)),
          ),
          optional(
            seq(
              $.exponent_marker,
              optional($.exponent_sign),
              digits($, $.exponent_digits),
            ),
          ),
        ),
      _unmatchable: () => token(seq(/[\s\S]/, /[^\s\S]/)),
      ...issueRules,
    },
  });
}
