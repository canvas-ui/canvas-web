import { useState, type ReactNode } from 'react'
import { ExternalLink, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { SOCIAL_CREDENTIAL_LABELS, isEmailDomain, normalizeDomain, redirectUriProblem, socialConfigured } from '@/lib/auth-methods'
import { SOCIAL_LABELS, type SocialProvider } from '@/lib/social-login'
import { testSocialClient, type AuthTestResult, type SocialStrategyConfig } from '@/services/auth-config'
import { Callout, CopyValue, Field, NewUserDefaults, SecretInput, Subheading, TagInput, TestResult, ToggleRow } from './parts'

// Where each provider keeps the three things its setup needs. The console
// labels are theirs, quoted as they appear there.
const GUIDES: Record<SocialProvider, {
  console: { label: string; url: string }
  create: { title: string; body: ReactNode }
  redirect: ReactNode
  credentials: { title: string; body: ReactNode }
  notes: string[]
}> = {
  google: {
    console: { label: 'Open Google Cloud Console', url: 'https://console.cloud.google.com/apis/credentials' },
    create: { title: 'Create an OAuth client', body: <>Under <b>APIs &amp; Services → Credentials</b>, create an <b>OAuth client ID</b> of type <b>Web application</b>.</> },
    redirect: <>Add it to the client's <b>Authorized redirect URIs</b>.</>,
    credentials: { title: "Paste the client's credentials", body: 'Both are shown when the client is created, and on its page afterwards.' },
    notes: [
      'While the OAuth consent screen is in Testing, only its listed test users can sign in.',
      'To publish the consent screen, Google asks for a privacy policy and a terms of service link. Both addresses are under "Privacy policy and terms" on this page.',
    ],
  },
  facebook: {
    console: { label: 'Open Meta for Developers', url: 'https://developers.facebook.com/apps/' },
    create: { title: 'Create a Facebook app', body: <>Create an app and add the <b>Facebook Login</b> product to it.</> },
    redirect: <>Add it under <b>Facebook Login → Settings → Valid OAuth Redirect URIs</b>.</>,
    credentials: { title: "Paste the app's credentials", body: <>Both are under <b>App settings → Basic</b>.</> },
    notes: [
      'While the app is in Development mode, only people with a role on the app can sign in.',
      'To switch the app to Live, Meta asks for a privacy policy address and data deletion instructions. Both addresses are under "Privacy policy and terms" on this page.',
      'A Facebook account without an e-mail address (a phone-number sign-up) cannot sign in to Canvas.',
    ],
  },
}

function Step({ number, title, children }: { number: number; title: string; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-muted text-[11px] font-semibold text-muted-foreground">{number}</span>
      <div className="min-w-0 flex-1 space-y-2">
        <p className="text-sm font-medium">{title}</p>
        {children}
      </div>
    </li>
  )
}

/** What the sign-in page does with this provider, given the edits made so far. */
function Outcome({ provider, value, live, dirty }: { provider: SocialProvider; value: SocialStrategyConfig; live: boolean; dirty: boolean }) {
  const label = SOCIAL_LABELS[provider]
  const { id, secret } = SOCIAL_CREDENTIAL_LABELS[provider]
  if (!value.enabled) {
    return <Callout tone="info"><p>{live ? `Save to take the ${label} button off the sign-in page.` : `Off. The sign-in page has no ${label} button.`}</p></Callout>
  }
  if (!socialConfigured(value)) {
    return <Callout tone="warning"><p>Switched on, but not usable yet: fill in the {id} and {secret.toLowerCase()} below.</p></Callout>
  }
  if (dirty) {
    return <Callout tone="info"><p>{live ? 'Save to apply these changes.' : `Save to put “Continue with ${label}” on the sign-in page.`}</p></Callout>
  }
  return (
    <Callout tone="success">
      <p>The sign-in page shows “Continue with {label}”{value.autoCreateUsers ? ', and so does the sign-up page.' : '.'}</p>
    </Callout>
  )
}

export function SocialSettings({ provider, value, onChange, redirectUri, live, dirty }: {
  provider: SocialProvider
  value: SocialStrategyConfig
  onChange: (patch: Partial<SocialStrategyConfig>) => void
  /** The callback URL the server sends to the provider. */
  redirectUri: string
  /** The saved config already offers this provider on the sign-in page. */
  live: boolean
  dirty: boolean
}) {
  const label = SOCIAL_LABELS[provider]
  const names = SOCIAL_CREDENTIAL_LABELS[provider]
  const guide = GUIDES[provider]
  const [testing, setTesting] = useState(false)
  const [result, setResult] = useState<AuthTestResult | null>(null)
  const uriProblem = redirectUriProblem(redirectUri)

  const verify = async () => {
    setTesting(true)
    setResult(null)
    try {
      setResult(await testSocialClient(provider, { clientId: value.clientId, clientSecret: value.clientSecret }))
    } catch (err) {
      setResult({ ok: false, message: err instanceof Error ? err.message : 'Verification failed' })
    } finally {
      setTesting(false)
    }
  }

  return (
    <>
      <Outcome provider={provider} value={value} live={live} dirty={dirty} />

      <div className="space-y-3">
        <Subheading>Setup</Subheading>
        <ol className="space-y-4">
          <Step number={1} title={guide.create.title}>
            <p className="text-xs text-muted-foreground">{guide.create.body}</p>
            <a href={guide.console.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-primary underline-offset-2 hover:underline">
              {guide.console.label}
              <ExternalLink className="h-3 w-3" />
            </a>
          </Step>
          <Step number={2} title="Register the redirect URI">
            <p className="text-xs text-muted-foreground">{guide.redirect}</p>
            <CopyValue value={redirectUri} label={`${label} redirect URI`} />
            {uriProblem && <Callout tone="warning"><p>{uriProblem}</p></Callout>}
          </Step>
          <Step number={3} title={guide.credentials.title}>
            <p className="text-xs text-muted-foreground">{guide.credentials.body}</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={names.id}>
                <Input className="font-mono text-sm" value={value.clientId} autoComplete="off" spellCheck={false}
                  onChange={(e) => { setResult(null); onChange({ clientId: e.target.value }) }} />
              </Field>
              <Field label={names.secret}>
                <SecretInput stored={value.clientSecretSet} value={value.clientSecret}
                  onChange={(clientSecret) => { setResult(null); onChange({ clientSecret }) }} />
              </Field>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Button type="button" size="sm" variant="outline" onClick={() => void verify()} disabled={testing || !socialConfigured(value)}>
                {testing && <Loader2 className="animate-spin" />}
                Verify credentials
              </Button>
              <span className="text-xs text-muted-foreground">Asks {label} whether it accepts them, unsaved edits included.</span>
            </div>
            <TestResult result={result} />
          </Step>
        </ol>
        <ul className="list-disc space-y-1 pl-8 text-xs text-muted-foreground">
          {guide.notes.map((note) => <li key={note}>{note}</li>)}
        </ul>
      </div>

      <div className="space-y-4">
        <Subheading>Who can sign in</Subheading>
        <Field label="Allowed e-mail domains" hint={`Leave empty to let any ${label} account sign in.`}>
          <TagInput label={`Allowed e-mail domains for ${label}`} value={value.allowedDomains} placeholder="example.com" normalize={normalizeDomain} valid={isEmailDomain} onChange={(allowedDomains) => onChange({ allowedDomains })} />
        </Field>
        <ToggleRow checked={value.autoCreateUsers} onChange={(autoCreateUsers) => onChange({ autoCreateUsers })}
          label="Create an account on first sign-in"
          hint={`Off: only people who already have a Canvas account can use ${label}.`} />
        <ToggleRow checked={value.linkExistingUsers} onChange={(linkExistingUsers) => onChange({ linkExistingUsers })}
          label="Sign in to existing accounts by e-mail address"
          hint={<>
            An account created another way (password, LDAP, IMAP) can also be opened with {label} when the address matches. Off: only accounts created through {label}.
            {provider === 'facebook' && ' Facebook does not confirm that an address is verified, so switch this off if existing accounts must not be reachable through it.'}
          </>} />
        {value.autoCreateUsers && <NewUserDefaults value={value} onChange={onChange} />}
      </div>
    </>
  )
}
