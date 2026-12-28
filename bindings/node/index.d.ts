import type { Language } from "tree-sitter";

type Grammar = Language & {
  HIGHLIGHTS_QUERY: string;
};

export declare const ghexpr: Grammar;
export declare const ghexpr_windows: Grammar;
