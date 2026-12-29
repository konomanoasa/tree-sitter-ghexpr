export function snapshot(node) {
  return [
    node.type,
    node.isNamed,
    node.isMissing,
    node.startIndex,
    node.endIndex,
    node.startPosition,
    node.endPosition,
    node.childCount
      ? node.children.map((child, index) => [
          node.fieldNameForChild(index),
          snapshot(child),
        ])
      : node.text,
  ];
}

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
