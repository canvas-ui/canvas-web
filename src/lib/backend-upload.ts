import type { Backend } from '../services/workspace'
import type { TreeNode } from '../types/workspace'
import { getBackendStyle } from './layer-style.ts'
import { BACKENDS_TREE_NAME } from './tree-type.ts'

export interface BackendUploadTarget {
  driver: string
  address: string
  key: string
}

// The server reports `upload` only for an enabled, writable backend whose
// driver takes keyed files; a content-addressed store reports `blobs` instead.
export const takesUploads = (backend: Backend): boolean =>
  backend.capabilities?.upload === true && backend.capabilities.blobs !== true

/** The name a backend goes by in a picker. */
export function backendTitle(backend: Pick<Backend, 'driver' | 'address' | 'config'>): string {
  const label = backend.config?.label
  return typeof label === 'string' && label ? label : `${backend.driver} · ${backend.address}`
}

/** A backend that takes uploads, as the top row of an upload destination picker. */
interface BackendUploadRoot {
  backend: Backend
  /** The backend's node in the backends tree: its `treePath`. */
  path: string
  /** Tree path of the node above `path`. */
  parentPath: string
  /** The backend's node with its folders, labelled and styled as the backend. */
  node: TreeNode
}

/**
 * The part of the backends tree files can be uploaded into: one root per
 * backend that takes uploads, holding the folders mirrored under it. Mail
 * accounts, connectors, content stores and the grouping nodes above a backend
 * are left out. A backend whose node is not in the tree yet is still listed,
 * without folders.
 */
export function backendUploadRoots(tree: TreeNode | null, backends: Backend[]): BackendUploadRoot[] {
  return backends.flatMap(backend => {
    const segments = (backend.treePath || '').split('/').filter(Boolean)
    if (!takesUploads(backend) || !segments.length) return []
    let found: TreeNode | undefined = tree ?? undefined
    for (const segment of segments) found = found?.children?.find(child => child.name === segment)
    const style = getBackendStyle(backend)
    const node: TreeNode = {
      id: found?.id || `backend:${backend.driver}:${backend.address}`,
      type: found?.type || 'directory',
      name: segments[segments.length - 1],
      label: typeof backend.config?.label === 'string' && backend.config.label ? backend.config.label : backend.address,
      description: `${backend.driver} · ${backend.address}`,
      color: null,
      metadata: { ...found?.metadata, ui: { icon: style.icon, color: style.color } },
      children: found?.children ?? [],
    }
    return [{ backend, path: `/${segments.join('/')}`, parentPath: `/${segments.slice(0, -1).join('/')}`, node }]
  })
}

const rootOf = (path: string, roots: BackendUploadRoot[]) =>
  roots.find(root => path === root.path || path.startsWith(`${root.path}/`))

/** Whether a backends-tree path is one of `roots` or a folder under one. */
export function isBackendUploadPath(path: string, roots: BackendUploadRoot[]): boolean {
  return rootOf(path, roots) !== undefined
}

/** A picked upload folder by the name of its backend: `NAS documents/Invoices/2026`. */
export function backendUploadLabel(path: string, roots: BackendUploadRoot[]): string {
  const root = rootOf(path, roots)
  return root ? `${root.node.label}${path.slice(root.path.length)}` : path
}

function validSegments(value: string): boolean {
  return !/[\\\0]/.test(value) && value.split('/').every(part => part !== '.' && part !== '..')
}

/** Resolve only against server-advertised roots and upload capabilities. */
export function backendUploadTarget(path: string, backends: Backend[]): BackendUploadTarget {
  if (!validSegments(path)) throw new Error('Invalid backend folder path')
  const clean = '/' + path.split('/').filter(Boolean).join('/')
  const backend = [...backends]
    .filter(b => b.treePath && (clean === b.treePath || clean.startsWith(b.treePath + '/')))
    .sort((a, b) => b.treePath!.length - a.treePath!.length)[0]
  if (!backend) throw new Error('Choose a writable storage backend folder')
  if (!backend.enabled || backend.config?.readOnly === true || !backend.capabilities.upload) {
    throw new Error('This backend does not support file uploads or is read-only')
  }
  return { driver: backend.driver, address: backend.address, key: clean.slice(backend.treePath!.length).replace(/^\//, '') }
}

export function backendUploadKey(folder: string, filename: string): string {
  if (!filename || filename.includes('/') || !validSegments(filename) || !validSegments(folder)) {
    throw new Error('Invalid upload filename or folder')
  }
  return [folder.replace(/^\/+|\/+$/g, ''), filename].filter(Boolean).join('/')
}

/** `report.pdf` → `report (2).pdf` for attempt 2; attempt 0 is the name itself. */
export function numberedFilename(filename: string, attempt: number): string {
  if (attempt < 1) return filename
  const dot = filename.lastIndexOf('.')
  return dot > 0 ? `${filename.slice(0, dot)} (${attempt})${filename.slice(dot)}` : `${filename} (${attempt})`
}

/**
 * How content saved through a destination picker is spread over the picks: it
 * is saved once, to `saveTo`, and the resulting documents are filed under
 * `fileUnder`. A backend folder takes the bytes themselves, so it is the save
 * target when one is picked; otherwise the first pick is.
 */
export function saveDestinations<T extends { treeName: string }>(destinations: T[]): { saveTo: T; fileUnder: T[] } {
  const saveTo = destinations.find(destination => destination.treeName === BACKENDS_TREE_NAME) ?? destinations[0]
  return { saveTo, fileUnder: destinations.filter(destination => destination !== saveTo) }
}
