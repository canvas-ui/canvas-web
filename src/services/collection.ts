import { API_ROUTES } from '@/config/api'
import { api } from '@/lib/api'
import type { Document } from '@/types/workspace'

export type CollectionConfig = {
  title?: string
  tag?: string
  documentType?: string
  folders?: string[]
  recursive?: boolean
  pageSize?: number
  viewMode?: 'table' | 'card' | 'tile'
}

type Placement = { workspaceId: string; treeName: string; layerId: string; path: string }
export type FolderSources = { parent: string; treeType: 'context' | 'directory'; folders: string[] }

export function collectionAt({ workspaceId, treeName, layerId, path }: Placement) {
  const url = API_ROUTES.workspaces + '/' + encodeURIComponent(workspaceId) + '/canvases/' + encodeURIComponent(layerId) + '/collection'
  const tree = '?tree=' + encodeURIComponent(treeName)
  return {
    sources: () => api.post<FolderSources>(url + '/sources' + tree, { path }),
    list: (config: CollectionConfig, page: number, browse: boolean) =>
      api.post<{ parent: string; documents: Document[]; totalCount: number }>(url + tree, { path, config, page, browse }),
    tag: (config: CollectionConfig, ids: number[], action: 'add' | 'remove') =>
      api.post(url + '/tag' + tree, { path, config, ids, action }),
  }
}
