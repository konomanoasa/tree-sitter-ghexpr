use konomanoasa_tree_sitter_ghexpr as grammar;
use tree_sitter::{Language, Parser, Query, QueryCursor, StreamingIterator};

fn assert_binding(
  name: &str,
  language: Language,
  node_types: &str,
  highlights: &str,
  expected: &[(&str, &str, &str)],
) {
  let source = r"hashFiles('src\*.js')";
  let mut parser = Parser::new();
  parser.set_language(&language).unwrap();
  assert_eq!(language.name(), Some(name));
  let tree = parser.parse(source, None).unwrap();
  let root = tree.root_node();
  assert_eq!(root.kind(), "expression");
  assert_eq!(root.byte_range(), 0..source.len());
  assert!(!root.has_error());
  assert!(node_types.contains("\"glob_pattern\""));
  let query = Query::new(&language, highlights).unwrap();
  let mut cursor = QueryCursor::new();
  let mut captures = cursor.captures(&query, root, source.as_bytes());
  let mut actual = Vec::new();
  while let Some((matched, index)) = captures.next() {
    let capture = matched.captures()[*index];
    if (14..16).contains(&capture.node.start_byte()) {
      actual.push((
        query.capture_names()[capture.index as usize],
        capture.node.kind(),
        capture.node.utf8_text(source.as_bytes()).unwrap(),
      ));
    }
  }
  assert_eq!(actual, expected);
}

#[test]
fn ghexpr_highlights_glob_backslashes() {
  assert_binding(
    "ghexpr",
    grammar::LANGUAGE_GHEXPR.into(),
    grammar::NODE_TYPES_GHEXPR,
    grammar::HIGHLIGHTS_QUERY_GHEXPR,
    &[("string.escape", "glob_escape", r"\*")],
  );
}

#[test]
fn ghexpr_windows_highlights_glob_backslashes() {
  assert_binding(
    "ghexpr_windows",
    grammar::LANGUAGE_GHEXPR_WINDOWS.into(),
    grammar::NODE_TYPES_GHEXPR_WINDOWS,
    grammar::HIGHLIGHTS_QUERY_GHEXPR_WINDOWS,
    &[
      ("punctuation.delimiter", "glob_separator", r"\"),
      ("character.special", "glob_star", "*"),
    ],
  );
}
