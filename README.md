# tree-sitter-ghexpr

[![CI](https://github.com/konomanoasa/tree-sitter-ghexpr/actions/workflows/ci.yaml/badge.svg)](https://github.com/konomanoasa/tree-sitter-ghexpr/actions/workflows/ci.yaml)
[![crates.io](https://img.shields.io/crates/v/konomanoasa-tree-sitter-ghexpr?color=ea7233)](https://crates.io/crates/konomanoasa-tree-sitter-ghexpr)
[![npm](https://img.shields.io/npm/v/@konomanoasa/tree-sitter-ghexpr?color=ea7233)](https://www.npmjs.com/package/@konomanoasa/tree-sitter-ghexpr)
[![pkg.go.dev](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fpkg.go.dev%2Fv1%2Fmodule%2Fgithub.com%2Fkonomanoasa%2Ftree-sitter-ghexpr&query=%24.version&label=pkg.go.dev&color=ea7233)](https://pkg.go.dev/github.com/konomanoasa/tree-sitter-ghexpr/bindings/go)
[![PyPI](https://img.shields.io/pypi/v/konomanoasa-tree-sitter-ghexpr?color=ea7233)](https://pypi.org/project/konomanoasa-tree-sitter-ghexpr/)
[![Swift Package Index](https://img.shields.io/github/v/tag/konomanoasa/tree-sitter-ghexpr?sort=semver&label=swift%20package%20index&color=ea7233)](https://swiftpackageindex.com/konomanoasa/tree-sitter-ghexpr)
[![Wasm](https://img.shields.io/github/v/release/konomanoasa/tree-sitter-ghexpr?label=wasm&color=ea7233)](https://github.com/konomanoasa/tree-sitter-ghexpr/releases/latest)

[Tree-sitter](https://tree-sitter.github.io/tree-sitter/) grammars for
GitHub Actions expressions.

These grammars were written from scratch.

## Installation

```sh
npm install @konomanoasa/tree-sitter-ghexpr
```

## Grammars

| Grammar ID       | Dialect         |
| ---------------- | --------------- |
| `ghexpr`         | Linux and macOS |
| `ghexpr_windows` | Windows         |

## Development

```sh
npm ci
npm test
```

## Specifications

- [GitHub Actions expression syntax](https://docs.github.com/en/actions/concepts/workflows-and-actions/expressions#about-expressions)
- [GitHub Actions expressions](https://docs.github.com/en/actions/reference/workflows-and-actions/expressions)
- [GitHub Actions context access](https://docs.github.com/en/actions/reference/workflows-and-actions/contexts#available-contexts)
- [@actions/glob patterns](https://github.com/actions/toolkit/blob/main/packages/glob/README.md#patterns)

## License

[MIT](LICENSE)
