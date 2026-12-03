import { useEffect, useState } from 'react'
import { Bot, Check, GitBranch, SlidersHorizontal } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { useToast } from '@/components/ui/use-toast'
import { API_URL } from '@/config/api'
import { cn } from '@/lib/utils'
import { BACKFILL_MAX_LIMIT, clampBackfillLimit, getAgentAccess, setAgentAccess, setBackfillLimit, type AgentAccess } from '@/services/hooks'

const ACCESS_LEVELS: { level: AgentAccess; title: string; detail: string }[] = [
  { level: 'none', title: 'No access', detail: 'Agents cannot see placements, rules, hooks or what they did.' },
  { level: 'read', title: 'Read', detail: 'Agents can read them and check why a rule did or did not act on a document. They change nothing.' },
  { level: 'propose', title: 'Suggest', detail: 'Agents can also add rules. A rule an agent adds stays off until you turn it on.' },
  { level: 'write', title: 'Full', detail: 'Agents can edit and run rules, hooks and scripts. A hook runs code inside the workspace, so give this to agents you trust.' },
]

function Card({ icon: Icon, title, hint, children }: { icon: typeof Bot; title: string; hint: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border bg-card p-4 sm:p-5">
      <h3 className="flex items-center gap-2 text-base font-semibold"><Icon className="h-4 w-4 text-muted-foreground" />{title}</h3>
      <p className="mt-1 text-sm text-muted-foreground">{hint}</p>
      <div className="mt-4">{children}</div>
    </section>
  )
}

/** Who else may touch automation, how much one "apply to existing" covers, and where the files live. */
export function AutomationSettings({ workspaceId, batchLimit, onBatchLimit }: {
  workspaceId: string
  batchLimit: number
  onBatchLimit: (limit: number) => void
}) {
  const { showToast } = useToast()
  const [access, setAccess] = useState<AgentAccess | null>(null)
  const [saving, setSaving] = useState<AgentAccess | null>(null)
  const [draft, setDraft] = useState(String(batchLimit))

  useEffect(() => {
    let cancelled = false
    getAgentAccess(workspaceId).then((level) => { if (!cancelled) setAccess(level) }).catch(() => {})
    return () => { cancelled = true }
  }, [workspaceId])

  const choose = async (level: AgentAccess) => {
    if (level === access || saving) return
    setSaving(level)
    try {
      setAccess(await setAgentAccess(workspaceId, level))
    } catch (error) {
      showToast({ title: 'Could not change agent access', description: error instanceof Error ? error.message : undefined, variant: 'destructive' })
    } finally { setSaving(null) }
  }

  const commitLimit = () => {
    const next = setBackfillLimit(clampBackfillLimit(draft))
    setDraft(String(next))
    onBatchLimit(next)
  }

  const gitUrl = `${API_URL}/workspaces/${workspaceId}/git/internal`.replace('://', '://canvas@')

  return (
    <div className="space-y-4">
      <Card icon={Bot} title="What agents may do" hint="Applies to every agent connected to this workspace. Actions waiting for approval are confirmed by you, never by an agent.">
        <div role="radiogroup" aria-label="Agent access to automation" className="grid gap-2 @2xl:grid-cols-2">
          {ACCESS_LEVELS.map(({ level, title, detail }) => {
            const active = access === level
            return (
              <button
                key={level} type="button" role="radio" aria-checked={active} disabled={access === null || saving !== null}
                onClick={() => void choose(level)}
                className={cn('flex items-start gap-3 rounded-lg border p-3 text-left transition-colors hover:bg-accent/40 disabled:cursor-default', active && 'border-primary bg-primary/5', saving === level && 'opacity-60')}
              >
                <span className={cn('mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border', active ? 'border-primary bg-primary text-primary-foreground' : 'border-muted-foreground/40')}>
                  {active && <Check className="h-3 w-3" />}
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-medium">{title}</span>
                  <span className="block text-xs leading-relaxed text-muted-foreground">{detail}</span>
                </span>
              </button>
            )
          })}
        </div>
      </Card>

      <Card icon={SlidersHorizontal} title="Apply to existing documents" hint="How many documents one “Apply to existing” on a rule, or one manual hook run, goes through. Raise it when a rule reports fewer matches than you expect.">
        <label className="flex flex-wrap items-center gap-2 text-sm">
          <Input
            type="number" min={1} max={BACKFILL_MAX_LIMIT} step={100} className="h-9 w-28" value={draft}
            onChange={(e) => setDraft(e.target.value)} onBlur={commitLimit}
            onKeyDown={(e) => { if (e.key === 'Enter') { commitLimit(); (e.target as HTMLInputElement).blur() } }}
          />
          <span className="text-muted-foreground">documents per pass, at most {BACKFILL_MAX_LIMIT}. Kept in this browser.</span>
        </label>
      </Card>

      <Card icon={GitBranch} title="Rules and hooks as files" hint="Rules, hooks and scripts are files in the workspace’s own git repository. Clone it to edit them in your editor; a push takes effect at once.">
        <code className="block select-all break-all rounded-md bg-muted px-3 py-2 font-mono text-xs">git clone {gitUrl}</code>
        <p className="mt-2 text-xs text-muted-foreground">The password is a Canvas API token. Git needs a user name; <span className="font-mono">canvas</span> is as good as any.</p>
      </Card>
    </div>
  )
}
