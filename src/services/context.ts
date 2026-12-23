import { getFieldSortedDocuments, isDocumentFieldSort } from '@/lib/document-sort';
import { CONTEXT_DELETED_EVENT } from '@/lib/context-deletion';
import { API_ROUTES } from '@/config/api';
import { api } from '@/lib/api';
import type { TreeNode, ContextQueryOptions, GeoSelection } from '@/types/workspace';
// Removed import for Context and Workspace as they are global types from src/types/api.d.ts

// Type for the payload when creating a context
// Based on current usage in ContextsPage: id, url, description, workspaceId, baseUrl
// Global Context type already includes most of these. We need to ensure `workspace` is `workspaceId` for the POST.
// And make sure other non-provided fields are optional or handled.
type CreateContextPayload = Pick<Context, 'id' | 'url'> &
                            Partial<Pick<Context, 'name' | 'description' | 'baseUrl' | 'metadata'>> &
                            { workspaceId: string; treeType?: 'context' | 'directory'; treeId?: string };

type UnknownRecord = Record<string, unknown>;
type PaginationOptions = {
  ids?: number[] | null;
  geoSelection?: GeoSelection | null;
  includeUnlocated?: boolean;
  signal?: AbortSignal;
  includeServerContext?: boolean;
  includeClientContext?: boolean;
  limit?: number;
  offset?: number;
  page?: number;
  q?: string;
  /** Stacked refinement queries (repeated ?q=): each narrows the previous, last ranks. Wins over `q`. */
  queries?: string[];
  anyOf?: string[];
  noneOf?: string[];
  sortBy?: string;
  order?: 'asc' | 'desc';
  /** When false, the context skips folding its STORED binding — the caller drives filters (live preview). */
  applyContextSpec?: boolean;
};

interface ApiPayload<T = unknown> {
  payload: T;
  message?: string;
  status?: string;
  statusCode?: number;
}

interface DocumentResponse {
  data: Array<{
    id: number;
    schema: string;
    schemaVersion: string;
    data: UnknownRecord;
    metadata: {
      contentType: string;
      contentEncoding: string;
    };
    indexOptions: {
      checksumAlgorithms: string[];
      checksumFields: string[];
      ftsSearchFields: string[];
      vectorEmbeddingFields: string[];
      embeddingOptions: {
        embeddingModel: string;
        embeddingDimensions: number;
        embeddingProvider: string;
        embeddingProviderOptions: UnknownRecord;
        chunking: {
          type: string;
          chunkSize: number;
          chunkOverlap: number;
        };
      };
    };
    createdAt: string;
    updatedAt: string;
    checksumArray: string[];
  }>;
  count: number;
  error: string | null;
}

export async function listContexts(): Promise<Context[]> {
  try {
    // The API returns a ResponseObject with contexts in the payload field
    const response = await api.get<Context[]>(API_ROUTES.contexts);

    // Ensure we always return an array even if the response structure is unexpected
    if (Array.isArray(response)) {
      return response;
    } else {
      console.warn('listContexts: response.payload is not an array:', response);
      return [];
    }
  } catch (error) {
    console.error('Failed to list contexts:', error);
    throw error;
  }
}

function withOwnerId(endpoint: string, ownerId?: string): string {
  if (!ownerId) return endpoint;
  const sep = endpoint.includes('?') ? '&' : '?';
  return `${endpoint}${sep}ownerId=${encodeURIComponent(ownerId)}`;
}

export async function getContext(id: string, ownerId?: string): Promise<Context> {
  try {
    const endpoint = withOwnerId(`${API_ROUTES.contexts}/${id}`, ownerId);
    const response = await api.get<Context>(endpoint);
    if (response && response) {
      return response;
    }
    throw new Error('Context data not found in API response');
  } catch (error) {
    console.error(`Failed to get context ${id}:`, error);
    throw error;
  }
}

export async function getSharedContext(contextId: string, ownerId?: string): Promise<Context> {
  return await getContext(contextId, ownerId);
}

export async function createContext(contextData: CreateContextPayload): Promise<Context> {
  try {
    const response = await api.post<{ context: Context }>(API_ROUTES.contexts, contextData);
    if (response && response && response.context) {
      return response.context;
    }
    throw new Error('Created context data not found in API response');
  } catch (error) {
    console.error('Failed to create context:', error);
    throw error;
  }
}

export async function patchContext(id: string, updates: { name?: string; description?: string; metadata?: Record<string, unknown>; features?: { allOf: string[]; anyOf: string[]; noneOf: string[] }; filters?: string[]; queryOptions?: ContextQueryOptions }, ownerId?: string): Promise<Context> {
  try {
    const endpoint = withOwnerId(`${API_ROUTES.contexts}/${id}`, ownerId);
    const response = await api.put<{ context: Context }>(endpoint, updates);
    if (response?.context) {
      return response.context;
    }
    throw new Error('Updated context data not found in API response');
  } catch (error) {
    console.error(`Failed to patch context ${id}:`, error);
    throw error;
  }
}

export async function updateContext(id: string, updates: { name?: string | null; baseUrl?: string | null; order?: number }, ownerId?: string): Promise<Context> {
  try {
    const endpoint = withOwnerId(`${API_ROUTES.contexts}/${id}`, ownerId);
    const response = await api.put<{ context: Context }>(endpoint, updates);
    if (response?.context) {
      return response.context;
    }
    throw new Error('Updated context data not found in API response');
  } catch (error) {
    console.error(`Failed to update context ${id}:`, error);
    throw error;
  }
}

export async function updateContextUrl(id: string, url: string, ownerId?: string, treeName?: string): Promise<Context> {
  try {
    const endpoint = withOwnerId(`${API_ROUTES.contexts}/${id}/url`, ownerId);
    const response = await api.post<{ url: string; treeId?: string }>(endpoint, { url, ...(treeName ? { treeName } : {}) });
    if (response && response && response.url) {
      // The URL update endpoint returns just the URL, not the full context
      // We'll need to fetch the context again or return a partial update
      return { url: response.url, treeId: response.treeId } as Context;
    }
    throw new Error('Updated context data not found in API response');
  } catch (error) {
    console.error(`Failed to update context URL for ${id}:`, error);
    throw error;
  }
}

export async function deleteContext(id: string, ownerId?: string): Promise<void> {
  try {
    const endpoint = withOwnerId(`${API_ROUTES.contexts}/${id}`, ownerId);
    await api.delete<null>(endpoint);
    window.dispatchEvent(new CustomEvent(CONTEXT_DELETED_EVENT, { detail: { id, ownerId } }));
  } catch (error) {
    console.error(`Failed to delete context ${id}:`, error);
    throw error;
  }
}

export async function getContextDocuments(
  id: string,
  featureArray: string[] = [],
  filterArray: string[] = [],
  options: PaginationOptions = {},
  ownerId?: string
): Promise<DocumentResponse['data'] & { count?: number; totalCount?: number }> {
  try {
    if (options.ids?.length === 0) return Object.assign([], { count: 0, totalCount: 0 });
    if (isDocumentFieldSort(options.sortBy)) {
      const response = await getFieldSortedDocuments(options, async pagination => {
        const payload = await getContextDocuments(id, featureArray, filterArray, {
          ...options, ...pagination, sortBy: undefined, order: 'asc',
        }, ownerId);
        return { payload, count: payload.count, totalCount: payload.totalCount };
      });
      return Object.assign(response.payload, { count: response.count, totalCount: response.totalCount });
    }
    const params = new URLSearchParams();
    if (options.geoSelection) {
      params.set('geoSelection', JSON.stringify(options.geoSelection));
      params.set('includeUnlocated', String(options.includeUnlocated === true));
    }
    options.ids?.forEach(id => params.append('ids', String(id)));
    featureArray.forEach(feature => params.append('allOf', feature));
    filterArray.forEach(filter => params.append('filters', filter));
    (options.anyOf || []).filter(Boolean).forEach(k => params.append('anyOf', k));
    (options.noneOf || []).filter(Boolean).forEach(k => params.append('noneOf', k));
    if (options.sortBy) params.append('sortBy', options.sortBy);
    if (options.order) params.append('order', options.order);
    if (options.applyContextSpec === false) params.append('applyContextSpec', 'false');
    if (ownerId) params.append('ownerId', ownerId);
    if (options.includeServerContext !== undefined) {
      params.append('includeServerContext', options.includeServerContext.toString());
    }
    if (options.includeClientContext !== undefined) {
      params.append('includeClientContext', options.includeClientContext.toString());
    }
    if (options.limit !== undefined) params.append('limit', options.limit.toString());
    if (options.offset !== undefined) params.append('offset', options.offset.toString());
    if (options.page !== undefined) params.append('page', options.page.toString());
    const queryStack = (options.queries && options.queries.length ? options.queries : (options.q ? [options.q] : []))
      .map(s => s.trim()).filter(Boolean);
    queryStack.forEach(term => params.append('q', term));

    const url = `${API_ROUTES.contexts}/${id}/documents${params.toString() ? '?' + params.toString() : ''}`;
    // Envelope variant: the pagination counts stitched onto the array below
    // live on the envelope, not in the payload.
    const response = await api.getEnvelope<DocumentResponse['data']>(url, { signal: options.signal });
    const documents = response.payload;

    if (Array.isArray(documents)) {
      // Attach pagination metadata to the array
      const result = documents as DocumentResponse['data'] & { count?: number; totalCount?: number };
      result.count = response.count ?? undefined;
      result.totalCount = response.totalCount ?? undefined;
      return result;
    } else {
      console.warn('getContextDocuments: payload is not an array:', documents);
      return [];
    }
  } catch (error) {
    console.error(`Failed to get context documents for ${id}:`, error);
    throw error;
  }
}

export async function getSharedContextDocuments(
  contextId: string,
  featureArray: string[] = [],
  filterArray: string[] = [],
  options: PaginationOptions = {},
  ownerId?: string
): Promise<DocumentResponse['data'] & { count?: number; totalCount?: number }> {
  return await getContextDocuments(contextId, featureArray, filterArray, options, ownerId);
}

// Context sharing functions
export interface ContextShare {
  userEmail: string;
  accessLevel?: string;
  description?: string;
  sharedAt?: string;
}

// Owner-only: the server rejects this for contexts shared *with* you, so
// callers should treat a failure as "no shares to show" rather than an error.
export async function listContextShares(contextId: string): Promise<ContextShare[]> {
  const response = await api.get<ContextShare[]>(
    `${API_ROUTES.contexts}/${contextId}/shares`
  );
  return Array.isArray(response) ? response : [];
}

export async function grantContextAccess(contextId: string, sharedWithUserId: string, accessLevel: string): Promise<{ message: string }> {
  try {
    const response = await api.post<ApiPayload<UnknownRecord>>(
      `${API_ROUTES.contexts}/${contextId}/shares`,
      { userEmail: sharedWithUserId, accessLevel }
    );
    return { message: response.message || 'Context access granted' };
  } catch (error) {
    console.error(`Failed to grant context access:`, error);
    throw error;
  }
}

export async function revokeContextAccess(contextId: string, sharedWithUserId: string): Promise<{ message:string }> {
  try {
    const response = await api.delete<ApiPayload<UnknownRecord>>(
      `${API_ROUTES.contexts}/${contextId}/shares/${encodeURIComponent(sharedWithUserId)}`
    );
    return { message: response.message || 'Context access revoked' };
  } catch (error) {
    console.error(`Failed to revoke context access:`, error);
    throw error;
  }
}

export async function getContextTree(id: string, ownerId?: string): Promise<TreeNode> {
  try {
    const endpoint = withOwnerId(`${API_ROUTES.contexts}/${id}/tree`, ownerId);
    // api.get already unwraps the envelope — the response IS the tree.
    const response = await api.get<TreeNode>(endpoint);
    if (response) {
      return response;
    }
    throw new Error('Context tree data not found in API response');
  } catch (error) {
    console.error(`Failed to get context tree for ${id}:`, error);
    throw error;
  }
}

// Remove documents from a context (non-destructive, just unlink)
export async function removeDocumentsFromContext(
  contextId: string,
  documentIds: (string | number)[] | string | number,
  ownerId?: string,
  _contextSpec?: string
): Promise<{ message: string }> {
  try {
    void _contextSpec;
    // Ensure documentIds is always an array
    const idsArray = Array.isArray(documentIds) ? documentIds : [documentIds];

    const params = new URLSearchParams();
    const endpoint = `${API_ROUTES.contexts}/${contextId}/documents/remove${params.toString() ? `?${params.toString()}` : ''}`;

    const response = await api.delete<string>(
        withOwnerId(endpoint, ownerId),
        {
          body: JSON.stringify(idsArray),
          headers: { 'Content-Type': 'application/json' }
        }
    );
    return { message: response || 'Documents removed from context' };
  } catch (error) {
    console.error(`Failed to remove documents from context ${contextId}:`, error);
    throw error;
  }
}

// Permanently delete documents from DB (owner-only)
export async function deleteDocumentsFromContext(
  contextId: string,
  documentIds: (string | number)[] | string | number,
  ownerId?: string,
  _contextSpec?: string
): Promise<{ message: string }> {
  try {
    void _contextSpec;
    // Ensure documentIds is always an array
    const idsArray = Array.isArray(documentIds) ? documentIds : [documentIds];

    const params = new URLSearchParams();
    const endpoint = `${API_ROUTES.contexts}/${contextId}/documents${params.toString() ? `?${params.toString()}` : ''}`;

    return await api.delete<{ message: string }>(
      withOwnerId(endpoint, ownerId),
      {
        body: JSON.stringify(idsArray),
        headers: { 'Content-Type': 'application/json' }
      }
    );
  } catch (error) {
    console.error(`Failed to delete documents from context ${contextId}:`, error);
    throw error;
  }
}

// Insert/paste documents to context at specific path
export async function pasteDocumentsToContext(contextId: string, path: string, documentIds: number[], ownerId?: string): Promise<boolean> {
  try {
    const ids = Array.isArray(documentIds) ? documentIds : [documentIds];
    await api.post<ApiPayload>(
      withOwnerId(`${API_ROUTES.contexts}/${contextId}/documents`, ownerId),
      { documentIds: ids, context: path }
    );
    return true;
  } catch (error) {
    console.error(`Failed to paste documents to context path ${path}:`, error);
    throw error;
  }
}

// ─── Context tree path operations ─────────────────────────────────────────────

export async function insertContextPath(contextId: string, path: string, autoCreateLayers = true): Promise<boolean> {
  const response = await api.post<boolean>(`${API_ROUTES.contexts}/${contextId}/tree/paths`, { path, autoCreateLayers })
  return response ?? true
}

export async function removeContextPath(contextId: string, path: string, recursive = false): Promise<boolean> {
  const params = new URLSearchParams({ path, recursive: recursive.toString() })
  const response = await api.delete<boolean>(`${API_ROUTES.contexts}/${contextId}/tree/paths?${params}`)
  return response ?? true
}

export async function updateContextPath(contextId: string, path: string, updates: Record<string, unknown>): Promise<boolean> {
  const response = await api.patch<boolean>(`${API_ROUTES.contexts}/${contextId}/tree/paths`, { path, ...updates })
  return response ?? true
}

export async function moveContextPath(contextId: string, from: string, to: string, recursive = false, options: { mergeDown?: boolean } = {}): Promise<boolean> {
  const response = await api.post<boolean>(`${API_ROUTES.contexts}/${contextId}/tree/paths/move`, { from, to, recursive, ...(options.mergeDown ? { mergeDown: true } : {}) })
  return response ?? true
}

export async function mergeDownContextPath(contextId: string, path: string): Promise<unknown> {
  return await api.post<unknown>(`${API_ROUTES.contexts}/${contextId}/tree/paths/merge-down`, { path })
}

export async function subtractDownContextPath(contextId: string, path: string): Promise<unknown> {
  return await api.post<unknown>(`${API_ROUTES.contexts}/${contextId}/tree/paths/subtract-down`, { path })
}

export async function copyContextPath(contextId: string, from: string, to: string, recursive = false): Promise<boolean> {
  const response = await api.post<boolean>(`${API_ROUTES.contexts}/${contextId}/tree/paths/copy`, { from, to, recursive })
  return response ?? true
}

export async function mergeContextLayer(contextId: string, layerId: string, targetLayers: string[]): Promise<unknown> {
  const response = await api.post<unknown>(`${API_ROUTES.contexts}/${contextId}/tree/layers/merge`, { layerId, targetLayers })
  return response
}

export async function subtractContextLayer(contextId: string, layerId: string, targetLayers: string[]): Promise<unknown> {
  const response = await api.post<unknown>(`${API_ROUTES.contexts}/${contextId}/tree/layers/subtract`, { layerId, targetLayers })
  return response
}

// Import new documents to context via workspace (since contexts use workspace documents API)
export async function importDocumentsToContext(workspaceId: string, contextPath: string, documents: UnknownRecord[], treeNameOrTreeId: string): Promise<boolean> {
  try {
    const docs = Array.isArray(documents) ? documents : [documents];
    await api.post<ApiPayload>(
      `${API_ROUTES.workspaces}/${workspaceId}/documents`,
      { documents: docs, treeNameOrTreeId, context: contextPath }
    );
    return true;
  } catch (error) {
    console.error(`Failed to import documents to context path ${contextPath}:`, error);
    throw error;
  }
}

// Insert documents directly into a context by its id. The context inserts them at
// its current url path; `features` are merged onto every document server-side.
// Server route: POST /contexts/:id/documents -> context.putMany
// Returns the created document ids (see importDocumentsToWorkspacePath's
// twin for the workspace-mode path — same reasoning for multi-path linking).
export async function insertDocumentsToContextById(contextId: string, documents: UnknownRecord[], features: string[] = []): Promise<number[]> {
  try {
    const docs = Array.isArray(documents) ? documents : [documents];
    const response = await api.post<number[]>(
      `${API_ROUTES.contexts}/${contextId}/documents`,
      { documents: docs, features }
    );
    return Array.isArray(response) ? response : [];
  } catch (error) {
    console.error(`Failed to insert documents into context ${contextId}:`, error);
    throw error;
  }
}
