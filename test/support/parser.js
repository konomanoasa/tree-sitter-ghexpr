import { ghexpr, ghexpr_windows } from "@konomanoasa/tree-sitter-ghexpr";
import Parser from "tree-sitter";

export const languages = [
  { name: "ghexpr", scope: "source.ghexpr", language: ghexpr },
  {
    name: "ghexpr_windows",
    scope: "source.ghexpr.windows",
    language: ghexpr_windows,
  },
];

export function createParser(language) {
  const parser = new Parser();
  parser.setLanguage(language);
  return parser;
}
