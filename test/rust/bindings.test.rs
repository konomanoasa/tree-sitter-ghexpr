use konomanoasa_tree_sitter_ghexpr as grammar;
use tree_sitter::{Language, Parser, Query, QueryCursor, StreamingIterator};

fn check_language(
  name: &str,
  language: Language,
  node_types: &str,
  highlights: &str,
) {
  let mut parser = Parser::new();
  parser.set_language(&language).unwrap();
  assert_eq!(language.name(), Some(name));
  let tree = parser.parse("", None).unwrap();
  let root = tree.root_node();
  assert!(!node_types.trim().is_empty());

  let query = Query::new(&language, highlights).unwrap();
  let mut cursor = QueryCursor::new();
  let mut matches = cursor.matches(&query, root, b"".as_slice());
  while matches.next().is_some() {}
}

#[test]
fn ghexpr_parses_empty_input_and_runs_highlights() {
  check_language(
    "ghexpr",
    grammar::LANGUAGE_GHEXPR.into(),
    grammar::NODE_TYPES_GHEXPR,
    grammar::HIGHLIGHTS_QUERY_GHEXPR,
  );
}

#[test]
fn ghexpr_windows_parses_empty_input_and_runs_highlights() {
  check_language(
    "ghexpr_windows",
    grammar::LANGUAGE_GHEXPR_WINDOWS.into(),
    grammar::NODE_TYPES_GHEXPR_WINDOWS,
    grammar::HIGHLIGHTS_QUERY_GHEXPR_WINDOWS,
  );
}
