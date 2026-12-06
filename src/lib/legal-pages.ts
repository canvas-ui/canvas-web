/**
 * Where this server's public privacy policy and terms of service live. The
 * sign-up page links to them, and Google and Meta ask for their addresses
 * before an OAuth client may be used by everyone.
 */

export const PRIVACY_PATH = '/privacy'
export const TERMS_PATH = '/terms'

/** The privacy policy section that says how to have an account deleted. */
export const DATA_DELETION_ANCHOR = 'deleting-your-data'

/** The links a provider's console asks for, on the origin the web UI is served from. */
export function legalUrls(origin: string): { privacy: string; terms: string; dataDeletion: string } {
  const base = new URL(origin).origin
  return {
    privacy: `${base}${PRIVACY_PATH}`,
    terms: `${base}${TERMS_PATH}`,
    dataDeletion: `${base}${PRIVACY_PATH}#${DATA_DELETION_ANCHOR}`,
  }
}

/** One line about who the pages name, for the admin page. */
export function operatorSummary(operator: { name: string; email: string }): string {
  const name = operator.name.trim()
  const email = operator.email.trim()
  if (name && email) return `${name} · ${email}`
  if (name) return `${name} · no contact e-mail yet`
  if (email) return `Operator not named yet · ${email}`
  return 'Operator not named yet'
}
