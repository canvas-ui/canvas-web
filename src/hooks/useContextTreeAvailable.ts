import { useEffect, useState } from 'react'
import { listWorkspaceTrees } from '@/services/workspace'

// The context tab addresses the tree named "context". Other named trees
// have their own workspace URLs.
export function useContextTreeAvailable(workspaceName?: string | null) {
  const [availableIn, setAvailableIn] = useState<string>()
  useEffect(() => {
    if (!workspaceName) return
    let cancelled = false
    listWorkspaceTrees(workspaceName).then(rows => {
      if (!cancelled) setAvailableIn(rows.some(tree => tree.name === 'context' && tree.type === 'context') ? workspaceName : undefined)
    }).catch(() => { if (!cancelled) setAvailableIn(undefined) })
    return () => { cancelled = true }
  }, [workspaceName])
  return !!workspaceName && workspaceName === availableIn
}
