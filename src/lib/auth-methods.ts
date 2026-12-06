import type { AuthConfig, SocialStrategyConfig } from '../services/auth-config'
import { SOCIAL_LABELS, SOCIAL_PROVIDERS, isSocialProvider, type SocialProvider } from './social-login.ts'

/**
 * How the admin Authentication page reads the server's auth config: which
 * section a setting or an error belongs to, whether a sign-in method works as
 * configured, and what one line says about it.
 */

export type AuthMethod = 'local' | SocialProvider | 'ldap' | 'imap'
export type AuthSection = AuthMethod | 'legal' | 'advanced'

const AUTH_SECTIONS: AuthSection[] = ['local', ...SOCIAL_PROVIDERS, 'ldap', 'imap', 'legal', 'advanced']

export const AUTH_SECTION_LABELS: Record<AuthSection, string> = {
  local: 'E-mail and password',
  ...SOCIAL_LABELS,
  ldap: 'LDAP / Active Directory',
  imap: 'IMAP mail server',
  legal: 'Privacy policy and terms',
  advanced: 'Advanced',
}

/** What each provider calls its OAuth client credentials. */
export const SOCIAL_CREDENTIAL_LABELS: Record<SocialProvider, { id: string; secret: string }> = {
  google: { id: 'Client ID', secret: 'Client secret' },
  facebook: { id: 'App ID', secret: 'App secret' },
}

/** `active`: people can sign in with it. `setup`: switched on, but something is missing. */
export type MethodState = 'active' | 'setup' | 'off'

const hasSecret = (social: SocialStrategyConfig) => (
  typeof social.clientSecret === 'string' ? social.clientSecret.trim() !== '' : social.clientSecret !== null && social.clientSecretSet
)

export function socialConfigured(social: SocialStrategyConfig): boolean {
  return social.clientId.trim() !== '' && hasSecret(social)
}

export function methodState(config: AuthConfig, method: AuthMethod): MethodState {
  const s = config.strategies
  // Accounts with a password stored here can always sign in, so that nobody
  // is locked out by switching a backend off.
  if (method === 'local') return 'active'
  if (isSocialProvider(method)) return !s[method].enabled ? 'off' : socialConfigured(s[method]) ? 'active' : 'setup'
  if (method === 'ldap') return !s.ldap.enabled ? 'off' : Object.keys(s.ldap.servers).length ? 'active' : 'setup'
  return !s.imap.enabled ? 'off' : Object.keys(s.imap.domains).length ? 'active' : 'setup'
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

export function methodSummary(config: AuthConfig, method: AuthMethod): string {
  const s = config.strategies
  if (method === 'local') {
    const signUp = config.allowUserRegistrations && s.local.enabled ? 'Anyone can sign up' : 'Sign-up closed'
    return `${signUp} · passwords of ${s.local.passwordPolicy.minLength}+ characters${s.local.requireEmailVerification ? ' · verified e-mail' : ''}`
  }
  if (isSocialProvider(method)) {
    const social = s[method]
    if (!social.enabled && !social.clientId) return 'Not set up'
    const who = social.allowedDomains.length ? social.allowedDomains.join(', ') : `Any ${SOCIAL_LABELS[method]} account`
    return `${who} · ${social.autoCreateUsers ? 'creates accounts on first sign-in' : 'existing accounts only'}`
  }
  if (method === 'ldap') {
    const names = Object.keys(s.ldap.servers)
    return names.length ? `${plural(names.length, 'server', 'servers')}: ${names.join(', ')}` : 'No servers yet'
  }
  const domains = Object.keys(s.imap.domains)
  return domains.length ? `${plural(domains.length, 'mail domain', 'mail domains')}: ${domains.join(', ')}` : 'No mail domains yet'
}

export interface SectionProblem {
  section: AuthSection | null
  message: string
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const DOMAIN_RE = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/

/** An e-mail domain as it is stored: lower case, without the "@" people paste with it. */
export function normalizeDomain(raw: string): string {
  return raw.trim().replace(/^@/, '').toLowerCase()
}

export function isEmailDomain(domain: string): boolean {
  return DOMAIN_RE.test(domain)
}

/** scheme://host[:port] and nothing after it. */
export function isWebOrigin(value: string): boolean {
  try {
    const url = new URL(value)
    return /^https?:$/.test(url.protocol) && url.origin === value
  } catch {
    return false
  }
}

/** What the server would refuse on save, found before asking it. */
export function setupProblems(config: AuthConfig): SectionProblem[] {
  const s = config.strategies
  const problems: SectionProblem[] = []
  const { minLength, maxLength } = s.local.passwordPolicy
  if (!(minLength >= 1 && maxLength <= 1024)) problems.push({ section: 'local', message: 'Password lengths must be between 1 and 1024 characters.' })
  else if (minLength > maxLength) problems.push({ section: 'local', message: 'The minimum password length cannot exceed the maximum.' })
  for (const id of SOCIAL_PROVIDERS) {
    for (const domain of s[id].allowedDomains) {
      if (!isEmailDomain(domain)) problems.push({ section: id, message: `"${domain}" is not an e-mail domain. Write it like example.com.` })
    }
    if (methodState(config, id) !== 'setup') continue
    const { id: idLabel, secret } = SOCIAL_CREDENTIAL_LABELS[id]
    problems.push({ section: id, message: `Fill in the ${idLabel} and ${secret.toLowerCase()} before switching ${SOCIAL_LABELS[id]} sign-in on.` })
  }
  const contact = config.operator.email.trim()
  if (contact && !EMAIL_RE.test(contact)) problems.push({ section: 'legal', message: `"${contact}" is not an e-mail address.` })
  for (const origin of config.webOrigins) {
    if (!isWebOrigin(origin)) problems.push({ section: 'advanced', message: `"${origin}" is not an origin. Write the scheme, host and port only, like https://app.example.com.` })
  }
  if (methodState(config, 'ldap') === 'setup') problems.push({ section: 'ldap', message: 'Add at least one server before switching LDAP sign-in on.' })
  if (methodState(config, 'imap') === 'setup') problems.push({ section: 'imap', message: 'Add at least one mail domain before switching IMAP sign-in on.' })
  return problems
}

/** The server prefixes each validation message with the key it is about. */
export function problemOfServerError(message: string): SectionProblem {
  const match = /^(local|imap|ldap|google|facebook|webOrigins|operator)\b[^:]*:\s*/.exec(message)
  if (!match) return { section: /^local\./.test(message) ? 'local' : null, message }
  const key = match[1]
  const section: AuthSection = key === 'webOrigins' ? 'advanced' : key === 'operator' ? 'legal' : (key as AuthMethod)
  // A nested key (`ldap.primary: url must…`) keeps its entry name in the text.
  const entry = /^[a-z]+\.([^:]+):/i.exec(message)?.[1]
  const rest = message.slice(match[0].length)
  return { section, message: entry && key !== 'local' ? `${entry}: ${rest}` : rest.charAt(0).toUpperCase() + rest.slice(1) }
}

function slice(config: AuthConfig, section: AuthSection): unknown {
  if (section === 'local') return [config.allowUserRegistrations, config.strategies.local]
  if (section === 'advanced') return config.webOrigins
  if (section === 'legal') return config.operator
  return config.strategies[section]
}

/** The sections whose settings differ between two configs. */
export function changedSections(saved: AuthConfig, draft: AuthConfig): AuthSection[] {
  return AUTH_SECTIONS.filter((section) => JSON.stringify(slice(saved, section)) !== JSON.stringify(slice(draft, section)))
}

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]'])

/**
 * Why a provider will refuse this redirect URI when it is registered, or null.
 * Google and Facebook take plain http for localhost only, and Google takes
 * no other IP address as a host.
 */
export function redirectUriProblem(uri: string): string | null {
  let url: URL
  try { url = new URL(uri) } catch { return 'This is not a valid URL.' }
  if (LOOPBACK.has(url.hostname)) return null
  const fix = 'Open Canvas through its public https address, or set CANVAS_PUBLIC_URL on the server.'
  if (url.protocol !== 'https:') return `Providers accept plain http for localhost only. ${fix}`
  if (/^(\d{1,3}\.){3}\d{1,3}$/.test(url.hostname) || url.hostname.startsWith('[')) return `Google does not accept an IP address as the host. ${fix}`
  return null
}
