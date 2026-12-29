#include <Python.h>

typedef struct TSLanguage TSLanguage;

const TSLanguage *tree_sitter_ghexpr(void);
const TSLanguage *tree_sitter_ghexpr_windows(void);

static PyObject *language_ghexpr(PyObject *self, PyObject *args) {
  (void)self;
  (void)args;
  return PyCapsule_New(
    (void *)tree_sitter_ghexpr(),
    "tree_sitter.Language",
    NULL
  );
}

static PyObject *language_ghexpr_windows(PyObject *self, PyObject *args) {
  (void)self;
  (void)args;
  return PyCapsule_New(
    (void *)tree_sitter_ghexpr_windows(),
    "tree_sitter.Language",
    NULL
  );
}

static PyMethodDef methods[] = {
  {"language_ghexpr",
    language_ghexpr,
    METH_NOARGS,
    "Return the ghexpr language capsule."},
  {"language_ghexpr_windows",
    language_ghexpr_windows,
    METH_NOARGS,
    "Return the ghexpr_windows language capsule."},
  {NULL, NULL, 0, NULL},
};

static struct PyModuleDef module = {
  PyModuleDef_HEAD_INIT,
  .m_name = "binding",
  .m_size = -1,
  .m_methods = methods,
};

PyMODINIT_FUNC PyInit_binding(void) {
  return PyModule_Create(&module);
}
