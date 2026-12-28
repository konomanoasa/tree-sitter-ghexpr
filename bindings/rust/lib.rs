use tree_sitter_language::LanguageFn;

unsafe extern "C" {
  fn tree_sitter_ghexpr() -> *const ();
  fn tree_sitter_ghexpr_windows() -> *const ();
}

pub const LANGUAGE_GHEXPR: LanguageFn =
  unsafe { LanguageFn::from_raw(tree_sitter_ghexpr) };
pub const NODE_TYPES_GHEXPR: &str = include_str!("../../src/node-types.json");
pub const HIGHLIGHTS_QUERY_GHEXPR: &str =
  include_str!("../../queries/highlights.scm");

pub const LANGUAGE_GHEXPR_WINDOWS: LanguageFn =
  unsafe { LanguageFn::from_raw(tree_sitter_ghexpr_windows) };
pub const NODE_TYPES_GHEXPR_WINDOWS: &str =
  include_str!("../../ghexpr_windows/src/node-types.json");
pub const HIGHLIGHTS_QUERY_GHEXPR_WINDOWS: &str =
  include_str!("../../ghexpr_windows/queries/highlights.scm");
