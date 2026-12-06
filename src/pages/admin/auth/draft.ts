import { SOCIAL_PROVIDERS, type SocialProvider } from '@/lib/social-login'
import type { AuthConfig, ImapDomainConfig, LdapServerConfig, SocialStrategyConfig } from '@/services/auth-config'

// The page edits a draft of the server's auth config. The LDAP server and IMAP
// domain maps become rows with a stable client id, so renaming one does not
// remount it (and lose a typed but unsaved password or a test result).

export type LdapRow = LdapServerConfig & { id: string; name: string; originalName: string | null }
export type ImapRow = ImapDomainConfig & { id: string; domain: string }

export type Draft = {
  allowUserRegistrations: boolean
  webOrigins: string[]
  operator: AuthConfig['operator']
  local: AuthConfig['strategies']['local']
  ldap: Omit<AuthConfig['strategies']['ldap'], 'servers'> & { servers: LdapRow[] }
  imap: Omit<AuthConfig['strategies']['imap'], 'domains'> & { domains: ImapRow[] }
} & Record<SocialProvider, SocialStrategyConfig>

let rowSeq = 0
export const rowId = () => `row-${++rowSeq}`

export const NEW_LDAP: Omit<LdapRow, 'id' | 'name'> = {
  originalName: null,
  url: 'ldap://',
  bindDN: '',
  bindPasswordSet: false,
  bindPassword: undefined,
  searchBase: '',
  searchFilter: '(mail={{email}})',
  attributes: ['mail', 'cn', 'displayName', 'memberOf'],
  groupAttribute: 'memberOf',
  tls: false,
}

export const NEW_IMAP: Omit<ImapRow, 'id'> = { domain: '', name: '', host: '', port: 993, secure: true, startTLS: false, requireAppPassword: false }

export function toDraft(c: AuthConfig): Draft {
  const { servers, ...ldap } = c.strategies.ldap
  const { domains, ...imap } = c.strategies.imap
  return {
    allowUserRegistrations: c.allowUserRegistrations,
    webOrigins: c.webOrigins,
    operator: c.operator,
    local: c.strategies.local,
    ldap: { ...ldap, servers: Object.entries(servers).map(([name, s]) => ({ ...s, id: rowId(), name, originalName: name })) },
    imap: { ...imap, domains: Object.entries(domains).map(([domain, d]) => ({ ...d, id: rowId(), domain })) },
    google: c.strategies.google,
    facebook: c.strategies.facebook,
  }
}

/** A server row as the API takes it; a rename carries the old name so the stored bind password follows. */
export function ldapEntry(row: LdapRow): LdapServerConfig & { previousName?: string } {
  const { id: _id, name: _name, originalName, ...rest } = row
  return { ...rest, ...(originalName && originalName !== row.name ? { previousName: originalName } : {}) }
}

export function fromDraft(d: Draft): AuthConfig {
  return {
    allowUserRegistrations: d.allowUserRegistrations,
    webOrigins: d.webOrigins,
    operator: { name: d.operator.name.trim(), email: d.operator.email.trim() },
    strategies: {
      local: d.local,
      ldap: {
        enabled: d.ldap.enabled,
        defaultUserType: d.ldap.defaultUserType,
        defaultStatus: d.ldap.defaultStatus,
        servers: Object.fromEntries(d.ldap.servers.map((r) => [r.name.trim(), ldapEntry(r)])),
      },
      imap: {
        enabled: d.imap.enabled,
        defaultUserType: d.imap.defaultUserType,
        defaultStatus: d.imap.defaultStatus,
        domains: Object.fromEntries(d.imap.domains.map(({ id: _id, domain, ...rest }) => [domain.trim().toLowerCase(), rest])),
      },
      ...(Object.fromEntries(SOCIAL_PROVIDERS.map((id) => [id, d[id]])) as Record<SocialProvider, SocialStrategyConfig>),
    },
  }
}
