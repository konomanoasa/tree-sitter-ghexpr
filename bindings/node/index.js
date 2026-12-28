import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import load from "node-gyp-build";

const binding = load(fileURLToPath(new URL("../..", import.meta.url)));

function read(path) {
  return readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
}

function language(name, path = name) {
  const result = binding[name];
  result.nodeTypeInfo = JSON.parse(read(`${path}/src/node-types.json`));
  result.HIGHLIGHTS_QUERY = read(`${path}/queries/highlights.scm`);
  return result;
}

export const ghexpr = language("ghexpr", ".");
export const ghexpr_windows = language("ghexpr_windows");
