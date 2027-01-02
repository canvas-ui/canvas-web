import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Loader2, Plus, RefreshCw, RotateCw } from 'lucide-react'
import { useSettingsMenuBack } from '@/components/common/use-settings-back'
import { PageHeader } from '@/components/common/page-header'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useToast } from '@/components/ui/use-toast'
import { getCurrentUserFromToken } from '@/services/auth'
import {
  getIsolationConfig,
  isolationProblems,
  restartOutdated,
  saveIsolationConfig,
  type BlockedDestination,
  type IsolationSetting,
  type IsolationValues,
  type IsolationView,
} from '@/services/isolation-config'
import { Callout, Subheading, TagInput, ToggleRow } from '@/pages/admin/auth/parts'

/**
 * How the server keeps its users apart: storage per user, the internal
 * destinations and folders open to workspaces, and the isolation mode. The
 * server's `config/isolation.json`. Nothing is written until Save.
 */

const textareaClass = 'min-h-20 w-full rounded-md border border-input bg-background px-3 py-2 font-mono text-sm outline-none focus:ring-2 focus:ring-ring'
const SETTINGS: IsolationSetting[] = ['userQuota', 'egressAllow', 'localFolderRoots', 'isolation']
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const shown = (value: string | string[]) => (Array.isArray(value) ? value.join(', ') : value) || 'empty'
const errorText = (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback)

const destinationOf = ({ host, port }: BlockedDestination) => {
  const name = host.includes(':') ? `[${host}]` : host
  return port === null ? name : `${name}:${port}`
}
const askedBy = ({ by }: BlockedDestination) =>
  by.map(({ kind, name, owner }) => (kind === 'server' ? 'the server, for a user' : `${kind} ${name}${owner ? ` (${owner})` : ''}`)).join(', ')

export default function AdminIsolationPage() {
  const backToSettings = useSettingsMenuBack()
  const { showToast } = useToast()
  const isAdmin = getCurrentUserFromToken()?.userType === 'admin'
  const [view, setView] = useState<IsolationView | null>(null)
  const [draft, setDraft] = useState<IsolationValues | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [problems, setProblems] = useState<ReturnType<typeof isolationProblems>>([])

  // Reads status without touching edits in progress.
  const refresh = useCallback(() => (
    getIsolationConfig()
      .then((next) => { setView(next); setDraft((current) => current ?? next.config); setError(null) })
      .catch((err) => setError(errorText(err, 'Failed to load the isolation settings')))
      .finally(() => setLoading(false))
  ), [])

  useEffect(() => { if (isAdmin) void refresh() }, [isAdmin, refresh])

  const restarting = view?.restarting ?? false
  useEffect(() => {
    if (!restarting) return
    const timer = setInterval(() => void refresh(), 1500)
    return () => clearInterval(timer)
  }, [restarting, refresh])

  const changed = view && draft ? SETTINGS.filter((name) => !same(view.config[name], draft[name])) : []
  const dirty = changed.length > 0

  useEffect(() => {
    if (!dirty) return
    const onUnload = (event: BeforeUnloadEvent) => { event.preventDefault() }
    window.addEventListener('beforeunload', onUnload)
    return () => window.removeEventListener('beforeunload', onUnload)
  }, [dirty])

  const patch = (next: Partial<IsolationValues>) => {
    setDraft((current) => (current ? { ...current, ...next } : current))
    setProblems([])
  }

  const send = async (changes: Parameters<typeof saveIsolationConfig>[0], keepEdits: boolean) => {
    setSaving(true)
    setProblems([])
    try {
      const next = await saveIsolationConfig(changes)
      setView(next)
      setDraft((current) => (keepEdits && current ? { ...current, ...Object.fromEntries(Object.keys(changes).map((name) => [name, next.config[name as IsolationSetting]])) } : next.config))
      showToast({ title: 'Settings saved' })
    } catch (err) {
      setProblems(isolationProblems(errorText(err, 'The server refused the settings')))
    } finally {
      setSaving(false)
    }
  }

  const save = () => {
    if (!draft || !dirty || saving) return
    if (changed.includes('isolation') && draft.isolation === 'none'
      && !confirm('Turn isolation off?\n\nWorkspaces and agents of all users will then run with the access of the server itself: they can read each other\'s files and the server\'s keys. Do this only if you trust everyone with an account.')) return
    void send(Object.fromEntries(changed.map((name) => [name, draft[name]])), false)
  }

  const restart = async () => {
    try { setView(await restartOutdated()) } catch (err) {
      showToast({ title: 'Restart failed', description: errorText(err, 'The server did not start the restart'), variant: 'destructive' })
    }
  }

  const header = (
    <PageHeader onBack={backToSettings}
      compact
      className="mb-6"
      title="Isolation & limits"
      description="Entire server · What workspaces and agents of your users can reach, and how much they may store."
      actions={isAdmin && (
        <Button type="button" size="sm" variant="outline" onClick={() => { setLoading(true); void refresh() }} disabled={loading}>
          <RefreshCw className={loading ? 'animate-spin' : undefined} />
          Reload
        </Button>
      )}
    />
  )

  if (!isAdmin) {
    return <div className="mx-auto max-w-3xl p-6">{header}<Callout tone="info"><p>These settings are only available to server admins.</p></Callout></div>
  }
  if (!view || !draft) {
    return (
      <div className="mx-auto max-w-3xl p-6">
        {header}
        {loading ? <p className="text-sm text-muted-foreground" aria-busy="true">Loading settings…</p>
          : <Callout tone="error"><p className="font-medium">The settings could not be loaded</p><p className="text-muted-foreground">{error}</p></Callout>}
      </div>
    )
  }

  const section = (name: IsolationSetting, title: string, children: ReactNode) => (
    <section className="space-y-3 rounded-lg border bg-card p-4">
      <Subheading>{title}</Subheading>
      {children}
      {problems.filter((p) => p.setting === name).map((p) => <p key={p.message} role="alert" className="break-words text-xs text-destructive">{p.message}</p>)}
      {view.saved.includes(name) && !same(view.config[name], view.environment[name]) && (
        <p className="text-xs text-muted-foreground">
          Set here. The server's environment says: <span className="break-words font-mono">{shown(view.environment[name])}</span>.{' '}
          <button type="button" className="underline hover:text-foreground" disabled={saving} onClick={() => void send({ [name]: null }, true)}>Use that instead</button>
        </p>
      )}
    </section>
  )

  const waiting = view.outdated.workspaces.filter((ws) => !ws.protected).length + view.outdated.agents.length
  const locked = view.outdated.workspaces.filter((ws) => ws.protected)
  const blocked = view.blocked.filter((entry) => !draft.egressAllow.includes(destinationOf(entry)))

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-6 pb-28">
      {header}
      {error && <Callout tone="error"><p>{error}</p></Callout>}
      {view.configError && <Callout tone="error"><p>{view.configError}</p><p>Save the settings below to replace the file.</p></Callout>}
      {view.sandboxError && (
        <Callout tone="error">
          <p className="font-medium">Workspaces and agents cannot start on this server</p>
          <p>{view.sandboxError}</p>
          <p className="text-muted-foreground">The server needs bubblewrap and unprivileged user namespaces; in a Proxmox container, turn on the nesting option and restart the container. Then press Reload. On a server where you trust everyone with an account, you can turn isolation off below instead.</p>
        </Callout>
      )}
      {view.registrationProblems.length > 0 && (
        <Callout tone="warning">
          <p className="font-medium">Sign-up is closed for new users until this is solved:</p>
          <ul className="list-disc pl-4">{view.registrationProblems.map((problem) => <li key={problem}>{problem}</li>)}</ul>
        </Callout>
      )}
      {(waiting > 0 || locked.length > 0 || restarting || view.failures.length > 0) && (
        <Callout tone={view.failures.length ? 'error' : 'warning'}>
          {(waiting > 0 || restarting) && (
            <div className="flex flex-wrap items-center gap-2">
              <p className="mr-auto">{waiting} running {waiting === 1 ? 'workspace or agent uses' : 'workspaces and agents use'} earlier settings. A restart interrupts each for a few seconds.</p>
              <Button type="button" size="sm" variant="outline" disabled={restarting} onClick={() => void restart()}>
                {restarting ? <Loader2 className="animate-spin" /> : <RotateCw />}
                {restarting ? 'Restarting' : 'Restart them'}
              </Button>
            </div>
          )}
          {locked.length > 0 && <p>Protected by a PIN or password, so their owners have to restart them: {locked.map((ws) => `${ws.name} (${ws.owner})`).join(', ')}</p>}
          {view.failures.map((failure) => <p key={`${failure.owner}/${failure.name}`}>{failure.name} ({failure.owner}) did not restart: {failure.message}</p>)}
        </Callout>
      )}

      {section('userQuota', 'Storage per user', <>
        <Input aria-label="Storage per user" className="max-w-40 font-mono text-sm" value={draft.userQuota} placeholder="No limit" disabled={saving}
          onChange={(e) => patch({ userQuota: e.target.value })} />
        <p className="text-xs text-muted-foreground">
          For example 20G. Empty means no limit, and one user can then fill the disk. Files in a user's own S3 bucket do not count. Administrators have no limit; give an account its own under Users.
        </p>
      </>)}

      {section('egressAllow', 'Internal destinations', <>
        <TagInput label="Internal destinations" value={draft.egressAllow} onChange={(egressAllow) => patch({ egressAllow })} placeholder="s3.dmz.example:9000" disabled={saving} />
        <p className="text-xs text-muted-foreground">
          Workspaces, agents and scripts reach the internet, but nothing on your internal network unless it is listed here: S3, mail, model or page capture servers. Write host:port, *.domain, an address, or a range such as 10.0.5.0/24. New connections follow a change at once.
        </p>
        <p className="text-xs text-muted-foreground">A listed destination is open to the workspaces of every user on this server, so list single services and make sure they ask for a login.</p>
        {blocked.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-xs font-medium">Blocked lately</p>
            <ul className="max-h-72 divide-y overflow-y-auto rounded-md border">
              {blocked.map((entry) => (
                <li key={destinationOf(entry)} className="flex items-center gap-3 px-3 py-2 text-xs">
                  <div className="min-w-0 flex-1">
                    <p className="break-all font-mono">{destinationOf(entry)}</p>
                    <p className="break-words text-muted-foreground">{entry.count === 1 ? 'Once' : `${entry.count} times`}, last {new Date(entry.lastAt).toLocaleString()}, by {askedBy(entry)}</p>
                  </div>
                  <Button type="button" size="sm" variant="outline" disabled={saving} aria-label={`Add ${destinationOf(entry)}`} onClick={() => patch({ egressAllow: [...draft.egressAllow, destinationOf(entry)] })}>
                    <Plus /> Add
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </>)}

      {section('localFolderRoots', 'Folders open to all workspaces', <>
        <textarea aria-label="Folders open to all workspaces" className={textareaClass} spellCheck={false} placeholder="/mnt/media" disabled={saving}
          value={draft.localFolderRoots.join('\n')} onChange={(e) => patch({ localFolderRoots: e.target.value ? e.target.value.split('\n') : [] })} />
        <p className="text-xs text-muted-foreground">
          Folders on the server, one per line, that every user can connect to a workspace, read and change. Leave this empty on a server with users you do not know. Applies when a workspace starts.
        </p>
      </>)}

      {section('isolation', 'Isolation', (
        <ToggleRow checked={draft.isolation === 'bwrap'} disabled={saving} onChange={(on) => patch({ isolation: on ? 'bwrap' : 'none' })}
          label="Run every workspace and agent in its own sandbox"
          hint="Off: they run with the access of the server itself, sign-up stays closed, and the internal destinations above limit scripts only. Applies when a workspace or agent starts." />
      ))}

      <p className="text-xs text-muted-foreground">Stored in <code className="select-all break-all font-mono">{view.configPath}</code> on the server.</p>

      {(dirty || problems.length > 0) && (
        <div className="sticky bottom-4 z-10 rounded-lg border bg-card p-3 shadow-elevation-4">
          {problems.filter((p) => p.setting === null).map((p) => <Callout key={p.message} tone="error" className="mb-3"><p>{p.message}</p></Callout>)}
          <div className="flex items-center gap-3">
            <p className={`mr-auto text-xs ${problems.length ? 'text-destructive' : 'text-muted-foreground'}`}>{problems.length ? 'Not saved. Fix the marked settings first.' : 'Unsaved changes'}</p>
            <Button type="button" size="sm" variant="ghost" disabled={saving || !dirty} onClick={() => { setDraft(view.config); setProblems([]) }}>Discard</Button>
            <Button type="button" size="sm" disabled={saving || !dirty} onClick={save}>{saving && <Loader2 className="animate-spin" />}Save changes</Button>
          </div>
        </div>
      )}
    </div>
  )
}
