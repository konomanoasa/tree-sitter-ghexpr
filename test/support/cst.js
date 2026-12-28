export function issues(node) {
  const found = [];
  function visit(parent) {
    for (const child of parent.namedChildren) {
      if (child.type === "syntax_issue") {
        const outcome = child.firstNamedChild;
        found.push([
          parent.type,
          outcome.type,
          outcome.firstNamedChild.type,
          child.startIndex,
          child.endIndex,
        ]);
      }
      visit(child);
    }
  }
  visit(node);
  return found;
}
