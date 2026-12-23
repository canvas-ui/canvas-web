export const DEFAULT_WORKSPACE_TREE_NAME = 'directory'
export const BACKENDS_TREE_NAME = 'backends'

// Tree type from a well-known tree name. The structural trees 'directory'
// and 'backends' are both directory trees. Custom
// trees should be resolved via listWorkspaceTrees instead. The server resolves
// a known tree by its own type, so this hint only decides for unknown trees.
export const treeTypeForName = (treeName?: string | null): 'context' | 'directory' =>
  !treeName || treeName === 'directory' || treeName === BACKENDS_TREE_NAME ? 'directory' : 'context'
