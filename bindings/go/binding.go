package tree_sitter_ghexpr

// #cgo CFLAGS: -std=c17 -I${SRCDIR}/../../src
// #include "../c/tree_sitter/tree-sitter-ghexpr.h"
import "C"

import "unsafe"

func LanguageGhexpr() unsafe.Pointer {
	return unsafe.Pointer(C.tree_sitter_ghexpr())
}

func LanguageGhexprWindows() unsafe.Pointer {
	return unsafe.Pointer(C.tree_sitter_ghexpr_windows())
}
