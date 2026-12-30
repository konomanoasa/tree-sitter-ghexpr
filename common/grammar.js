const operations = {
  disjunction: [["or", "||"]],
  conjunction: [["and", "&&"]],
  equality: [
    ["equal", "=="],
    ["not_equal", "!="],
  ],
  comparison: [
    ["less", "<"],
    ["less_equal", "<="],
    ["greater", ">"],
    ["greater_equal", ">="],
  ],
};
const precedence = ["invalid_operation", ...Object.keys(operations)];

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
  ["incomplete_operator", "incomplete", "invalid_operator"],
  ["incomplete_number", "incomplete", "invalid_number"],
  ["incomplete_format_escape", "incomplete", "unexpected_format_close"],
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
    ["unexpected_closing_braces", "invalid", "unexpected_closing"],
    ["invalid_property_string", "invalid", "invalid_property"],
    ["invalid_format_escape", "invalid", "invalid_format_index"],
  ].flatMap(([name, kind, reason]) => [
    [`_${name}_outcome`, ($) => alias($[`_${name}`], $[reason])],
    [
      `_${name}_issue`,
      ($) => alias($[`_${name}_outcome`], $[`${kind}_syntax`]),
    ],
  ]),
);

const operationRules = Object.fromEntries(
  precedence.map((level, i) => [
    `_${level}`,
    ($) => prec.left(i, operation($, level)),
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

function invalidToken($) {
  return choice(issue($, "invalid_character"), issue($, "invalid_encoding"));
}

function operand($, role) {
  return choice(
    field(role, $._expression),
    seq(
      $._invalid_operand,
      optional(seq($._resume, field(role, $._expression))),
    ),
  );
}

function operation($, level) {
  const right = choice(operand($, "right"), absent($, "operand"));
  if (level === "invalid_operation")
    return choice(
      seq(issue($, "invalid_operator"), right),
      issue($, "incomplete_operator"),
    );
  const spellings = operations[level].map(([name, spelling]) =>
    alias($[`_${name}`], spelling),
  );
  return seq(field("operator", choice(...spellings)), right);
}

function expressions($, role, joint) {
  const expression = seq(field(role, $._expression), $._end);
  const resumed = seq($._invalid_operand, $._resume, expression);
  return choice(
    $._invalid_operand,
    seq(
      choice(expression, resumed),
      repeat(choice(seq(issue($, joint), expression), resumed)),
      optional($._invalid_operand),
    ),
  );
}

function literalArgument($, literal) {
  return choice($._argument, field("argument", alias(literal, $.string)));
}

function call($, callee, first, next) {
  const comma = alias($._comma, ",");
  return seq(
    callee,
    field("opening", alias($._call_open, "(")),
    optional(seq(first, repeat(seq(comma, next)), optional(comma))),
    close($, "call", ")"),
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

function interrupted(part, problem) {
  return choice(
    repeat1(part),
    seq(repeat(part), problem, repeat(choice(part, problem))),
  );
}

function globPath($) {
  return choice(
    seq(choice($.glob_home, globComponent($)), repeat($._glob_tail)),
    repeat1($._glob_tail),
  );
}

function globComponent($) {
  const parts = interrupted($._glob_part, issue($, "invalid_encoding"));
  return choice(
    $.globstar,
    parts,
    seq(
      optional(parts),
      alias($._unclosed_text, $.glob_text),
      repeat($._glob_rest),
    ),
  );
}

function digits($, token) {
  return choice(
    token,
    absent($, "digits"),
    issue($, "invalid_digits"),
    seq(issue($, "invalid_digit_encoding"), optional(token)),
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
      ...Object.values(operations)
        .flat()
        .map(([name]) => $[`_${name}`]),
      ...precedence.map((level) => $[`_before_${level}`]),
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
      $._glob_trailing_whitespace,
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
      $._escaped_padding_start,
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
    inline: ($) => [
      $._object,
      $._compound,
      $._literal,
      $._target,
      $._format_index,
    ],
    rules: {
      expression: ($) =>
        seq(
          choice(
            seq(
              repeat($._bare_stray),
              choice($._bare_body, absent($, "expression")),
            ),
            $._delimited_expression,
          ),
          $._end_of_file,
        ),
      _delimited_expression: ($) =>
        seq(
          field("prefix", alias($._prefix, "$")),
          choice(
            seq(
              field("opening", alias($._expression_open, "{")),
              field("opening", token.immediate("{")),
              repeat($._stray),
              choice($._delimited_body, absent($, "expression")),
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
              repeat($._bare_stray),
              optional($._bare_body),
            ),
          ),
        ),
      _bare_body: ($) =>
        seq($._body, repeat(seq($._bare_stray, optional($._body)))),
      _delimited_body: ($) =>
        seq($._body, repeat(seq($._stray, optional($._body)))),
      _body: ($) => expressions($, "body", "missing_operator"),
      _bare_stray: ($) =>
        choice($._stray, issue($, "unexpected_closing_braces")),
      _stray: ($) =>
        choice(
          issue($, "unexpected_closing"),
          issue($, "unexpected_separator"),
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
      _invalid_property_string: ($) => $.string,
      _unexpected_closing: ($) =>
        choice(
          alias($._unexpected_group_close, ")"),
          alias($._unexpected_index_close, "]"),
        ),
      _unexpected_closing_braces: ($) =>
        seq(alias($._unexpected_expression_close, "}"), token.immediate("}")),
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
            issue($, "invalid_property_string"),
            seq(
              issue($, "invalid_encoding"),
              optional(
                choice(
                  field("property", $.property_name),
                  issue($, "invalid_property"),
                ),
              ),
            ),
          ),
        ),
      index_access: ($) =>
        seq(
          $._target,
          field("opening", alias($._index_open, "[")),
          choice(
            absent($, "index"),
            $._index,
            seq(
              field("index", $.wildcard),
              $._end,
              optional(seq(optional(issue($, "missing_operator")), $._index)),
            ),
          ),
          close($, "index", "]"),
        ),
      function_call: ($) =>
        choice($._ordinary_call, $._format_call, $._hash_files_call),
      _ordinary_call: ($) =>
        call(
          $,
          choice(field("function", $.identifier), issue($, "invalid_function")),
          $._argument,
          $._argument,
        ),
      _format_call: ($) =>
        call(
          $,
          field("function", alias($._format_name, $.identifier)),
          $._format_argument,
          $._argument,
        ),
      _hash_files_call: ($) =>
        call(
          $,
          field("function", alias($._hash_files_name, $.identifier)),
          $._glob_argument,
          $._glob_argument,
        ),
      _index: ($) => expressions($, "index", "missing_operator"),
      _argument: ($) =>
        choice(
          expressions($, "argument", "missing_separator"),
          issue($, "missing_argument"),
        ),
      _format_argument: ($) => literalArgument($, $.format_string),
      _glob_argument: ($) => literalArgument($, $.glob_string),
      group: ($) =>
        seq(
          field("opening", alias($._group_open, "(")),
          choice(
            expressions($, "body", "missing_operator"),
            absent($, "expression"),
          ),
          close($, "group", ")"),
        ),
      _invalid_operand: ($) =>
        seq(
          choice(invalidToken($), issue($, "invalid_operator")),
          repeat(invalidToken($)),
        ),
      unary_expression: ($) =>
        prec.right(
          precedence.length,
          seq(
            field("operator", alias($._not, "!")),
            choice(operand($, "operand"), absent($, "operand")),
          ),
        ),
      binary_expression: ($) => {
        const left = field("left", $._expression);
        return choice(
          ...precedence.map((level, i) =>
            prec.left(
              i,
              choice(
                seq(left, operation($, level)),
                seq(
                  choice(
                    seq(left, $[`_before_${level}`], repeat(invalidToken($))),
                    $._invalid_operand,
                    issue($, "invalid_missing_operand"),
                  ),
                  $[`_${level}`],
                ),
              ),
            ),
          ),
        );
      },
      ...operationRules,
      string: ($) =>
        quoted(
          $,
          $._quote_open,
          repeat(
            choice($.string_content, $.escape, issue($, "invalid_encoding")),
          ),
        ),
      format_string: ($) =>
        quoted(
          $,
          $._format_open,
          optional(
            interrupted(
              choice(
                $.string_content,
                $.escape,
                $.format_escape,
                $.format_field,
              ),
              choice(
                issue($, "invalid_encoding"),
                issue($, "unexpected_format_close"),
                issue($, "incomplete_format_escape"),
              ),
            ),
          ),
        ),
      format_field: ($) =>
        seq(
          field("opening", alias($._format_field_open, "{")),
          choice(
            absent($, "format_index"),
            seq(choice($._format_index, $._bad_index), repeat($._bad_index)),
          ),
          close($, "format", "}"),
        ),
      _bad_index: ($) =>
        choice(
          issue($, "invalid_format_index"),
          issue($, "invalid_format_escape"),
          seq(issue($, "invalid_encoding"), optional($._format_index)),
        ),
      _format_index: ($) => field("index", $.format_index),
      _invalid_format_escape: ($) => $.escape,
      glob_string: ($) =>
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
            optional(alias($._glob_trailing_whitespace, $.glob_whitespace)),
          ),
        ),
      glob_pattern: ($) =>
        choice(
          $.glob_comment,
          seq(
            repeat1(seq($.glob_negation, optional($.glob_whitespace))),
            optional(globPath($)),
          ),
          globPath($),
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
      _glob_tail: ($) => seq($.glob_separator, optional(globComponent($))),
      _glob_part: ($) => choice($.glob_text, $.glob_set, $._glob_atom),
      _glob_rest: ($) =>
        choice(
          alias($._rest_text, $.glob_text),
          $._glob_atom,
          issue($, "invalid_encoding"),
        ),
      _glob_atom: ($) =>
        choice(
          $.glob_star,
          $.glob_question,
          $.glob_escape,
          alias($._escaped_padding, $.glob_escape),
          $.escape,
        ),
      _escaped_padding: ($) =>
        seq($._escaped_padding_start, token.immediate(/[ \t]/)),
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
        choice(
          seq(
            optional($.number_sign),
            choice($.special_number, issue($, "incomplete_number")),
          ),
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
              seq(optional($.number_sign), $._decimal),
            ),
            optional(issue($, "invalid_number")),
            $._number_end,
          ),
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
