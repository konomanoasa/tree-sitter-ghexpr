#ifndef TREE_SITTER_GHEXPR_SCANNER_H
#define TREE_SITTER_GHEXPR_SCANNER_H

#if GHEXPR_WINDOWS
#include "../ghexpr_windows/src/tree_sitter/parser.h"
#else
#include "../src/tree_sitter/parser.h"
#endif
#include "tokens.h"

#include <string.h>

static inline bool one_of(const char *characters, int32_t c) {
  for (; *characters; ++characters) {
    if (c == *characters) return true;
  }
  return false;
}

static inline bool space(int32_t c) {
  return c == ' ' || c == '\t' || c == '\n' || c == '\r';
}

static inline bool digit(int32_t c) {
  return c >= '0' && c <= '9';
}

static inline bool sign(int32_t c) {
  return c == '+' || c == '-';
}

static inline bool name_start(int32_t c) {
  return c == '_' || (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z');
}

static inline bool name_part(int32_t c) {
  return name_start(c) || digit(c) || c == '-';
}

static inline bool finish(TSLexer *l, enum Token token) {
  l->result_symbol = token;
  return true;
}

static inline bool take(TSLexer *l, enum Token token) {
  l->advance(l, false);
  l->mark_end(l);
  return finish(l, token);
}

static inline bool missing(TSLexer *l, enum Token token) {
  return finish(l, (enum Token)(token + (l->eof(l) ? 1 : 0)));
}

static inline bool scalar(TSLexer *l) {
  int32_t c = l->lookahead;
  l->advance(l, false);
  if (c < 0 || (c >= 0xdc00 && c < 0xe000)) return false;
  if (c < 0xd800 || c >= 0xdc00) return true;
  if (l->lookahead < 0xdc00 || l->lookahead >= 0xe000) return false;
  l->advance(l, false);
  return true;
}

static inline bool brace(int32_t c) {
  return c == '{' || c == '}';
}

static inline bool text_run(TSLexer *l, const char *ends, enum Token token) {
  bool text = scalar(l);
  l->mark_end(l);
  while (
    !l->eof(l) &&
    (name_part(l->lookahead) || !one_of(ends, l->lookahead)) &&
    scalar(l) == text
  )
    l->mark_end(l);
  return finish(l, text ? token : INVALID_ENCODING);
}

static inline bool string_part(TSLexer *l, bool format) {
  if (l->eof(l)) return finish(l, INCOMPLETE_MISSING_STRING_CLOSE);
  if (l->lookahead == '\'') {
    l->advance(l, false);
    l->mark_end(l);
    if (l->lookahead == '\'') return take(l, ESCAPE);
    return finish(l, QUOTE_CLOSE);
  }
  int32_t c = l->lookahead;
  if (format && brace(c)) {
    l->advance(l, false);
    l->mark_end(l);
    if (l->lookahead == c) return take(l, FORMAT_ESCAPE);
    if (c == '{') return finish(l, FORMAT_FIELD_OPEN);
    return finish(
      l,
      l->eof(l) ? INCOMPLETE_FORMAT_ESCAPE : UNEXPECTED_FORMAT_CLOSE
    );
  }
  return text_run(l, format ? "'{}" : "'", STRING_CONTENT);
}

static inline bool path_separator(int32_t c) {
  return c == '/' || (GHEXPR_WINDOWS && c == '\\');
}

static inline bool line_break(int32_t c) {
  return c == '\n' || c == '\r';
}

static inline bool padding(int32_t c) {
  return c == ' ' || c == '\t';
}

static inline bool line_end(TSLexer *l) {
  if (l->lookahead != '\'') return l->eof(l) || line_break(l->lookahead);
  l->advance(l, false);
  return l->lookahead != '\'';
}

static inline bool component_end(TSLexer *l) {
  if (path_separator(l->lookahead)) return true;
  while (padding(l->lookahead)) l->advance(l, false);
  return line_end(l);
}

static inline bool glob_escape(TSLexer *l, const bool *v, enum Token fallback) {
  l->advance(l, false);
  l->mark_end(l);
  int32_t c = l->lookahead;
  if (v[ESCAPED_PADDING_START] && padding(c)) {
    while (padding(l->lookahead)) l->advance(l, false);
    return finish(l, line_end(l) ? fallback : ESCAPED_PADDING_START);
  }
  if (
    c == '\'' || path_separator(c) || l->eof(l) || line_break(c) || !scalar(l)
  )
    return finish(l, fallback);
  l->mark_end(l);
  return finish(l, GLOB_ESCAPE);
}

static inline bool set_negation(int32_t c) {
  return c == '!' || c == '^';
}

static inline bool glob_set_start(TSLexer *l) {
  l->advance(l, false);
  l->mark_end(l);
  if (set_negation(l->lookahead)) l->advance(l, false);
  bool first = true;
  while (
    !l->eof(l) && !path_separator(l->lookahead) && !line_break(l->lookahead)
  ) {
    if (!first && l->lookahead == ']') return finish(l, GLOB_SET_OPEN);
    if (l->lookahead == '\\') {
      l->advance(l, false);
      if (l->lookahead == '\'') continue;
      if (l->eof(l) || line_break(l->lookahead) || path_separator(l->lookahead))
        break;
    } else if (line_end(l)) break;
    l->advance(l, false);
    first = false;
  }
  return finish(l, UNCLOSED_BRACKET);
}

static inline bool glob_element(TSLexer *l, const bool *v) {
  int32_t c = l->lookahead;
  if (v[GLOB_SET_NEGATION] && set_negation(c))
    return take(l, GLOB_SET_NEGATION);
  if (c == ']' && v[GLOB_SET_CLOSE]) return take(l, GLOB_SET_CLOSE);
  if (c == '\\') return glob_escape(l, v, GLOB_CHARACTER);
  if (c == '-' && v[GLOB_DASH]) {
    l->advance(l, false);
    l->mark_end(l);
    return finish(
      l,
      l->lookahead == ']' || !scalar(l) ? GLOB_CHARACTER : GLOB_DASH
    );
  }
  if (scalar(l)) {
    l->mark_end(l);
    return finish(l, GLOB_CHARACTER);
  }
  do l->mark_end(l);
  while (!scalar(l));
  return finish(l, INVALID_ENCODING);
}

static inline bool glob_part(TSLexer *l, const bool *v) {
  int32_t c = l->lookahead;
  if (l->eof(l) || c == '\'') return string_part(l, false);
  if (v[GLOB_CHARACTER]) return glob_element(l, v);
  if (line_break(c)) {
    l->advance(l, false);
    if (c == '\r' && l->lookahead == '\n') l->advance(l, false);
    l->mark_end(l);
    return finish(l, GLOB_NEWLINE);
  }
  if (v[GLOB_COMMENT_TEXT]) return text_run(l, "'\n\r", GLOB_COMMENT_TEXT);
  if (v[GLOB_COMMENT_OPEN] && c == '#') return take(l, GLOB_COMMENT_OPEN);
  if (v[GLOB_NEGATION] && c == '!') return take(l, GLOB_NEGATION);
  if (path_separator(c)) return take(l, GLOB_SEPARATOR);
  if (c == '?') return take(l, GLOB_QUESTION);
  if (c == '*') {
    if (v[GLOBSTAR_END]) return take(l, GLOBSTAR_END);
    l->advance(l, false);
    l->mark_end(l);
    if (v[GLOBSTAR_START] && l->lookahead == '*') {
      l->advance(l, false);
      if (component_end(l)) return finish(l, GLOBSTAR_START);
    }
    return finish(l, GLOB_STAR);
  }
  enum Token text = v[GLOB_REST_TEXT] ? GLOB_REST_TEXT : GLOB_TEXT;
  if (c == '\\') return glob_escape(l, v, text);
  if (c == '[' && v[GLOB_SET_OPEN]) return glob_set_start(l);
  if (c == '~' && v[GLOB_HOME]) {
    l->advance(l, false);
    l->mark_end(l);
    return finish(l, component_end(l) ? GLOB_HOME : text);
  }
  if (padding(c)) {
    while (padding(l->lookahead)) l->advance(l, false);
    l->mark_end(l);
    if (v[GLOB_TRAILING_WHITESPACE] && line_end(l))
      return finish(l, GLOB_TRAILING_WHITESPACE);
    return finish(l, v[GLOB_WHITESPACE] ? GLOB_WHITESPACE : text);
  }
  return text_run(
    l,
    text == GLOB_TEXT ? "'\n\r \t/\\*?[" : "'\n\r \t/\\*?",
    text
  );
}

static inline bool name(TSLexer *l, const bool *v) {
  char word[sizeof("hashFiles")] = {0};
  size_t size = 0;
  do {
    if (size < sizeof(word)) word[size++] = (char)l->lookahead;
    l->advance(l, false);
  } while (name_part(l->lookahead));
  l->mark_end(l);
  if (v[PROPERTY_NAME]) return finish(l, PROPERTY_NAME);
  if (size < sizeof(word)) {
    if (!strcmp(word, "Infinity") || !strcmp(word, "NaN"))
      return finish(l, SPECIAL_NUMBER);
    if (!strcmp(word, "true") || !strcmp(word, "false"))
      return finish(l, BOOLEAN);
    if (!strcmp(word, "null")) return finish(l, NULL_LITERAL);
    for (size_t i = 0; i < size; ++i) {
      if (word[i] >= 'A' && word[i] <= 'Z') word[i] += 'a' - 'A';
    }
    bool format = !strcmp(word, "format");
    if (format || !strcmp(word, "hashfiles")) {
      while (space(l->lookahead)) l->advance(l, false);
      if (l->lookahead == '(')
        return finish(l, format ? FORMAT_NAME : HASH_FILES_NAME);
    }
  }
  return finish(l, IDENTIFIER);
}

static inline bool operator_start(int32_t c) {
  return one_of("!<>=&|", c);
}

static inline bool boundary(TSLexer *l) {
  return l->eof(l) || one_of(")],}", l->lookahead);
}

static inline bool starts_value(int32_t c) {
  return name_start(c) || digit(c) || sign(c) || one_of(".('", c);
}

static inline bool stops(int32_t c, enum Token token) {
  if (token == TRAILING_INPUT) return false;
  if (space(c) || operator_start(c) || one_of(")],('", c)) return true;
  if (token == INVALID_CHARACTER) return starts_value(c);
  return c == '[' || c == '*' || (c == '.' && token == INVALID_PROPERTY);
}

static inline bool
run(TSLexer *l, const bool *v, enum Token token, bool started) {
  enum Token encoding =
    token == INVALID_DIGITS ? INVALID_DIGIT_ENCODING : INVALID_ENCODING;
  bool decoded = true;
  while (!l->eof(l) && !(decoded && stops(l->lookahead, token))) {
    int32_t c = l->lookahead;
    bool valid = scalar(l);
    if (started ? valid != decoded : !valid && !v[encoding]) break;
    if (
      c == '}' &&
      token != TRAILING_INPUT &&
      (l->lookahead == '}' || (l->eof(l) && !v[UNEXPECTED_EXPRESSION_CLOSE]))
    )
      break;
    started = true;
    decoded = valid;
    if (!space(c)) l->mark_end(l);
  }
  return started && finish(l, decoded ? token : encoding);
}

static inline bool hex_digit(int32_t c) {
  return digit(c) || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F');
}

static inline bool digits(TSLexer *l, enum Token token) {
  while (digit(l->lookahead)) l->advance(l, false);
  l->mark_end(l);
  return finish(l, token);
}

static inline bool format_field(TSLexer *l, const bool *v) {
  l->mark_end(l);
  int32_t c = l->lookahead;
  if (v[FORMAT_INDEX] && digit(c)) return digits(l, FORMAT_INDEX);
  if (v[FORMAT_CLOSE] && c == '}') return take(l, FORMAT_CLOSE);
  if (c == '\'') {
    l->advance(l, false);
    if (l->lookahead == '\'') return take(l, ESCAPE);
  } else if (!l->eof(l) && !brace(c)) {
    return text_run(l, "'{}", INVALID_FORMAT_INDEX);
  }
  enum Token token = v[INVALID_MISSING_FORMAT_INDEX]
    ? INVALID_MISSING_FORMAT_INDEX
    : INVALID_MISSING_FORMAT_CLOSE;
  return c == '\'' ? finish(l, token) : missing(l, token);
}

static inline size_t infinity_prefix(TSLexer *l) {
  static const char word[] = "Infinity";
  size_t size = 0;
  while (word[size] && l->lookahead == word[size]) {
    l->advance(l, false);
    ++size;
  }
  return name_part(l->lookahead) ? 0 : size;
}

static inline bool number_start(TSLexer *l) {
  int32_t c = l->lookahead;
  if (sign(c)) return take(l, NUMBER_SIGN);
  if (c == '.') return take(l, DECIMAL_POINT);
  if (c == '0') {
    l->advance(l, false);
    switch (l->lookahead) {
      case 'x':
        return take(l, HEX_PREFIX);
      case 'X':
        return take(l, INVALID_HEX_PREFIX);
      case 'o':
        return take(l, OCTAL_PREFIX);
      case 'O':
        return take(l, INVALID_OCTAL_PREFIX);
    }
  }
  return digits(l, INTEGER_DIGITS);
}

static inline bool number_part(TSLexer *l, const bool *v) {
  int32_t c = l->lookahead;
  if (v[DECIMAL_POINT] && c == '.') return take(l, DECIMAL_POINT);
  if (v[EXPONENT_MARKER] && (c == 'e' || c == 'E'))
    return take(l, EXPONENT_MARKER);
  if (v[EXPONENT_SIGN] && sign(c)) return take(l, EXPONENT_SIGN);
  if (v[HEX_DIGITS] && hex_digit(c)) {
    while (hex_digit(l->lookahead)) l->advance(l, false);
    l->mark_end(l);
    return finish(l, HEX_DIGITS);
  }
  if (v[OCTAL_DIGITS] && c >= '0' && c <= '7') {
    while (l->lookahead >= '0' && l->lookahead <= '7') l->advance(l, false);
    l->mark_end(l);
    return finish(l, OCTAL_DIGITS);
  }
  if (digit(c)) {
    if (v[INTEGER_DIGITS]) return digits(l, INTEGER_DIGITS);
    if (v[FRACTION_DIGITS]) return digits(l, FRACTION_DIGITS);
    if (v[EXPONENT_DIGITS]) return digits(l, EXPONENT_DIGITS);
  }
  if (v[SPECIAL_NUMBER] && c == 'I') {
    size_t size = infinity_prefix(l);
    l->mark_end(l);
    if (size == strlen("Infinity")) return finish(l, SPECIAL_NUMBER);
    if (size && l->eof(l)) return finish(l, INCOMPLETE_NUMBER);
    return run(l, v, INVALID_DIGITS, true);
  }
  if (v[INVALID_MISSING_DIGITS]) {
    if (l->eof(l)) return finish(l, INCOMPLETE_MISSING_DIGITS);
    return run(l, v, INVALID_DIGITS, false) ||
      finish(l, INVALID_MISSING_DIGITS);
  }
  return (v[INVALID_NUMBER] && run(l, v, INVALID_NUMBER, false)) ||
    finish(l, NUMBER_END);
}

static inline bool invalid_operator(TSLexer *l) {
  l->mark_end(l);
  while (one_of("=&|", l->lookahead)) {
    int32_t c = l->lookahead;
    l->advance(l, false);
    if (l->lookahead == c) break;
    l->mark_end(l);
  }
  return finish(l, INVALID_OPERATOR);
}

static inline bool operation(TSLexer *l, const bool *v) {
  int32_t c = l->lookahead;
  l->advance(l, false);
  bool pair = l->lookahead == (c == '&' || c == '|' ? c : '=');
  if (c == '!' && !pair) {
    if (v[MISSING_OPERATOR]) return finish(l, MISSING_OPERATOR);
    if (v[RESUME]) return finish(l, RESUME);
    if (v[IDENTIFIER]) {
      l->mark_end(l);
      return finish(l, NOT);
    }
  }
  if (v[IDENTIFIER] && (pair || c == '<' || c == '>'))
    return finish(l, INVALID_MISSING_OPERAND);
  l->mark_end(l);
  if (pair) {
    switch (c) {
      case '=':
        return take(l, EQUAL);
      case '!':
        return take(l, NOT_EQUAL);
      case '>':
        return take(l, GREATER_EQUAL);
      case '<':
        return take(l, LESS_EQUAL);
      case '&':
        return take(l, AND);
      default:
        return take(l, OR);
    }
  }
  if (c == '>') return finish(l, GREATER);
  if (c == '<') return finish(l, LESS);
  if (!v[IDENTIFIER] && l->eof(l)) return finish(l, INCOMPLETE_OPERATOR);
  return invalid_operator(l);
}

static inline bool signed_operator(TSLexer *l, bool at_eof) {
  if (!sign(l->lookahead)) return false;
  l->advance(l, false);
  if (l->eof(l)) return at_eof;
  int32_t c = l->lookahead;
  return !digit(c) && c != '.' && !infinity_prefix(l);
}

static inline enum Token level(TSLexer *l) {
  int32_t c = l->lookahead;
  if (!operator_start(c))
    return signed_operator(l, false) ? BEFORE_INVALID_OPERATION : END;
  l->advance(l, false);
  if (c == '<' || c == '>') return BEFORE_COMPARISON;
  if (l->lookahead == '=' && (c == '=' || c == '!')) return BEFORE_EQUALITY;
  if (l->lookahead == c && c == '&') return BEFORE_CONJUNCTION;
  if (l->lookahead == c && c == '|') return BEFORE_DISJUNCTION;
  return c == '!' ? END : BEFORE_INVALID_OPERATION;
}

static inline bool interruption(TSLexer *l) {
  while (!l->eof(l) && !stops(l->lookahead, INVALID_CHARACTER)) {
    int32_t c = l->lookahead;
    l->advance(l, false);
    if (c == '}' && l->lookahead == '}') return finish(l, END);
    while (space(l->lookahead)) l->advance(l, false);
  }
  return finish(l, level(l));
}

static inline bool operand_end(TSLexer *l, const bool *v) {
  int32_t c = l->lookahead;
  if (v[DOT] && c == '.') return take(l, DOT);
  if (v[INDEX_OPEN] && c == '[') return take(l, INDEX_OPEN);
  if (operator_start(c)) return operation(l, v);
  if (signed_operator(l, true)) return finish(l, BEFORE_INVALID_OPERATION);
  return starts_value(c) ? finish(l, END) : interruption(l);
}

static inline bool expression_open(TSLexer *l) {
  if (l->lookahead != '{') return missing(l, INVALID_MISSING_EXPRESSION_OPEN);
  l->advance(l, false);
  l->mark_end(l);
  if (l->lookahead == '{') return finish(l, EXPRESSION_OPEN);
  return finish(
    l,
    l->eof(l) ? INCOMPLETE_EXPRESSION_OPEN : INVALID_EXPRESSION_OPEN
  );
}

static inline bool delimiter(TSLexer *l, const bool *v) {
  int32_t c = l->lookahead;
  if (c == '}' && run(l, v, INVALID_CHARACTER, false)) return true;
  if (v[END]) return finish(l, END);
  static const struct {
    char character;
    enum Token token;
  } closings[] = {
    {')', CALL_CLOSE},
    {')', GROUP_CLOSE},
    {')', UNEXPECTED_GROUP_CLOSE},
    {']', INDEX_CLOSE},
    {']', UNEXPECTED_INDEX_CLOSE},
    {',', COMMA},
    {',', UNEXPECTED_COMMA},
  };
  for (size_t i = 0; i < sizeof(closings) / sizeof(closings[0]); ++i) {
    if (c == closings[i].character && v[closings[i].token])
      return take(l, closings[i].token);
  }
  if (c == ',' && v[MISSING_ARGUMENT]) return finish(l, MISSING_ARGUMENT);
  if (c == '}' && (v[EXPRESSION_CLOSE] || v[UNEXPECTED_EXPRESSION_CLOSE])) {
    l->mark_end(l);
    if (l->eof(l)) return finish(l, INCOMPLETE_EXPRESSION_CLOSE);
    return finish(
      l,
      v[EXPRESSION_CLOSE] ? EXPRESSION_CLOSE : UNEXPECTED_EXPRESSION_CLOSE
    );
  }
  if (l->eof(l) && v[INCOMPLETE_MISSING_EXPRESSION_CLOSE])
    return finish(l, INCOMPLETE_MISSING_EXPRESSION_CLOSE);

  static const enum Token required[] = {
    INVALID_MISSING_CALL_CLOSE,
    INVALID_MISSING_GROUP_CLOSE,
    INVALID_MISSING_INDEX_CLOSE,
    INVALID_MISSING_EXPRESSION,
    INVALID_MISSING_INDEX,
    INVALID_MISSING_OPERAND,
  };
  for (size_t i = 0; i < sizeof(required) / sizeof(required[0]); ++i) {
    if (v[required[i]]) return missing(l, required[i]);
  }
  return false;
}

static inline bool opening_quote(TSLexer *l, const bool *v) {
  if (!v[FORMAT_OPEN] && !v[GLOB_OPEN]) return take(l, QUOTE_OPEN);
  l->advance(l, false);
  l->mark_end(l);
  while (!l->eof(l)) {
    int32_t c = l->lookahead;
    l->advance(l, false);
    if (c != '\'') continue;
    if (l->lookahead == '\'') {
      l->advance(l, false);
      continue;
    }
    while (space(l->lookahead)) l->advance(l, false);
    if (!boundary(l)) return finish(l, QUOTE_OPEN);
    if (l->lookahead == '}') {
      l->advance(l, false);
      if (l->lookahead != '}' && !l->eof(l)) return finish(l, QUOTE_OPEN);
    }
    break;
  }
  return finish(l, v[FORMAT_OPEN] ? FORMAT_OPEN : GLOB_OPEN);
}

static inline bool primary(TSLexer *l, const bool *v) {
  int32_t c = l->lookahead;
  if (name_start(c)) return name(l, v);
  if (digit(c) || c == '.' || sign(c)) return number_start(l);
  if (c == '(') return take(l, GROUP_OPEN);
  if (c == '\'') return opening_quote(l, v);
  if (c == '*' && v[WILDCARD]) return take(l, WILDCARD);
  return run(l, v, INVALID_CHARACTER, false);
}

static inline bool property(TSLexer *l, const bool *v, enum Token otherwise) {
  if (name_start(l->lookahead)) return name(l, v);
  return run(l, v, INVALID_PROPERTY, false) || finish(l, otherwise);
}

static inline bool scan(TSLexer *l, const bool *v) {
  if (v[ERROR_SENTINEL]) return false;
  if (v[FORMAT_INDEX] || v[FORMAT_CLOSE]) return format_field(l, v);
  if (v[STRING_CONTENT]) return string_part(l, v[FORMAT_ESCAPE]);
  if (v[GLOB_NEWLINE] || v[GLOB_CHARACTER] || v[GLOBSTAR_END])
    return glob_part(l, v);
  if (!v[IDENTIFIER] && (v[NUMBER_END] || v[INVALID_MISSING_DIGITS])) {
    l->mark_end(l);
    return number_part(l, v);
  }
  if (v[EXPRESSION_OPEN]) {
    l->mark_end(l);
    return expression_open(l);
  }
  if (
    v[PROPERTY_NAME] &&
    v[END] &&
    !l->eof(l) &&
    !stops(l->lookahead, INVALID_PROPERTY)
  ) {
    l->mark_end(l);
    return property(l, v, END);
  }
  while (space(l->lookahead)) l->advance(l, true);
  l->mark_end(l);
  int32_t c = l->lookahead;
  if (v[END_OF_FILE] && l->eof(l)) return finish(l, END_OF_FILE);
  if (v[TRAILING_INPUT]) return run(l, v, TRAILING_INPUT, false);
  if (v[PROPERTY_NAME] && !v[END]) {
    if (c == '*') return take(l, WILDCARD);
    if (c == '\'') return take(l, QUOTE_OPEN);
    if (l->eof(l)) return finish(l, INCOMPLETE_MISSING_PROPERTY);
    return property(l, v, INVALID_MISSING_PROPERTY);
  }
  if (v[CALL_OPEN] && c == '(') return take(l, CALL_OPEN);
  if (v[END] && !v[RESUME])
    return v[BEFORE_EQUALITY] ? operand_end(l, v) : finish(l, END);
  if (boundary(l)) return delimiter(l, v);
  if (v[PREFIX] && c == '$') return take(l, PREFIX);
  if (operator_start(c)) return operation(l, v);
  if (starts_value(c)) {
    if (v[MISSING_SEPARATOR]) return finish(l, MISSING_SEPARATOR);
    if (v[MISSING_OPERATOR]) return finish(l, MISSING_OPERATOR);
  }
  if (v[IDENTIFIER]) return primary(l, v);
  if (v[RESUME] && starts_value(c)) return finish(l, RESUME);
  if (sign(c)) {
    l->advance(l, false);
    return invalid_operator(l);
  }
  return run(l, v, INVALID_CHARACTER, false);
}

#endif
