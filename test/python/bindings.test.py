import unittest
from importlib.resources import files
from types import CapsuleType

import tree_sitter_ghexpr as grammar

from tree_sitter import Language, Parser, Query, QueryCursor


class BindingsTest(unittest.TestCase):
    def test_packaged_queries_capture_glob_backslashes(self):
        source = rb"hashFiles('src\*.js')"
        for name, capsule, highlights, expected in [
            (
                "ghexpr",
                grammar.language_ghexpr(),
                grammar.HIGHLIGHTS_QUERY_GHEXPR,
                [("string.escape", "glob_escape", rb"\*")],
            ),
            (
                "ghexpr_windows",
                grammar.language_ghexpr_windows(),
                grammar.HIGHLIGHTS_QUERY_GHEXPR_WINDOWS,
                [
                    ("punctuation.delimiter", "glob_separator", b"\\"),
                    ("character.special", "glob_star", b"*"),
                ],
            ),
        ]:
            with self.subTest(language=name):
                self.assertIsInstance(capsule, CapsuleType)
                language = Language(capsule)
                self.assertEqual(language.name, name)
                tree = Parser(language).parse(source)
                self.assertEqual(tree.root_node.type, "expression")
                self.assertFalse(tree.root_node.has_error)
                self.assertEqual(tree.root_node.text, source)
                captures = QueryCursor(Query(language, highlights)).captures(
                    tree.root_node
                )
                self.assertEqual(
                    sorted(
                        (capture, node.type, node.text)
                        for capture, nodes in captures.items()
                        for node in nodes
                        if 14 <= node.start_byte < 16
                    ),
                    sorted(expected),
                )

    def test_package_contains_python_type_files(self):
        package = files(grammar)
        for filename in ("binding.pyi", "py.typed"):
            with self.subTest(filename=filename):
                self.assertTrue(package.joinpath(filename).is_file())


if __name__ == "__main__":
    unittest.main()
