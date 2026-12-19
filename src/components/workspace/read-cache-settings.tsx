import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { getReadCache, updateReadCache, type ReadCacheChange, type ReadCacheSettings } from '@/services/cache-maintenance'

const GiB = 1024 ** 3

export function ReadCachePanel({ workspaceId }: { workspaceId: string }) {
  const [settings, setSettings] = useState<ReadCacheSettings | null>(null)
  const [draft, setDraft] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    let active = true
    getReadCache(workspaceId).then(result => {
      if (active) setSettings(result)
    }).catch(cause => {
      if (active) setError(cause instanceof Error ? cause.message : 'Cannot load read cache settings')
    })
    return () => { active = false }
  }, [workspaceId, retry])

  const save = async (change: ReadCacheChange) => {
    setSaving(true)
    setError(null)
    try {
      setSettings(await updateReadCache(workspaceId, change))
      if ('readCacheBytes' in change) setDraft(null)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Cannot save read cache settings')
    } finally {
      setSaving(false)
    }
  }

  const limit = draft ?? String((settings?.readCacheBytes ?? 0) / GiB)
  const bytes = Math.round(Number(limit) * GiB)
  const valid = limit !== '' && Number.isSafeInteger(bytes) && (bytes > 0 || Number(limit) === 0)
  return (
    <section aria-label="Remote read cache" className="space-y-3 rounded-(--panel-radius) border p-4 text-xs">
      <div>
        <h3 className="text-sm font-semibold">Remote read cache</h3>
        <p className="mt-1 text-muted-foreground">Keep temporary copies on the workspace host to speed up repeated reads. Set the limit to 0 to turn caching off for all sources.</p>
      </div>
      {settings ? (
        <>
          <form className="flex flex-wrap items-center gap-2" onSubmit={event => {
            event.preventDefault()
            if (valid && !saving && settings.readCacheBytes !== bytes) void save({ readCacheBytes: bytes })
          }}>
            <label htmlFor="read-cache-limit" className="font-medium">Disk limit (GiB)</label>
            <Input id="read-cache-limit" className="h-8 w-28" type="number" min="0" step="any" value={limit}
              disabled={saving} aria-invalid={!valid} onChange={event => setDraft(event.target.value)} />
            <Button type="submit" size="sm" variant="outline" disabled={!valid || saving || settings.readCacheBytes === bytes}>Save limit</Button>
            {!valid && <span role="alert" className="text-destructive">Enter 0 or a positive size of at least one byte within the supported range.</span>}
          </form>
          {settings.backends.length > 0 && (
            <div className="space-y-2 border-t pt-3">
              <p className="font-medium">{settings.readCacheBytes === 0 ? 'Caching is off. Source preferences are saved.' : 'Cache reads from'}</p>
              {settings.backends.map(({ address, label, readCache }) => (
                <div key={address} className="flex items-center justify-between gap-3">
                  <span className="min-w-0 wrap-anywhere">{label || address}{label && label !== address && <span className="text-muted-foreground"> · {address}</span>}</span>
                  <Switch checked={readCache} label={`Cache reads from ${label || address}`} disabled={saving || settings.readCacheBytes === 0}
                    onClick={() => void save({ backend: address, readCache: !readCache })} />
                </div>
              ))}
            </div>
          )}
        </>
      ) : !error && <p role="status" className="text-muted-foreground">Loading read cache settings…</p>}
      {error && <p className="text-destructive" role="alert">{error} {!settings && <Button type="button" size="sm" variant="ghost" onClick={() => { setError(null); setRetry(n => n + 1) }}>Retry</Button>}</p>}
    </section>
  )
}
