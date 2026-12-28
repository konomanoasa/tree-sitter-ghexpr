#ifndef TREE_SITTER_GHEXPR_H_
#define TREE_SITTER_GHEXPR_H_

typedef struct TSLanguage TSLanguage;

#ifdef __cplusplus
extern "C" {
#endif

const TSLanguage *tree_sitter_ghexpr(void);
const TSLanguage *tree_sitter_ghexpr_windows(void);

#ifdef __cplusplus
}
#endif

#endif
