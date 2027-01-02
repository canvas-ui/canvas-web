import { api } from '@/lib/api'
import { API_ROUTES } from '@/config/api'

/** How the server keeps its users apart (canvas-server docs/isolation.md). */
export interface IsolationValues {
  isolation: 'bwrap' | 'none'
  /** Internal destinations open to every workspace and agent: host, host:port, *.domain, address or range. */
  egressAllow: string[]
  /** Folders of the server open to every workspace. */
  localFolderRoots: string[]
  /** Disk space per user, e.g. "20G"; "" = no limit. */
  userQuota: string
}

export type IsolationSetting = keyof IsolationValues

interface Unit { id: string; name: string; owner: string }

export interface BlockedDestination {
  host: string
  port: number | null
  count: number
  lastAt: string
  by: Array<{ kind: 'workspace' | 'agent' | 'server'; name: string; owner: string | null }>
}

export interface IsolationView {
  configPath: string
  /** Why the saved settings are not in use, if they are not. */
  configError: string | null
  /** The values in force. */
  config: IsolationValues
  /** The values of the server's environment variables. */
  environment: IsolationValues
  /** Settings saved here, which go before the environment. */
  saved: IsolationSetting[]
  /** Why no workspace or local agent can start on this server. */
  sandboxError: string | null
  registrationProblems: string[]
  /** What still runs with earlier settings. */
  outdated: { workspaces: Array<Unit & { protected: boolean }>; agents: Unit[] }
  restarting: boolean
  failures: Array<{ name: string; owner: string; message: string }>
  blocked: BlockedDestination[]
}

// The page shows these errors itself, next to the setting they are about.
const SHOWN_IN_PAGE = { quiet: true }

export const getIsolationConfig = () => api.get<IsolationView>(API_ROUTES.admin.isolationConfig, SHOWN_IN_PAGE)

/** Saves and applies. A setting left out is not changed, null goes back to the environment's value. */
export const saveIsolationConfig = (changes: { [K in IsolationSetting]?: IsolationValues[K] | null }) =>
  api.put<IsolationView>(API_ROUTES.admin.isolationConfig, changes, SHOWN_IN_PAGE)

/** Restarts what runs with earlier settings, in the background. */
export const restartOutdated = () => api.post<IsolationView>(`${API_ROUTES.admin.isolationConfig}/restart`, {}, SHOWN_IN_PAGE)

/** The server's refusal, one message per problem, by the setting each starts with (`userQuota: …`). */
export function isolationProblems(message: string): Array<{ setting: IsolationSetting | null; message: string }> {
  return message
    .replace(/^HTTP \d+:\s*/, '')
    .split(/; (?=(?:isolation|egressAllow|localFolderRoots|userQuota): )/)
    .map((part) => {
      const match = /^(isolation|egressAllow|localFolderRoots|userQuota): /.exec(part)
      return match ? { setting: match[1] as IsolationSetting, message: part.slice(match[0].length) } : { setting: null, message: part }
    })
}
