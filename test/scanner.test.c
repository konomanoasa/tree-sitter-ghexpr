#include <assert.h>
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <string.h>

#include "tree_sitter/parser.h"

#define COUNT(array) (sizeof(array) / sizeof((array)[0]))

struct MockLexer {
  TSLexer lexer;
  const int32_t *input;
  size_t length;
  size_t offset;
  size_t mark;
};

static void mock_advance(TSLexer *lexer, bool skip) {
  (void)skip;
  struct MockLexer *mock = (struct MockLexer *)lexer;
  if (mock->offset < mock->length) {
    mock->offset += 1;
  }
  lexer->lookahead =
    mock->offset < mock->length ? mock->input[mock->offset] : 0;
}

static void mock_mark_end(TSLexer *lexer) {
  struct MockLexer *mock = (struct MockLexer *)lexer;
  mock->mark = mock->offset;
}

static bool mock_eof(const TSLexer *lexer) {
  const struct MockLexer *mock = (const struct MockLexer *)lexer;
  return mock->offset == mock->length;
}

static void
init_mock_lexer(struct MockLexer *mock, const int32_t *input, size_t length) {
  *mock = (struct MockLexer){
    .lexer =
      {
        .lookahead = length == 0 ? 0 : input[0],
        .result_symbol = UINT16_MAX,
        .advance = mock_advance,
        .mark_end = mock_mark_end,
        .eof = mock_eof,
      },
    .input = input,
    .length = length,
    .mark = SIZE_MAX,
  };
}

#if GHEXPR_WINDOWS
#include "../ghexpr_windows/src/scanner.c"
#define SCANNER(name) tree_sitter_ghexpr_windows_external_scanner_##name
#else
#include "../src/scanner.c"
#define SCANNER(name) tree_sitter_ghexpr_external_scanner_##name
#endif

static void test_stateless_lifecycle_and_serialization(void) {
  enum { SENTINEL_BYTE = 0x5a };
  void *scanner = SCANNER(create)();
  assert(scanner == NULL);
  char buffer[TREE_SITTER_SERIALIZATION_BUFFER_SIZE];
  memset(buffer, SENTINEL_BYTE, sizeof(buffer));
  assert(SCANNER(serialize)(scanner, buffer) == 0);
  for (size_t index = 0; index < sizeof(buffer); index += 1) {
    assert(buffer[index] == SENTINEL_BYTE);
  }
  SCANNER(deserialize)(scanner, NULL, 0);
  SCANNER(deserialize)(scanner, buffer, sizeof(buffer));
  SCANNER(destroy)(scanner);
}

static void check_scan(
  const int32_t *input,
  size_t length,
  const bool valid[TOKEN_COUNT],
  enum Token token,
  size_t mark,
  size_t offset
) {
  struct MockLexer mock;
  init_mock_lexer(&mock, input, length);
  assert(valid[token]);
  assert(SCANNER(scan)(NULL, &mock.lexer, valid));
  assert(mock.lexer.result_symbol == token);
  assert(mock.mark == mark);
  assert(mock.offset == offset);
}

static void test_recovery_sentinel_declines_without_advancing(void) {
  struct MockLexer mock;
  const int32_t input[] = {' ', 'a'};
  init_mock_lexer(&mock, input, COUNT(input));
  bool valid[TOKEN_COUNT] = {false};
  for (size_t i = 0; i < TOKEN_COUNT; ++i) valid[i] = true;
  assert(!SCANNER(scan)(NULL, &mock.lexer, valid));
  assert(mock.offset == 0);
  assert(mock.lexer.result_symbol == UINT16_MAX);
}

static void test_missing_operand_leaves_operator_and_closing_tokens(void) {
  const bool valid[TOKEN_COUNT] = {
    [IDENTIFIER] = true,
    [INVALID_MISSING_OPERAND] = true,
    [INCOMPLETE_MISSING_OPERAND] = true,
  };
  const int32_t op[] = {' ', '!', '='};
  const int32_t close[] = {'\n', ')'};
  check_scan(op, COUNT(op), valid, INVALID_MISSING_OPERAND, 1, 2);
  check_scan(close, COUNT(close), valid, INVALID_MISSING_OPERAND, 1, 1);
  check_scan(NULL, 0, valid, INCOMPLETE_MISSING_OPERAND, 0, 0);
}

static void test_property_names_override_literal_tokens(void) {
  const int32_t word[] = {'t', 'r', 'u', 'e', '.'};
  const bool value[TOKEN_COUNT] = {[IDENTIFIER] = true, [BOOLEAN] = true};
  const bool property[TOKEN_COUNT] = {[PROPERTY_NAME] = true};
  check_scan(word, COUNT(word), value, BOOLEAN, 4, 4);
  check_scan(word, COUNT(word), property, PROPERTY_NAME, 4, 4);
}

static void
test_string_scanning_keeps_a_split_scalar_and_stops_before_bad_bytes(void) {
  const bool valid[TOKEN_COUNT] = {
    [STRING_CONTENT] = true,
    [ESCAPE] = true,
    [INVALID_ENCODING] = true,
    [QUOTE_CLOSE] = true,
  };
  const int32_t string[] = {0, 0xd83d, 0xde00, -1, -1, 'a', '\'', '\''};
  check_scan(string, COUNT(string), valid, STRING_CONTENT, 3, 4);
  check_scan(string + 3, COUNT(string) - 3, valid, INVALID_ENCODING, 2, 3);
  check_scan(string + 6, 2, valid, ESCAPE, 2, 2);
  check_scan(string + 7, 1, valid, QUOTE_CLOSE, 1, 1);
}

static void
test_digit_boundaries_do_not_skip_layout_or_merge_encoding_errors(void) {
  const bool valid[TOKEN_COUNT] = {
    [EXPONENT_DIGITS] = true,
    [INVALID_MISSING_DIGITS] = true,
    [INCOMPLETE_MISSING_DIGITS] = true,
    [INVALID_DIGIT_ENCODING] = true,
  };
  const int32_t digits[] = {'1', '2', ' ', -1};
  check_scan(digits, COUNT(digits), valid, EXPONENT_DIGITS, 2, 2);
  check_scan(digits + 2, 2, valid, INVALID_MISSING_DIGITS, 0, 0);
  check_scan(digits + 3, 1, valid, INVALID_DIGIT_ENCODING, 1, 1);
  check_scan(NULL, 0, valid, INCOMPLETE_MISSING_DIGITS, 0, 0);
}

static void test_opening_braces_must_immediately_follow_the_prefix(void) {
  const bool valid[TOKEN_COUNT] = {
    [EXPRESSION_OPEN] = true,
    [INVALID_MISSING_EXPRESSION_OPEN] = true,
    [INCOMPLETE_MISSING_EXPRESSION_OPEN] = true,
    [INCOMPLETE_EXPRESSION_OPEN] = true,
    [INVALID_EXPRESSION_OPEN] = true,
  };
  const int32_t start[] = {' ', '{', '{', 'x'};
  check_scan(start, COUNT(start), valid, INVALID_MISSING_EXPRESSION_OPEN, 0, 0);
  check_scan(start + 1, 3, valid, EXPRESSION_OPEN, 1, 1);
  check_scan(start + 2, 2, valid, INVALID_EXPRESSION_OPEN, 1, 1);
  check_scan(start + 2, 1, valid, INCOMPLETE_EXPRESSION_OPEN, 1, 1);
  check_scan(NULL, 0, valid, INCOMPLETE_MISSING_EXPRESSION_OPEN, 0, 0);
}

static void test_only_the_outer_expression_starts_the_closing_pair(void) {
  const int32_t braces[] = {'}', '}'};
  const bool index[TOKEN_COUNT] = {
    [INDEX_CLOSE] = true,
    [INVALID_MISSING_INDEX_CLOSE] = true,
    [INCOMPLETE_MISSING_INDEX_CLOSE] = true,
    [INVALID_CHARACTER] = true,
  };
  const bool delimited[TOKEN_COUNT] = {
    [EXPRESSION_CLOSE] = true,
    [INCOMPLETE_EXPRESSION_CLOSE] = true,
    [INVALID_CHARACTER] = true,
  };
  const bool bare[TOKEN_COUNT] = {
    [UNEXPECTED_EXPRESSION_CLOSE] = true,
    [INVALID_CHARACTER] = true
  };
  check_scan(braces, COUNT(braces), index, INVALID_MISSING_INDEX_CLOSE, 0, 1);
  check_scan(braces, COUNT(braces), delimited, EXPRESSION_CLOSE, 1, 1);
  check_scan(braces, COUNT(braces), bare, UNEXPECTED_EXPRESSION_CLOSE, 1, 1);
  check_scan(braces, 1, index, INCOMPLETE_MISSING_INDEX_CLOSE, 0, 1);
  check_scan(braces, 1, delimited, INCOMPLETE_EXPRESSION_CLOSE, 1, 1);
  check_scan(braces, 1, bare, INVALID_CHARACTER, 1, 1);
  const int32_t stray[] = {'}', '@', '}', '}'};
  check_scan(stray, 2, index, INVALID_CHARACTER, 2, 2);
  check_scan(stray, COUNT(stray), delimited, INVALID_CHARACTER, 2, 3);
}

static void test_operator_precedence_is_known_before_invalid_tokens(void) {
  const bool operand[TOKEN_COUNT] = {
    [END] = true,
    [EQUAL] = true,
    [BEFORE_EQUALITY] = true,
    [BEFORE_CONJUNCTION] = true,
    [BEFORE_INVALID_OPERATION] = true,
  };
  const int32_t equality[] = {'@', ' ', -1, '!', '='};
  const int32_t conjunction[] = {'}', '&', '&'};
  const int32_t incomplete[] = {'@', '&'};
  const int32_t negation[] = {'@', '!', 'b'};
  const int32_t closing[] = {'@', '}', '}', '=', '='};
  check_scan(equality, COUNT(equality), operand, BEFORE_EQUALITY, 0, 4);
  check_scan(
    conjunction,
    COUNT(conjunction),
    operand,
    BEFORE_CONJUNCTION,
    0,
    2
  );
  check_scan(
    incomplete,
    COUNT(incomplete),
    operand,
    BEFORE_INVALID_OPERATION,
    0,
    2
  );
  check_scan(negation, COUNT(negation), operand, END, 0, 2);
  check_scan(closing, COUNT(closing), operand, END, 0, 2);
}

static void
test_call_names_stop_before_layout_and_require_an_open_parenthesis(void) {
  const bool valid[TOKEN_COUNT] =
    {[IDENTIFIER] = true, [FORMAT_NAME] = true, [HASH_FILES_NAME] = true};
  const int32_t format[] = {'F', 'o', 'R', 'm', 'a', 'T', ' ', '\n', '('};
  const int32_t hash[] = {'h', 'A', 's', 'H', 'f', 'i', 'L', 'e', 's', '('};
  const int32_t longer[] = {'f', 'o', 'r', 'm', 'a', 't', '2', '('};
  check_scan(format, COUNT(format), valid, FORMAT_NAME, 6, 8);
  check_scan(hash, COUNT(hash), valid, HASH_FILES_NAME, 9, 9);
  check_scan(hash, 9, valid, IDENTIFIER, 9, 9);
  check_scan(longer, COUNT(longer), valid, IDENTIFIER, 7, 7);
}

static void test_direct_literal_lookahead_marks_only_the_opening_quote(void) {
  const bool format[TOKEN_COUNT] =
    {[IDENTIFIER] = true, [FORMAT_OPEN] = true, [QUOTE_OPEN] = true};
  const bool glob[TOKEN_COUNT] =
    {[IDENTIFIER] = true, [GLOB_OPEN] = true, [QUOTE_OPEN] = true};
  const int32_t escaped[] = {'\'', 'x', '\'', '\'', ')', '\'', ' ', ','};
  const int32_t binary[] = {'\'', '*', '\'', ' ', '='};
  const int32_t index[] = {'\'', '*', '\'', '['};
  check_scan(escaped, COUNT(escaped), format, FORMAT_OPEN, 1, 7);
  check_scan(escaped, 4, glob, GLOB_OPEN, 1, 4);
  check_scan(binary, COUNT(binary), format, QUOTE_OPEN, 1, 4);
  check_scan(index, COUNT(index), glob, QUOTE_OPEN, 1, 3);
}

static void test_glob_tokens_follow_the_selected_grammar(void) {
  const bool valid[TOKEN_COUNT] = {
    [GLOB_NEWLINE] = true,
    [GLOB_SEPARATOR] = true,
    [GLOB_ESCAPE] = true,
    [GLOB_SET_OPEN] = true,
    [UNCLOSED_BRACKET] = true,
    [GLOB_TEXT] = true
  };
  const int32_t path[] = {'\\', '*', '.'};
  const int32_t set[] = {'[', 'a', '-', 'z', ']', '\''};
  const int32_t text[] = {'[', 'a', '[', 'b', '\'', ']'};
  if (GHEXPR_WINDOWS) {
    check_scan(path, COUNT(path), valid, GLOB_SEPARATOR, 1, 1);
  } else {
    check_scan(path, COUNT(path), valid, GLOB_ESCAPE, 2, 2);
  }
  check_scan(set, COUNT(set), valid, GLOB_SET_OPEN, 1, 4);
  check_scan(text, COUNT(text), valid, UNCLOSED_BRACKET, 1, 5);
}

int main(void) {
  test_glob_tokens_follow_the_selected_grammar();
  test_call_names_stop_before_layout_and_require_an_open_parenthesis();
  test_direct_literal_lookahead_marks_only_the_opening_quote();
  test_opening_braces_must_immediately_follow_the_prefix();
  test_only_the_outer_expression_starts_the_closing_pair();
  test_operator_precedence_is_known_before_invalid_tokens();
  test_stateless_lifecycle_and_serialization();
  test_recovery_sentinel_declines_without_advancing();
  test_missing_operand_leaves_operator_and_closing_tokens();
  test_property_names_override_literal_tokens();
  test_string_scanning_keeps_a_split_scalar_and_stops_before_bad_bytes();
  test_digit_boundaries_do_not_skip_layout_or_merge_encoding_errors();
  return 0;
}
