import { api } from '@/lib/api'
import { API_ROUTES } from '@/config/api'
import type { SocialProvider } from '@/lib/social-login'

/**
 * Server auth backends (local passwords, IMAP, LDAP, Google and Facebook
 * sign-in): `<server home>/config/auth.json`, admin-only. Reads are redacted
 * server-side: LDAP bind passwords come back as `bindPasswordSet`, OAuth
 * client secrets as `clientSecretSet`. On save, a secret left `undefined`
 * keeps the stored one, `null` clears it, a string replaces it.
 */

export type AuthUserType = 'user' | 'admin'
export type AuthUserStatus = 'active' | 'pending' | 'inactive'

export interface PasswordPolicy {
  minLength: number
  maxLength: number
  requireUppercase: boolean
  requireLowercase: boolean
  requireNumbers: boolean
  requireSpecialChars: boolean
}

export interface ImapDomainConfig {
  name: string
  host: string
  port: number
  secure: boolean
  startTLS: boolean
  requireAppPassword: boolean
}

export interface LdapServerConfig {
  url: string
  bindDN: string
  bindPasswordSet: boolean
  /** Write-only: undefined = keep stored, null = clear, string = replace. */
  bindPassword?: string | null
  searchBase: string
  searchFilter: string
  attributes: string[]
  groupAttribute: string
  tls: boolean
}

export interface ExternalStrategyDefaults {
  enabled: boolean
  defaultUserType: AuthUserType
  defaultStatus: AuthUserStatus
}

export interface SocialStrategyConfig extends ExternalStrategyDefaults {
  clientId: string
  clientSecretSet: boolean
  /** Write-only: undefined = keep stored, null = clear, string = replace. */
  clientSecret?: string | null
  /** E-mail domains allowed to sign in; empty = any account of the provider. */
  allowedDomains: string[]
  /** Create a canvas user on first sign-in; false = only pre-existing users. */
  autoCreateUsers: boolean
  /** An account of another sign-in method with the same e-mail may use the provider too. */
  linkExistingUsers: boolean
}

export interface AuthConfig {
  allowUserRegistrations: boolean
  /** Web UI origins a provider sign-in may return to besides the server's own (dev servers). */
  webOrigins: string[]
  /** Who runs this server, named on the public privacy policy and terms pages. */
  operator: { name: string; email: string }
  strategies: {
    local: { enabled: boolean; requireEmailVerification: boolean; passwordPolicy: PasswordPolicy }
    imap: ExternalStrategyDefaults & { domains: Record<string, ImapDomainConfig> }
    ldap: ExternalStrategyDefaults & { servers: Record<string, LdapServerConfig> }
  } & Record<SocialProvider, SocialStrategyConfig>
}

export interface AuthConfigResponse {
  configPath: string
  config: AuthConfig
  /** What to register on each provider's OAuth client, as the server sends it. */
  /** Why the server takes in no new accounts whatever the settings say; empty when it does. */
  registrationProblems: string[]
  redirectUris: Record<SocialProvider, string>
}

export interface AuthTestResult {
  ok: boolean
  message: string
  user?: { dn: string; name: string | null; email: string | null; groups: string[] }
}

// The page shows a refused save or a failed check next to the field it is
// about, so these calls skip the global error toast.
const SHOWN_IN_PAGE = { quiet: true }

export function getAuthConfig(): Promise<AuthConfigResponse> {
  return api.get<AuthConfigResponse>(API_ROUTES.admin.authConfig, SHOWN_IN_PAGE)
}

export function saveAuthConfig(config: AuthConfig): Promise<AuthConfigResponse> {
  return api.put<AuthConfigResponse>(API_ROUTES.admin.authConfig, config, SHOWN_IN_PAGE)
}

export function testLdapServer(name: string, server: LdapServerConfig, email?: string): Promise<AuthTestResult> {
  return api.post<AuthTestResult>(`${API_ROUTES.admin.authConfig}/test`, { strategy: 'ldap', name, server, email }, SHOWN_IN_PAGE)
}

export function testImapDomain(domain: ImapDomainConfig, email: string, password: string): Promise<AuthTestResult> {
  return api.post<AuthTestResult>(`${API_ROUTES.admin.authConfig}/test`, { strategy: 'imap', domain, email, password }, SHOWN_IN_PAGE)
}

/** Asks the provider whether it accepts the client id and secret; a secret left out means the stored one. */
export function testSocialClient(provider: SocialProvider, client: { clientId: string; clientSecret?: string | null }): Promise<AuthTestResult> {
  return api.post<AuthTestResult>(`${API_ROUTES.admin.authConfig}/test`, { strategy: provider, client }, SHOWN_IN_PAGE)
}
