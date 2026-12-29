#ifndef TREE_SITTER_GHEXPR_SCANNER_H
#define TREE_SITTER_GHEXPR_SCANNER_H

#if GHEXPR_WINDOWS
#include "../ghexpr_windows/src/tree_sitter/parser.h"
#else
#include "../src/tree_sitter/parser.h"
#endif
#include "tokens.h"

#include <string.h>

static inline bool space(int32_t c) {
  return c == ' ' || c == '\t' || c == '\n' || c == '\r';
}

static inline bool digit(int32_t c) {
  return c >= '0' && c <= '9';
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

static inline bool string_run(TSLexer *l, bool format, enum Token token) {
  bool text = scalar(l);
  l->mark_end(l);
  while (
    !l->eof(l) && l->lookahead != '\'' && !(format && brace(l->lookahead))
  ) {
    if (scalar(l) != text) break;
    l->mark_end(l);
  }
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
    return finish(l, c == '{' ? FORMAT_FIELD_OPEN : UNEXPECTED_FORMAT_CLOSE);
  }
  return string_run(l, format, STRING_CONTENT);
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

static inline bool glob_escape(TSLexer *l, enum Token fallback) {
  l->advance(l, false);
  l->mark_end(l);
  if (
    l->lookahead == '\'' || l->eof(l) || line_break(l->lookahead) || !scalar(l)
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
  if (c == '\\') return glob_escape(l, GLOB_CHARACTER);
  if (c == '-' && v[GLOB_DASH]) {
    l->advance(l, false);
    l->mark_end(l);
    return finish(
      l,
      l->lookahead == ']' || !scalar(l) ? GLOB_CHARACTER : GLOB_DASH
    );
  }
  bool valid = scalar(l);
  l->mark_end(l);
  return finish(l, valid ? GLOB_CHARACTER : INVALID_ENCODING);
}

static inline bool glob_run(TSLexer *l, enum Token token) {
  bool text = scalar(l);
  l->mark_end(l);
  while (!l->eof(l)) {
    int32_t c = l->lookahead;
    if (c == '\'' || line_break(c)) break;
    if (
      token != GLOB_COMMENT_TEXT &&
      (padding(c) ||
        c == '/' ||
        c == '\\' ||
        c == '*' ||
        c == '?' ||
        (c == '[' && token == GLOB_TEXT))
    )
      break;
    if (scalar(l) != text) break;
    l->mark_end(l);
  }
  return finish(l, text ? token : INVALID_ENCODING);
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
  if (v[GLOB_COMMENT_TEXT]) return glob_run(l, GLOB_COMMENT_TEXT);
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
  if (c == '\\') return glob_escape(l, text);
  if (c == '[' && v[GLOB_SET_OPEN]) return glob_set_start(l);
  if (c == '~' && v[GLOB_HOME]) {
    l->advance(l, false);
    l->mark_end(l);
    return finish(l, component_end(l) ? GLOB_HOME : text);
  }
  if (padding(c)) {
    while (padding(l->lookahead)) l->advance(l, false);
    l->mark_end(l);
    return finish(
      l,
      v[GLOB_COMMENT_OPEN] || line_end(l) ? GLOB_WHITESPACE : text
    );
  }
  return glob_run(l, text);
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
    if (!strcmp(word, "Infinity") || (v[IDENTIFIER] && !strcmp(word, "NaN")))
      return finish(l, SPECIAL_NUMBER);
    if (!v[IDENTIFIER] && l->eof(l) && !strncmp("Infinity", word, size))
      return finish(l, INCOMPLETE_NUMBER);
    if (!strcmp(word, "true") || !strcmp(word, "false"))
      return finish(l, BOOLEAN);
    if (!strcmp(word, "null")) return finish(l, NULL_LITERAL);
    if (v[FORMAT_NAME] || v[HASH_FILES_NAME]) {
      for (size_t i = 0; i < size; ++i) {
        if (word[i] >= 'A' && word[i] <= 'Z') word[i] += 'a' - 'A';
      }
      bool format = v[FORMAT_NAME] && !strcmp(word, "format");
      if (format || (v[HASH_FILES_NAME] && !strcmp(word, "hashfiles"))) {
        while (space(l->lookahead)) l->advance(l, false);
        if (l->lookahead == '(')
          return finish(l, format ? FORMAT_NAME : HASH_FILES_NAME);
      }
    }
  }
  return finish(l, v[IDENTIFIER] ? IDENTIFIER : INVALID_DIGITS);
}

static inline bool operator_start(int32_t c) {
  return c == '!' || c == '<' || c == '>' || c == '=' || c == '&' || c == '|';
}

static inline bool boundary(TSLexer *l) {
  int32_t c = l->lookahead;
  return l->eof(l) || c == ')' || c == ']' || c == ',' || c == '}';
}

static inline bool decoding_boundary(int32_t c) {
  return c < 0 || (c >= 0xd800 && c < 0xe000);
}

static inline bool separator(TSLexer *l) {
  int32_t c = l->lookahead;
  return boundary(l) ||
    space(c) ||
    operator_start(c) ||
    c == '(' ||
    c == '[' ||
    c == '\'' ||
    c == '*' ||
    decoding_boundary(c);
}

static inline bool starts_value(int32_t c) {
  return c == '\'' ||
    c == '(' ||
    name_start(c) ||
    digit(c) ||
    c == '.' ||
    c == '-' ||
    c == '+' ||
    c == '!';
}

static inline bool invalid(TSLexer *l, enum Token token) {
  bool decoded = scalar(l);
  l->mark_end(l);
  while (!l->eof(l)) {
    int32_t c = l->lookahead;
    if (
      decoded &&
      token != TRAILING_INPUT &&
      (space(c) || boundary(l) || operator_start(c) || starts_value(c))
    )
      break;
    if (scalar(l) != decoded) break;
    if (!space(c)) l->mark_end(l);
  }
  if (decoded) return finish(l, token);
  return finish(
    l,
    token == INVALID_DIGITS ? INVALID_DIGIT_ENCODING : INVALID_ENCODING
  );
}

static inline bool run(TSLexer *l, enum Token token) {
  do {
    l->advance(l, false);
  } while (!separator(l) && (token != INVALID_PROPERTY || l->lookahead != '.'));
  l->mark_end(l);
  return finish(l, token);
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
    return string_run(l, true, INVALID_FORMAT_INDEX);
  }
  enum Token token = v[FORMAT_INDEX] ? INVALID_MISSING_FORMAT_INDEX
                                     : INVALID_MISSING_FORMAT_CLOSE;
  return c == '\'' ? finish(l, token) : missing(l, token);
}

static inline bool number_start(TSLexer *l) {
  int32_t c = l->lookahead;
  if (c == '-' || c == '+') return take(l, NUMBER_SIGN);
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
  if (v[EXPONENT_SIGN] && (c == '-' || c == '+')) return take(l, EXPONENT_SIGN);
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
  if (v[SPECIAL_NUMBER] && c == 'I') return name(l, v);
  if (v[INVALID_MISSING_DIGITS]) {
    if (decoding_boundary(c)) return invalid(l, INVALID_DIGITS);
    if (separator(l)) return missing(l, INVALID_MISSING_DIGITS);
    return run(l, INVALID_DIGITS);
  }
  if (v[INVALID_NUMBER] && !separator(l)) return run(l, INVALID_NUMBER);
  return finish(l, NUMBER_END);
}

static inline bool operation(TSLexer *l, const bool *v) {
  int32_t c = l->lookahead;
  l->advance(l, false);
  bool pair = l->lookahead == (c == '&' || c == '|' ? c : '=');
  if (v[IDENTIFIER]) {
    if (c == '!' && !pair) {
      l->mark_end(l);
      return finish(l, NOT);
    }
    if (pair || c == '<' || c == '>')
      return finish(
        l,
        v[INVALID_MISSING_OPERAND] ? INVALID_MISSING_OPERAND : MISSING_LEFT
      );
  }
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
  return finish(
    l,
    !v[IDENTIFIER] && l->eof(l) ? INCOMPLETE_OPERATOR : INVALID_OPERATOR
  );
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
  if (v[END]) return finish(l, END);
  int32_t c = l->lookahead;
  if (c == ')' && v[CALL_CLOSE]) return take(l, CALL_CLOSE);
  if (c == ')' && v[GROUP_CLOSE]) return take(l, GROUP_CLOSE);
  if (c == ']' && v[INDEX_CLOSE]) return take(l, INDEX_CLOSE);
  if (c == ',' && v[MISSING_ARGUMENT]) return finish(l, MISSING_ARGUMENT);
  if (c == ',' && v[COMMA]) return take(l, COMMA);
  if (c == '}') {
    l->advance(l, false);
    if (l->lookahead == '}') {
      if (v[EXPRESSION_CLOSE] || v[UNEXPECTED_EXPRESSION_CLOSE]) {
        l->mark_end(l);
        return finish(
          l,
          v[EXPRESSION_CLOSE] ? EXPRESSION_CLOSE : UNEXPECTED_EXPRESSION_CLOSE
        );
      }
    } else if (v[EXPRESSION_CLOSE] && l->eof(l)) {
      l->mark_end(l);
      return finish(l, INCOMPLETE_EXPRESSION_CLOSE);
    } else if (!l->eof(l) || v[UNEXPECTED_EXPRESSION_CLOSE]) {
      l->mark_end(l);
      return finish(l, v[PROPERTY_NAME] ? INVALID_PROPERTY : INVALID_CHARACTER);
    }
  }

  static const enum Token required[] = {
    INVALID_MISSING_PROPERTY,
    INVALID_MISSING_CALL_CLOSE,
    INVALID_MISSING_GROUP_CLOSE,
    INVALID_MISSING_INDEX_CLOSE,
    INVALID_MISSING_EXPRESSION,
    INVALID_MISSING_INDEX,
    INVALID_MISSING_OPERAND,
  };
  for (size_t i = 0; i < sizeof(required) / sizeof(required[0]); ++i) {
    if (v[required[i]])
      return c == '}' ? finish(l, required[i]) : missing(l, required[i]);
  }
  if (l->eof(l))
    return v[EXPRESSION_CLOSE] &&
      finish(l, INCOMPLETE_MISSING_EXPRESSION_CLOSE);
  if (c == ',') return take(l, UNEXPECTED_COMMA);
  return take(l, c == ')' ? UNEXPECTED_GROUP_CLOSE : UNEXPECTED_INDEX_CLOSE);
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
    break;
  }
  return finish(l, v[FORMAT_OPEN] ? FORMAT_OPEN : GLOB_OPEN);
}

static inline bool primary(TSLexer *l, const bool *v) {
  int32_t c = l->lookahead;
  if (name_start(c)) return name(l, v);
  if (digit(c) || c == '.' || c == '-' || c == '+') return number_start(l);
  if (c == '(') return take(l, GROUP_OPEN);
  if (c == '\'') return opening_quote(l, v);
  if (c == '*' && v[WILDCARD]) return take(l, WILDCARD);
  if (operator_start(c)) return operation(l, v);
  return invalid(l, INVALID_CHARACTER);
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
  while (space(l->lookahead)) l->advance(l, true);
  l->mark_end(l);
  int32_t c = l->lookahead;
  if (v[END_OF_FILE] && l->eof(l)) return finish(l, END_OF_FILE);
  if (v[TRAILING_INPUT]) return invalid(l, TRAILING_INPUT);
  if (boundary(l)) return delimiter(l, v);
  if (v[PREFIX] && c == '$') return take(l, PREFIX);
  if (v[PROPERTY_NAME]) {
    if (name_start(c)) return name(l, v);
    if (c == '*') return take(l, WILDCARD);
    if (c == '.' || c == '[' || operator_start(c))
      return missing(l, INVALID_MISSING_PROPERTY);
    if (!separator(l)) return run(l, INVALID_PROPERTY);
    return invalid(l, INVALID_PROPERTY);
  }
  if (v[IDENTIFIER]) return primary(l, v);
  if (v[RESUME] && starts_value(c)) return finish(l, RESUME);
  if (v[CALL_OPEN] && c == '(') return take(l, CALL_OPEN);
  if (v[DOT] && c == '.') return take(l, DOT);
  if (v[INDEX_OPEN] && c == '[') return take(l, INDEX_OPEN);
  if (v[EQUAL] && operator_start(c)) return operation(l, v);
  if (v[EQUAL] && (c == '+' || c == '-')) {
    l->advance(l, false);
    int32_t next = l->lookahead;
    if (!digit(next) && next != '.' && next != 'I') {
      l->mark_end(l);
      return finish(l, INVALID_OPERATOR);
    }
  }
  if (v[END]) return finish(l, END);
  if (starts_value(c))
    return finish(l, v[CALL_CLOSE] ? MISSING_SEPARATOR : MISSING_OPERATOR);
  return invalid(l, INVALID_CHARACTER);
}

#endif
