import { useLocation, useNavigate } from 'react-router-dom'
import { buildWorkspaceUrl } from '@/utils/url-params'

/** Open the workspace's canvas editor, preserving the current view when possible. */
export function useCreateCanvas() {
  const navigate = useNavigate()
  const location = useLocation()
  return (workspace: string, path: string, tree: string) => {
    const pathname = buildWorkspaceUrl(workspace, path, tree)
    const same = location.pathname === pathname
    const params = new URLSearchParams(same ? location.search : '')
    params.set('createCanvas', '1')
    navigate({ pathname, search: params.toString(), hash: same ? location.hash : '' })
  }
}
