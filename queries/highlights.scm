(identifier) @variable

(function_call
  function: (identifier) @function.call)

(property_name) @variable.member

(boolean) @boolean

(null) @constant.builtin

[
  (number_sign)
  (integer_digits)
  (decimal_point)
  (fraction_digits)
  (exponent_marker)
  (exponent_sign)
  (exponent_digits)
  (hex_prefix)
  (hex_digits)
  (octal_prefix)
  (octal_digits)
  (special_number)
  (format_index)
] @number

(string_content) @string

[
  (glob_text)
  (glob_character)
  (glob_home)
] @string.special.path

[
  (globstar)
  (glob_star)
  (glob_question)
] @character.special

(glob_comment
  [
    "#"
    (glob_text)
  ] @comment)

[
  (escape)
  (format_escape)
  (glob_escape)
] @string.escape

[
  "$"
  "{"
  "}"
] @punctuation.special

[
  "'"
  ","
  (glob_separator)
] @punctuation.delimiter

[
  (wildcard)
  (glob_negation)
  "-"
  "."
  "!"
  "<"
  "<="
  ">"
  ">="
  "=="
  "!="
  "&&"
  "||"
] @operator

[
  "("
  ")"
  "["
  "]"
] @punctuation.bracket
