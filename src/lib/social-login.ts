/**
 * "Continue with Google / Facebook": the providers the server can sign people
 * in through, in the order the sign-in page lists them. Whether one is offered
 * is the server's call (GET /auth/config reports it per provider).
 */
export const SOCIAL_PROVIDERS = ['google', 'facebook'] as const

export type SocialProvider = (typeof SOCIAL_PROVIDERS)[number]

export const SOCIAL_LABELS: Record<SocialProvider, string> = { google: 'Google', facebook: 'Facebook' }

export function isSocialProvider(value: unknown): value is SocialProvider {
  return typeof value === 'string' && (SOCIAL_PROVIDERS as readonly string[]).includes(value)
}

/** What GET /auth/config says about one provider. */
export interface SocialProviderStatus {
  enabled: boolean
  /** A first sign-in with an unknown account creates it. */
  signUp?: boolean
}

type SocialStatuses = Partial<Record<SocialProvider, SocialProviderStatus>> | null | undefined

/** Providers that get a button on the sign-in page. */
export function signInProviders(strategies: SocialStatuses): SocialProvider[] {
  return SOCIAL_PROVIDERS.filter((id) => strategies?.[id]?.enabled === true)
}

/** Providers that can also create an account, for the sign-up page. */
export function signUpProviders(strategies: SocialStatuses): SocialProvider[] {
  return signInProviders(strategies).filter((id) => strategies?.[id]?.signUp === true)
}
