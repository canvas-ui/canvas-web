import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Loader2, PlugZap, RefreshCw, ShieldAlert } from 'lucide-react'
import { useSettingsMenuBack } from '@/components/common/use-settings-back'
import { PageHeader } from '@/components/common/page-header'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Segmented } from '@/components/ui/segmented'
import { useToast } from '@/components/ui/use-toast'
import { getCurrentUserFromToken } from '@/services/auth'
import {
  getStorageConfig,
  saveStorageConfig,
  storageConfigProblems,
  storageDefaultBody,
  testStorageConfig,
  type StorageConfigProblem,
  type StorageConfigResponse,
  type StorageDefault,
  type StorageDefaultDraft,
  type StorageTestResult,
} from '@/services/storage-config'
import { Callout, Field, SecretInput, Subheading, ToggleRow } from '@/pages/admin/auth/parts'

/**
 * The server-wide storage default: the server's `config/storage.json`. While
 * it is on, every workspace the server creates gets an S3 bucket as its
 * primary data store, named by the bucket and prefix templates. Admin-only on
 * the server too. Nothing is written until Save; Test checks the settings as
 * edited against the endpoint without saving them.
 */

type PathStyle = 'auto' | 'path' | 'virtual'

const PATH_STYLES: Array<{ value: PathStyle; label: string }> = [
  { value: 'auto', label: 'Automatic' },
  { value: 'path', label: 'Path style' },
  { value: 'virtual', label: 'Virtual-hosted style' },
]

const toPathStyle = (value: boolean | null): PathStyle => (value === null ? 'auto' : value ? 'path' : 'virtual')
const fromPathStyle = (value: PathStyle): boolean | null => (value === 'auto' ? null : value === 'path')

function toDraft({ secretAccessKeySet: _set, ...settings }: StorageDefault): StorageDefaultDraft {
  return { ...settings, secretAccessKey: undefined }
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-4 rounded-lg border bg-card p-4">
      <Subheading>{title}</Subheading>
      {children}
    </section>
  )
}

function Problems({ messages }: { messages: string[] }) {
  if (!messages.length) return null
  return <div role="alert" className="space-y-0.5 text-xs text-destructive">{messages.map((message) => <p key={message}>{message}</p>)}</div>
}

function TestOutcome({ result }: { result: StorageTestResult }) {
  return (
    <Callout tone={result.ok ? 'success' : 'error'}>
      {result.message && <p>{result.message}</p>}
      <p className="text-muted-foreground">
        For {result.sample.user} and a workspace named {result.sample.workspace}:
      </p>
      {result.bucket ? (
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
          <dt className="text-muted-foreground">Bucket</dt>
          <dd className="break-all font-mono">{result.bucket}</dd>
          <dt className="text-muted-foreground">Prefix</dt>
          <dd className="break-all font-mono">{result.prefix || '(none, the bucket root)'}</dd>
        </dl>
      ) : (
        <p className="text-muted-foreground">The templates give this workspace no valid bucket name.</p>
      )}
    </Callout>
  )
}

export default function AdminStoragePage() {
  const backToSettings = useSettingsMenuBack()
  const { showToast } = useToast()
  const isAdmin = getCurrentUserFromToken()?.userType === 'admin'
  const [server, setServer] = useState<Pick<StorageConfigResponse, 'configPath' | 'placeholders'> | null>(null)
  const [secretStored, setSecretStored] = useState(false)
  const [saved, setSaved] = useState<StorageDefaultDraft | null>(null)
  const [draft, setDraft] = useState<StorageDefaultDraft | null>(null)
  // Bumped whenever the draft is replaced wholesale (load, save, discard), so
  // the secret input starts over from the stored state.
  const [revision, setRevision] = useState(0)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [problems, setProblems] = useState<StorageConfigProblem[]>([])
  const [sampleWorkspace, setSampleWorkspace] = useState('')
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<StorageTestResult | null>(null)

  const adopt = useCallback((res: StorageConfigResponse) => {
    const next = toDraft(res.config.default)
    setServer({ configPath: res.configPath, placeholders: res.placeholders })
    setSecretStored(res.config.default.secretAccessKeySet)
    setSaved(next)
    setDraft(next)
    setRevision((r) => r + 1)
    setProblems([])
  }, [])

  const load = useCallback(() => (
    getStorageConfig()
      .then((res) => { adopt(res); setError(null) })
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load the storage settings'))
      .finally(() => setLoading(false))
  ), [adopt])

  useEffect(() => { if (isAdmin) void load() }, [isAdmin, load])

  const dirty = useMemo(
    () => Boolean(saved && draft && JSON.stringify(storageDefaultBody(saved)) !== JSON.stringify(storageDefaultBody(draft))),
    [saved, draft],
  )

  const patch = (p: Partial<StorageDefaultDraft>) => {
    setDraft((d) => (d ? { ...d, ...p } : d))
    setProblems([])
    setTestResult(null)
  }

  const discard = () => {
    setDraft(saved)
    setRevision((r) => r + 1)
    setProblems([])
    setTestResult(null)
  }

  const refused = (err: unknown) => storageConfigProblems(err instanceof Error ? err.message : 'The server refused the settings')

  const save = async () => {
    if (!draft || saving || !dirty) return
    setSaving(true)
    setProblems([])
    try {
      adopt(await saveStorageConfig(draft))
      showToast({ title: 'Storage settings saved', description: 'They apply to workspaces created from now on.' })
    } catch (err) {
      setProblems(refused(err))
    } finally {
      setSaving(false)
    }
  }

  const runTest = async () => {
    if (!draft || testing) return
    setTesting(true)
    setTestResult(null)
    setProblems([])
    try {
      setTestResult(await testStorageConfig(draft, sampleWorkspace))
    } catch (err) {
      setProblems(refused(err))
    } finally {
      setTesting(false)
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
      title="Workspace storage"
      description="Entire server · Give every new workspace its own place in an S3 bucket as its primary data store. Users do not add a backend or enter keys, and the key stays on the server."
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
        <Callout tone="info"><p>Storage settings are only available to server admins.</p></Callout>
      </div>
    )
  }

  if (!draft || !saved || !server) {
    return (
      <div className="mx-auto max-w-3xl p-6">
        {header}
        {loading ? (
          <div className="space-y-2" aria-busy="true" aria-label="Loading storage settings">
            {[0, 1, 2].map((row) => <div key={row} className="h-[120px] animate-pulse rounded-lg border bg-muted/40" />)}
          </div>
        ) : (
          <div className="space-y-3">
            <Callout tone="error">
              <p className="font-medium">The storage settings could not be loaded</p>
              <p className="text-muted-foreground">{error || 'The server returned no configuration.'}</p>
            </Callout>
            <Button type="button" size="sm" variant="outline" onClick={reload}>Try again</Button>
          </div>
        )}
      </div>
    )
  }

  const problemsOf = (field: keyof StorageDefaultDraft) => problems.filter((p) => p.field === field).map((p) => p.message)
  const general = problems.filter((p) => p.field === null)
  const placeholders = server.placeholders.map((name) => `{${name}}`)

  return (
    <div className="mx-auto max-w-3xl p-6 pb-28">
      {header}

      <div key={revision} className="space-y-6">
        <Callout tone="info">
          <p>These settings apply to workspaces created from now on. Existing workspaces keep the bucket, prefix and endpoint they were created with, even when the default is turned off.</p>
          <p>A new key pair reaches a workspace the next time it starts. A running workspace keeps the old key until it is stopped and started again, so keep the old key valid at the S3 service until then.</p>
          <p>One key pair serves every bucket the templates produce. It must be allowed to reach all of them: limit it to the buckets of this server and do not use it anywhere else.</p>
        </Callout>

        <section className="rounded-lg border bg-card p-4">
          <ToggleRow
            checked={draft.enabled}
            onChange={(enabled) => patch({ enabled })}
            label="Give new workspaces a bucket"
            hint="On: every workspace created on this server stores its files in the bucket and prefix below. Off: new workspaces store their files on the server's disk."
          />
          {problemsOf('enabled').length > 0 && <div className="mt-2"><Problems messages={problemsOf('enabled')} /></div>}
        </section>

        <Section title="S3 service">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Field label="Endpoint" hint="The HTTP(S) address of the S3 service. Leave it empty for Amazon S3.">
                <Input className="font-mono text-sm" value={draft.endpoint} placeholder="https://s3.example.com" spellCheck={false}
                  onChange={(e) => patch({ endpoint: e.target.value })} />
              </Field>
              <Problems messages={problemsOf('endpoint')} />
            </div>
            <div className="space-y-1.5">
              <Field label="Region" hint="The region requests are signed for and buckets are created in.">
                <Input className="font-mono text-sm" value={draft.region} placeholder="us-east-1" spellCheck={false}
                  onChange={(e) => patch({ region: e.target.value })} />
              </Field>
              <Problems messages={problemsOf('region')} />
            </div>
          </div>
          <div className="space-y-1.5">
            <p className="text-xs font-medium">Addressing</p>
            <Segmented value={toPathStyle(draft.forcePathStyle)} options={PATH_STYLES} onChange={(value) => patch({ forcePathStyle: fromPathStyle(value) })} />
            <p className="text-xs text-muted-foreground">Automatic uses path style with a custom endpoint and virtual-hosted style with Amazon S3.</p>
            <Problems messages={problemsOf('forcePathStyle')} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Field label="Access key ID">
                <Input className="font-mono text-sm" value={draft.accessKeyId} autoComplete="off" spellCheck={false}
                  onChange={(e) => patch({ accessKeyId: e.target.value })} />
              </Field>
              <Problems messages={problemsOf('accessKeyId')} />
            </div>
            <div className="space-y-1.5">
              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-medium">Secret access key</span>
                <SecretInput stored={secretStored} value={draft.secretAccessKey} disabled={saving}
                  onChange={(secretAccessKey) => patch({ secretAccessKey })} />
                <span className="text-xs text-muted-foreground">
                  {secretStored ? 'A secret is stored. It is kept when you save unless you replace or remove it.' : 'No secret is stored yet.'}
                </span>
              </div>
              <Problems messages={problemsOf('secretAccessKey')} />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">The key needs to list, read, write and delete objects in the buckets, and to create buckets when that is turned on below.</p>
        </Section>

        <Section title="Bucket and prefix">
          <p className="text-xs text-muted-foreground">
            Each workspace gets the bucket and prefix these templates give it. A name in braces is replaced for each workspace:{' '}
            {placeholders.map((placeholder, i) => (
              <span key={placeholder}>{i > 0 && ', '}<code className="rounded bg-muted px-1 font-mono">{placeholder}</code></span>
            ))}. Together the two must be different for every workspace.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Field label="Bucket template" hint="Lowercase letters, digits and hyphens.">
                <Input className="font-mono text-sm" value={draft.bucket} spellCheck={false}
                  onChange={(e) => patch({ bucket: e.target.value })} />
              </Field>
              <Problems messages={problemsOf('bucket')} />
            </div>
            <div className="space-y-1.5">
              <Field label="Key prefix template" hint="Letters, digits, '.', '_', '-' and '/'. Leave it empty to use the bucket root.">
                <Input className="font-mono text-sm" value={draft.prefix} spellCheck={false}
                  onChange={(e) => patch({ prefix: e.target.value })} />
              </Field>
              <Problems messages={problemsOf('prefix')} />
            </div>
          </div>
          <ToggleRow
            checked={draft.createBucket}
            onChange={(createBucket) => patch({ createBucket })}
            label="Create the bucket when it does not exist"
            hint="The bucket is created in the region above when the workspace first starts."
          />
          <Problems messages={problemsOf('createBucket')} />
          <ToggleRow
            checked={draft.keepLocalCopy}
            onChange={(keepLocalCopy) => patch({ keepLocalCopy })}
            label="Keep a local copy of every file"
            hint="Off: the copy on the server's disk is removed once the upload to the bucket is verified."
          />
          <Problems messages={problemsOf('keepLocalCopy')} />
        </Section>

        <Section title="Test">
          <p className="text-xs text-muted-foreground">Shows the bucket and prefix the templates give you for a workspace name, and asks the endpoint for that bucket with the settings as edited. Nothing is saved and no bucket is created.</p>
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Sample workspace name" className="w-60">
              <Input className="text-sm" value={sampleWorkspace} placeholder="universe"
                onChange={(e) => { setSampleWorkspace(e.target.value); setTestResult(null) }}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void runTest() } }} />
            </Field>
            <Button type="button" size="sm" variant="outline" disabled={testing} onClick={() => void runTest()}>
              {testing ? <Loader2 className="animate-spin" /> : <PlugZap />}
              Test
            </Button>
          </div>
          {testResult && <TestOutcome result={testResult} />}
        </Section>

        <Section title="Config file">
          <Field label="Location" hint="Everything on this page is stored here, readable by the server's user only. The secret access key is never sent back to the browser.">
            <code className="select-all break-all rounded-(--input-radius) border border-input bg-muted/40 px-3 py-1.5 font-mono text-xs">{server.configPath}</code>
          </Field>
        </Section>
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
                  <span className="text-destructive">{problems.length === 1 ? '1 problem to fix' : `${problems.length} problems to fix`} before this can be saved or tested.</span>
                </>
              ) : (
                <span className="text-muted-foreground">Unsaved changes</span>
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
