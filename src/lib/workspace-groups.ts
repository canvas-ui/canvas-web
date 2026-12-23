export function workspaceGroups<T extends { workspaceActive?: boolean }>(items: T[]) {
  const active: T[] = []
  const inactive: T[] = []
  for (const item of items) {
    if (item.workspaceActive === false) inactive.push(item)
    else active.push(item)
  }
  return { active, inactive }
}

// Reordering one section must leave the other section's saved positions intact.
export function replaceWorkspaceGroup<T extends { workspaceActive?: boolean }>(items: T[], active: boolean, reordered: T[]) {
  let index = 0
  return items.map(item => (item.workspaceActive !== false) === active ? reordered[index++] : item)
}
