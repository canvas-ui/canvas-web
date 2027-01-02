import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ExternalLink, KeyRound, Loader2, Mail, Network, Plus, RefreshCw, Scale, ShieldAlert, SlidersHorizontal } from 'lucide-react'
import { useSettingsMenuBack } from '@/components/common/use-settings-back'
import { PageHeader } from '@/components/common/page-header'
import { SocialMark } from '@/components/auth/social-login-buttons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useToast } from '@/components/ui/use-toast'
import {
  AUTH_SECTION_LABELS,
  changedSections,
  isWebOrigin,
  methodState,
  methodSummary,
  problemOfServerError,
  setupProblems,
  type AuthSection,
  type SectionProblem,
} from '@/lib/auth-methods'
import { PRIVACY_PATH, TERMS_PATH, legalUrls, operatorSummary } from '@/lib/legal-pages'
import { SOCIAL_PROVIDERS, type SocialProvider } from '@/lib/social-login'
import { getCurrentUserFromToken } from '@/services/auth'
import { getAuthConfig, saveAuthConfig, type AuthConfigResponse } from '@/services/auth-config'
import { ImapDomainCard, LdapServerCard } from './directory'
import { NEW_IMAP, NEW_LDAP, fromDraft, rowId, toDraft, type Draft, type ImapRow, type LdapRow } from './draft'
import { Callout, Check, CopyValue, Field, MethodCard, NewUserDefaults, Subheading, TagInput, ToggleRow } from './parts'
import { SocialSettings } from './social'

/**
 * How people sign in to this server: the server's `config/auth.json`, one
 * card per sign-in method. Admin-only on the server too. A save reloads the
 * strategies in place, so the next sign-in uses the new settings.
 *
 * Every card says whether its method works as configured, and nothing is
 * written until Save: the bar at the bottom names the sections with edits.
 */

// Rows that would collapse into one key, or have none, when the draft is saved.
function rowProblems(draft: Draft): SectionProblem[] {
  const problems: SectionProblem[] = []
  const names = draft.ldap.servers.map((row) => row.name.trim())
  if (names.some((name) => !name) || new Set(names).size !== names.length) problems.push({ section: 'ldap', message: 'Every LDAP server needs a name of its own.' })
  const domains = draft.imap.domains.map((row) => row.domain.trim().toLowerCase())
  if (domains.some((domain) => !domain) || new Set(domains).size !== domains.length) problems.push({ section: 'imap', message: 'Every mail domain must be filled in and listed once.' })
  return problems
}

function Group({ title, description, children }: { title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <div className="space-y-2">
      <div className="px-1">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</h2>
        {description && <p className="mt-1 text-xs text-muted-foreground">{description}</p>}
      </div>
      {children}
    </div>
  )
}

export default function AdminAuthPage() {
  const backToSettings = useSettingsMenuBack()
  const { showToast } = useToast()
  const isAdmin = getCurrentUserFromToken()?.userType === 'admin'
  const [server, setServer] = useState<Pick<AuthConfigResponse, 'configPath' | 'redirectUris' | 'registrationProblems'> | null>(null)
  const [saved, setSaved] = useState<Draft | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  // Bumped whenever the draft is replaced wholesale (load, save, discard), so
  // inputs that hold text of their own start over from the new values.
  const [revision, setRevision] = useState(0)
  const [open, setOpen] = useState<ReadonlySet<AuthSection>>(new Set())
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Problems are shown from the first save attempt on, and follow the edits.
  const [checked, setChecked] = useState(false)
  const [serverProblems, setServerProblems] = useState<SectionProblem[]>([])

  const adopt = useCallback((res: AuthConfigResponse) => {
    const next = toDraft(res.config)
    setServer({ configPath: res.configPath, redirectUris: res.redirectUris, registrationProblems: res.registrationProblems })
    setSaved(next)
    setDraft(next)
    setRevision((r) => r + 1)
    setChecked(false)
    setServerProblems([])
  }, [])

  const load = useCallback(() => (
    getAuthConfig()
      .then((res) => { adopt(res); setError(null) })
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load the authentication settings'))
      .finally(() => setLoading(false))
  ), [adopt])

  useEffect(() => { if (isAdmin) void load() }, [isAdmin, load])

  const savedConfig = useMemo(() => (saved ? fromDraft(saved) : null), [saved])
  const draftConfig = useMemo(() => (draft ? fromDraft(draft) : null), [draft])
  const changed = useMemo(() => (savedConfig && draftConfig ? changedSections(savedConfig, draftConfig) : []), [savedConfig, draftConfig])
  const dirty = changed.length > 0

  const problems = useMemo(
    () => [...(checked && draft && draftConfig ? [...rowProblems(draft), ...setupProblems(draftConfig)] : []), ...serverProblems],
    [checked, draft, draftConfig, serverProblems],
  )
  const problemsOf = (section: AuthSection) => problems.filter((p) => p.section === section).map((p) => p.message)

  const show = (sections: Iterable<AuthSection>) => setOpen((current) => new Set([...current, ...sections]))
  const toggleOpen = (section: AuthSection, value: boolean) => setOpen((current) => {
    const next = new Set(current)
    if (value) next.add(section)
    else next.delete(section)
    return next
  })

  const patch = (fn: (d: Draft) => Draft) => {
    setDraft((d) => (d ? fn(d) : d))
    setServerProblems([])
  }
  const patchLdapRow = (id: string, p: Partial<LdapRow>) => patch((d) => ({ ...d, ldap: { ...d.ldap, servers: d.ldap.servers.map((r) => (r.id === id ? { ...r, ...p } : r)) } }))
  const patchImapRow = (id: string, p: Partial<ImapRow>) => patch((d) => ({ ...d, imap: { ...d.imap, domains: d.imap.domains.map((r) => (r.id === id ? { ...r, ...p } : r)) } }))
  // Switching a method on opens its card: that is where what it needs is.
  const toggleMethod = (section: 'ldap' | 'imap' | SocialProvider, enabled: boolean) => {
    patch((d) => ({ ...d, [section]: { ...d[section], enabled } }))
    if (enabled) show([section])
  }

  const discard = () => {
    setDraft(saved)
    setRevision((r) => r + 1)
    setChecked(false)
    setServerProblems([])
  }

  const save = async () => {
    if (!draft || !draftConfig || saving) return
    const found = [...rowProblems(draft), ...setupProblems(draftConfig)]
    if (found.length) {
      setChecked(true)
      show(found.flatMap((p) => (p.section ? [p.section] : [])))
      return
    }
    setSaving(true)
    setServerProblems([])
    try {
      adopt(await saveAuthConfig(draftConfig))
      showToast({ title: 'Authentication settings saved', description: 'They apply from the next sign-in on.' })
    } catch (err) {
      const message = err instanceof Error ? err.message.replace(/^HTTP \d+:\s*/, '') : 'Failed to save'
      const reported = message.split('; ').map(problemOfServerError)
      setServerProblems(reported)
      show(reported.flatMap((p) => (p.section ? [p.section] : [])))
    } finally {
      setSaving(false)
    }
  }

  // Ctrl/Cmd+S saves, and a tab with unsaved edits asks before it closes.
  const saveRef = useRef(save)
  useEffect(() => { saveRef.current = save })
  useEffect(() => {
    if (!dirty) return
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') { event.preventDefault(); void saveRef.current() }
    }
    const onUnload = (event: BeforeUnloadEvent) => { event.preventDefault() }
    window.addEventListener('keydown', onKey)
    window.addEventListener('beforeunload', onUnload)
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('beforeunload', onUnload) }
  }, [dirty])

  const reload = () => { setLoading(true); void load() }

  const header = (
    <PageHeader onBack={backToSettings}
      compact
      className="mb-6"
      title="Authentication"
      description="Entire server · Choose how people sign in: a password stored here, Google or Facebook, your LDAP directory, or their mail server over IMAP."
      actions={isAdmin && (
        <Button type="button" size="sm" variant="outline" onClick={reload} disabled={loading || saving || dirty} title={dirty ? 'Save or discard your changes first' : 'Read the settings from the server again'}>
          <RefreshCw className={loading ? 'animate-spin' : undefined} />
          Reload
        </Button>
      )}
    />
  )

  if (!isAdmin) {
    return (
      <div className="mx-auto max-w-3xl p-6">
        {header}
        <Callout tone="info"><p>Authentication settings are only available to server admins.</p></Callout>
      </div>
    )
  }

  if (!draft || !saved || !draftConfig || !savedConfig || !server) {
    return (
      <div className="mx-auto max-w-3xl p-6">
        {header}
        {loading ? (
          <div className="space-y-2" aria-busy="true" aria-label="Loading authentication settings">
            {[0, 1, 2, 3, 4].map((row) => <div key={row} className="h-[62px] animate-pulse rounded-lg border bg-muted/40" />)}
          </div>
        ) : (
          <div className="space-y-3">
            <Callout tone="error">
              <p className="font-medium">The authentication settings could not be loaded</p>
              <p className="text-muted-foreground">{error || 'The server returned no configuration.'}</p>
            </Callout>
            <Button type="button" size="sm" variant="outline" onClick={reload}>Try again</Button>
          </div>
        )}
      </div>
    )
  }

  const card = (section: AuthSection) => ({
    title: AUTH_SECTION_LABELS[section],
    modified: changed.includes(section),
    open: open.has(section),
    onOpenChange: (value: boolean) => toggleOpen(section, value),
    problems: problemsOf(section),
  })
  const method = (section: Exclude<AuthSection, 'legal' | 'advanced'>) => ({
    ...card(section),
    state: methodState(draftConfig, section),
    summary: methodSummary(draftConfig, section),
  })
  const general = problems.filter((p) => p.section === null)
  const legal = legalUrls(window.location.origin)

  return (
    <div className="mx-auto max-w-3xl p-6 pb-28">
      {header}

      {server.registrationProblems.length > 0 && (
        <div role="status" className="mb-6 rounded-md border border-destructive/40 p-3 text-sm">
          <p className="font-medium">Sign-up is closed on this server</p>
          <p className="text-muted-foreground">It cannot keep the workspaces of strangers apart yet, so neither sign-up nor a first Google or Facebook sign-in creates an account:</p>
          <ul className="mt-1 list-disc pl-5">{server.registrationProblems.map((problem) => <li key={problem}>{problem}</li>)}</ul>
          <Link to="/admin/isolation" className="mt-1 inline-block underline">Isolation & limits</Link>
        </div>
      )}

      <div key={revision} className="space-y-6">
        <Group title="Accounts on this server">
          <MethodCard {...method('local')} icon={<KeyRound />}>
            <ToggleRow
              checked={draft.allowUserRegistrations}
              onChange={(v) => patch((d) => ({ ...d, allowUserRegistrations: v }))}
              label="Let visitors sign up"
              hint="Off: only admins create password accounts. The other methods each decide whether a first sign-in creates an account."
            />
            <ToggleRow
              checked={draft.local.enabled}
              onChange={(v) => patch((d) => ({ ...d, local: { ...d.local, enabled: v } }))}
              label="Accept new password accounts"
              hint="Off refuses new password sign-ups. Accounts that already have a password, admins included, can still sign in, so this cannot lock you out."
            />
            <ToggleRow
              checked={draft.local.requireEmailVerification}
              onChange={(v) => patch((d) => ({ ...d, local: { ...d.local, requireEmailVerification: v } }))}
              label="Require e-mail verification"
              hint="A new account confirms its address before it can sign in. Needs working SMTP (config/smtp.json)."
            />
            <div className="space-y-3">
              <p className="text-sm font-medium">Password policy</p>
              <div className="flex flex-wrap items-start gap-x-6 gap-y-3">
                <Field label="Minimum length">
                  <Input className="w-24 text-sm" type="number" min={1} max={1024} value={draft.local.passwordPolicy.minLength}
                    onChange={(e) => patch((d) => ({ ...d, local: { ...d.local, passwordPolicy: { ...d.local.passwordPolicy, minLength: Number(e.target.value) } } }))} />
                </Field>
                <Field label="Maximum length">
                  <Input className="w-24 text-sm" type="number" min={1} max={1024} value={draft.local.passwordPolicy.maxLength}
                    onChange={(e) => patch((d) => ({ ...d, local: { ...d.local, passwordPolicy: { ...d.local.passwordPolicy, maxLength: Number(e.target.value) } } }))} />
                </Field>
                <div className="space-y-1.5">
                  <p className="text-xs font-medium">Must contain</p>
                  <div className="grid grid-cols-2 gap-x-6 gap-y-1.5">
                    {([
                      ['requireUppercase', 'An uppercase letter'],
                      ['requireLowercase', 'A lowercase letter'],
                      ['requireNumbers', 'A number'],
                      ['requireSpecialChars', 'A special character'],
                    ] as const).map(([key, label]) => (
                      <Check key={key} checked={draft.local.passwordPolicy[key]} label={label}
                        onChange={(v) => patch((d) => ({ ...d, local: { ...d.local, passwordPolicy: { ...d.local.passwordPolicy, [key]: v } } }))} />
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </MethodCard>
        </Group>

        <Group title="Sign in with a provider" description="One click on the sign-in page, no password kept here. Each provider needs an OAuth client of its own.">
          {SOCIAL_PROVIDERS.map((provider) => (
            <MethodCard key={provider} {...method(provider)} icon={<SocialMark provider={provider} />}
              enabled={draft[provider].enabled} onToggle={(v) => toggleMethod(provider, v)}>
              <SocialSettings
                provider={provider}
                value={draft[provider]}
                onChange={(p) => patch((d) => ({ ...d, [provider]: { ...d[provider], ...p } }))}
                redirectUri={server.redirectUris[provider]}
                live={methodState(savedConfig, provider) === 'active'}
                dirty={changed.includes(provider)}
              />
            </MethodCard>
          ))}
        </Group>

        <Group title="Directory and mail server"
          description="People type their usual password and the server checks it elsewhere. An account keeps the method it was created with; a new address tries LDAP first, then IMAP for a listed domain, then a local password.">
          <MethodCard {...method('ldap')} icon={<Network />} enabled={draft.ldap.enabled} onToggle={(v) => toggleMethod('ldap', v)}>
            <p className="text-xs text-muted-foreground">Users sign in with their directory password. Servers are tried in order, so later ones act as fallbacks.</p>
            <NewUserDefaults value={draft.ldap} onChange={(v) => patch((d) => ({ ...d, ldap: { ...d.ldap, ...v } }))} />
            {draft.ldap.servers.map((row, i) => (
              <LdapServerCard
                key={row.id}
                row={row}
                index={i}
                onChange={(p) => patchLdapRow(row.id, p)}
                onRemove={() => patch((d) => ({ ...d, ldap: { ...d.ldap, servers: d.ldap.servers.filter((r) => r.id !== row.id) } }))}
              />
            ))}
            <Button type="button" size="sm" variant="outline"
              onClick={() => patch((d) => ({ ...d, ldap: { ...d.ldap, servers: [...d.ldap.servers, { ...NEW_LDAP, id: rowId(), name: d.ldap.servers.length ? `server${d.ldap.servers.length + 1}` : 'primary' }] } }))}>
              <Plus /> Add LDAP server
            </Button>
          </MethodCard>

          <MethodCard {...method('imap')} icon={<Mail />} enabled={draft.imap.enabled} onToggle={(v) => toggleMethod('imap', v)}>
            <p className="text-xs text-muted-foreground">Users of a listed e-mail domain sign in with their mailbox password, which the server checks by logging in to IMAP.</p>
            <NewUserDefaults value={draft.imap} onChange={(v) => patch((d) => ({ ...d, imap: { ...d.imap, ...v } }))} />
            {draft.imap.domains.map((row) => (
              <ImapDomainCard
                key={row.id}
                row={row}
                onChange={(p) => patchImapRow(row.id, p)}
                onRemove={() => patch((d) => ({ ...d, imap: { ...d.imap, domains: d.imap.domains.filter((r) => r.id !== row.id) } }))}
              />
            ))}
            <Button type="button" size="sm" variant="outline"
              onClick={() => patch((d) => ({ ...d, imap: { ...d.imap, domains: [...d.imap.domains, { ...NEW_IMAP, id: rowId() }] } }))}>
              <Plus /> Add mail domain
            </Button>
          </MethodCard>
        </Group>

        <Group title="Privacy policy and terms"
          description="Two public pages that every sign-in page links to. Google and Meta ask for their addresses before a sign-in app may be used by everyone.">
          <MethodCard {...card('legal')} icon={<Scale />} summary={operatorSummary(draft.operator)}>
            {!(draft.operator.name.trim() && draft.operator.email.trim()) && (
              <Callout tone="warning">
                <p>Name who runs this server and where to reach them. Until then the pages say "the operator of this server" and give no contact address.</p>
              </Callout>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Operator" hint="The person or company that runs this server and answers for the data on it.">
                <Input className="text-sm" value={draft.operator.name} maxLength={120} placeholder="Example s.r.o."
                  onChange={(e) => patch((d) => ({ ...d, operator: { ...d.operator, name: e.target.value } }))} />
              </Field>
              <Field label="Contact e-mail" hint="Privacy questions and requests to delete an account go here.">
                <Input className="text-sm" type="email" value={draft.operator.email} placeholder="privacy@example.com"
                  onChange={(e) => patch((d) => ({ ...d, operator: { ...d.operator, email: e.target.value } }))} />
              </Field>
            </div>
            <div className="space-y-3">
              <Subheading>Addresses to give Google and Meta</Subheading>
              <Field label="Privacy policy"><CopyValue label="Privacy policy address" value={legal.privacy} /></Field>
              <Field label="Terms of service"><CopyValue label="Terms of service address" value={legal.terms} /></Field>
              <Field label="Data deletion instructions" hint={<>Meta asks for this under <b>App settings → Basic → User data deletion</b>.</>}>
                <CopyValue label="Data deletion instructions address" value={legal.dataDeletion} />
              </Field>
            </div>
            <p className="text-xs text-muted-foreground">
              The texts describe what Canvas stores and does. They are drafts: have them reviewed before you rely on them.{' '}
              <a href={PRIVACY_PATH} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-foreground hover:underline">Read the privacy policy <ExternalLink className="h-3 w-3" /></a>{' '}
              <a href={TERMS_PATH} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-foreground hover:underline">Read the terms <ExternalLink className="h-3 w-3" /></a>
            </p>
          </MethodCard>
        </Group>

        <Group title="Advanced">
          <MethodCard {...card('advanced')} icon={<SlidersHorizontal />}
            summary={draft.webOrigins.length ? `Extra web origins: ${draft.webOrigins.join(', ')}` : 'Extra web origins, config file'}>
            <Field label="Extra web origins"
              hint="Only when the web UI is served from another origin than the API, such as a Vite dev server. A provider sign-in returns to the server's own origin or to one listed here, and nowhere else.">
              <TagInput label="Extra web origins" value={draft.webOrigins} placeholder="http://localhost:5173" valid={isWebOrigin} onChange={(webOrigins) => patch((d) => ({ ...d, webOrigins }))} />
            </Field>
            <Field label="Config file" hint="Everything on this page is stored here, readable by the server's user only. Secrets are never sent back to the browser.">
              <code className="select-all break-all rounded-(--input-radius) border border-input bg-muted/40 px-3 py-1.5 font-mono text-xs">{server.configPath}</code>
            </Field>
          </MethodCard>
        </Group>
      </div>

      {(dirty || problems.length > 0) && (
        <div className="sticky bottom-4 z-10 mt-6 rounded-lg border bg-card p-3 shadow-elevation-4">
          {general.length > 0 && (
            <Callout tone="error" className="mb-3">{general.map((p) => <p key={p.message}>{p.message}</p>)}</Callout>
          )}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <p className="mr-auto flex min-w-0 items-center gap-2 text-xs">
              {problems.length > 0 ? (
                <>
                  <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-destructive" />
                  <span className="text-destructive">{problems.length === 1 ? '1 problem to fix' : `${problems.length} problems to fix`} before this can be saved.</span>
                </>
              ) : (
                <span className="text-muted-foreground">Unsaved changes in <span className="font-medium text-foreground">{changed.map((section) => AUTH_SECTION_LABELS[section]).join(', ')}</span></span>
              )}
            </p>
            <Button type="button" size="sm" variant="ghost" disabled={saving || !dirty} onClick={discard}>Discard</Button>
            <Button type="button" size="sm" disabled={saving || !dirty} onClick={() => void save()}>
              {saving && <Loader2 className="animate-spin" />}
              Save changes
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
