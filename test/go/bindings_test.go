package tree_sitter_ghexpr_test

import (
	"testing"

	grammar "github.com/konomanoasa/tree-sitter-ghexpr/bindings/go"
	sitter "github.com/tree-sitter/go-tree-sitter"
)

func TestLanguagesParseGlobBackslashes(t *testing.T) {
	const input = `hashFiles('src\*.js')`
	for _, tc := range []struct {
		name     string
		language *sitter.Language
		leaf     string
		text     string
	}{
		{"ghexpr", sitter.NewLanguage(grammar.LanguageGhexpr()), "glob_escape", `\*`},
		{"ghexpr_windows", sitter.NewLanguage(grammar.LanguageGhexprWindows()), "glob_separator", `\`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			parser := sitter.NewParser()
			defer parser.Close()
			if err := parser.SetLanguage(tc.language); err != nil {
				t.Fatal(err)
			}
			source := []byte(input)
			tree := parser.Parse(source, nil)
			if tree == nil {
				t.Fatal("parser returned no tree")
			}
			defer tree.Close()
			root := tree.RootNode()
			if root.Kind() != "expression" || root.HasError() || root.Utf8Text(source) != input {
				t.Fatalf("expected a complete expression, got %s", root.ToSexp())
			}
			leaf := root.DescendantForByteRange(14, 15)
			if leaf == nil || leaf.Kind() != tc.leaf || leaf.Utf8Text(source) != tc.text {
				t.Fatalf("expected %s %q, got %s", tc.leaf, tc.text, root.ToSexp())
			}
			if tc.leaf == "glob_separator" {
				star := root.DescendantForByteRange(15, 16)
				if star == nil || star.Kind() != "glob_star" || star.Utf8Text(source) != "*" {
					t.Fatalf("expected wildcard, got %s", root.ToSexp())
				}
			}
		})
	}
}
