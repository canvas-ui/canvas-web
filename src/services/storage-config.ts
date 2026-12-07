import { api } from '@/lib/api'
import { API_ROUTES } from '@/config/api'

/**
 * The server-wide storage default: `<server home>/config/storage.json`,
 * admin-only. While it is enabled, every workspace the server creates gets an
 * S3 bucket as its primary data store. `bucket` and `prefix` are templates
 * filled in for each workspace. The secret access key is never sent back; a
 * read says whether one is stored (`secretAccessKeySet`).
 */

export interface StorageDefault {
  enabled: boolean
  endpoint: string
  region: string
  accessKeyId: string
  /** null: path style with a custom endpoint, virtual-hosted style with Amazon S3. */
  forcePathStyle: boolean | null
  bucket: string
  prefix: string
  createBucket: boolean
  keepLocalCopy: boolean
  secretAccessKeySet: boolean
}

export interface StorageConfigResponse {
  configPath: string
  config: { default: StorageDefault }
  /** The names a template may use in braces, such as `user` for `{user}`. */
  placeholders: string[]
}

/** The settings as the page edits them. */
export type StorageDefaultDraft = Omit<StorageDefault, 'secretAccessKeySet'> & {
  /** undefined or blank keeps the stored secret, null clears it, a string replaces it. */
  secretAccessKey?: string | null
}

export interface StorageTestResult {
  ok: boolean
  message?: string
  /** Absent when the templates give the sample workspace no valid bucket name. */
  bucket?: string
  prefix?: string
  bucketExists?: boolean
  sample: { user: string; workspace: string }
}

/** One reason the server refused the settings; `field` names the setting, or is null. */
export interface StorageConfigProblem {
  field: keyof StorageDefaultDraft | null
  message: string
}

const FIELDS: ReadonlyArray<keyof StorageDefaultDraft> = [
  'enabled', 'endpoint', 'region', 'accessKeyId', 'secretAccessKey', 'forcePathStyle', 'bucket', 'prefix', 'createBucket', 'keepLocalCopy',
]

// The page shows a refused save or a failed test next to the setting it is
// about, so these calls skip the global error toast.
const SHOWN_IN_PAGE = { quiet: true }

/** The `default` section a save or a test sends: a blank secret is left out so the stored one is kept. */
export function storageDefaultBody(draft: StorageDefaultDraft): Omit<StorageDefaultDraft, 'secretAccessKey'> & { secretAccessKey?: string | null } {
  const { secretAccessKey, ...settings } = draft
  if (secretAccessKey === null) return { ...settings, secretAccessKey: null }
  if (typeof secretAccessKey === 'string' && secretAccessKey.trim()) return { ...settings, secretAccessKey }
  return settings
}

/**
 * The server refuses settings with one message per problem, each starting with
 * the setting it names (`default.bucket: …`), joined by "; ". A message can
 * contain "; " itself, so it is split only where the next one starts.
 */
export function storageConfigProblems(message: string): StorageConfigProblem[] {
  return message
    .replace(/^HTTP \d+:\s*/, '')
    .split(/; (?=default\.\w+: )/)
    .map((part) => {
      const match = /^default\.(\w+):\s*/.exec(part)
      const field = match && (FIELDS as readonly string[]).includes(match[1]) ? (match[1] as keyof StorageDefaultDraft) : null
      if (!field || !match) return { field: null, message: part }
      const text = part.slice(match[0].length)
      return { field, message: text.charAt(0).toUpperCase() + text.slice(1) }
    })
}

export function getStorageConfig(): Promise<StorageConfigResponse> {
  return api.get<StorageConfigResponse>(API_ROUTES.admin.storageConfig, SHOWN_IN_PAGE)
}

export function saveStorageConfig(draft: StorageDefaultDraft): Promise<StorageConfigResponse> {
  return api.put<StorageConfigResponse>(API_ROUTES.admin.storageConfig, { default: storageDefaultBody(draft) }, SHOWN_IN_PAGE)
}

/**
 * Asks the endpoint about the bucket the templates give the calling admin for
 * a workspace named `workspace` (the server picks a name when it is blank).
 * Uses the settings as edited; nothing is stored and no bucket is created.
 */
export function testStorageConfig(draft: StorageDefaultDraft, workspace?: string): Promise<StorageTestResult> {
  const sample = workspace?.trim()
  return api.post<StorageTestResult>(
    `${API_ROUTES.admin.storageConfig}/test`,
    { default: storageDefaultBody(draft), ...(sample ? { workspace: sample } : {}) },
    SHOWN_IN_PAGE,
  )
}
