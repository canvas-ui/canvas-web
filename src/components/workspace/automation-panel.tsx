import { useEffect, useState } from 'react'
import { FolderSync, History, Inbox, SlidersHorizontal, Sparkles, Terminal } from 'lucide-react'
import { TabBar } from '@/components/ui/tabs'
import type { AutomationTab } from '@/lib/automation-links'
import { getBackfillLimit, getHook, listPendingActions, saveHook, RULES_PATH, type RulePrefill } from '@/services/hooks'
import { AutomationActivity, type ActivityFocus } from '@/components/workspace/automation-activity'
import { AutomationSettings } from '@/components/workspace/automation-settings'
import { HookFilesPanel } from '@/components/workspace/hook-files-panel'
import { PendingActionsPanel } from '@/components/workspace/pending-actions-panel'
import { PlacementPanel, type PlacementStart } from '@/components/workspace/placement-panel'
import { RuleBuilder } from '@/components/workspace/rule-builder'

/**
 * Everything a workspace does on its own, in one place: where what arrives is
 * filed and stored (Placement), what else happens to it (Rules), what waits
 * for a yes (Approvals), what was done (Activity), and the code and settings
 * behind it.
 */
export function AutomationPanel({ workspaceId, initialTab, activityFocus, prefillRule, onPrefillConsumed, placeFrom, onPlaceConsumed }: {
  workspaceId: string
  /** Tab to open with (deep link: settings/automation?section=activity). */
  initialTab?: AutomationTab
  /** Activity filters of a deep link: `?handler=`, `?run=`. */
  activityFocus?: ActivityFocus
  /** Open the rule form prefilled, from a tree menu. */
  prefillRule?: RulePrefill | null
  onPrefillConsumed?: () => void
  /** Start a placement from this folder, from a tree menu (`?place=`). */
  placeFrom?: PlacementStart | null
  onPlaceConsumed?: () => void
}) {
  const [tab, setTab] = useState<AutomationTab>(initialTab ?? (activityFocus ? 'activity' : 'placement'))
  const [focus, setFocus] = useState<ActivityFocus | undefined>(activityFocus)
  const [pendingCount, setPendingCount] = useState(0)
  const [batchLimit, setBatchLimit] = useState(() => getBackfillLimit())
  const [codeFile, setCodeFile] = useState<string | undefined>()

  // A folder or a rule handed in from a tree menu lands on its tab, whatever was open.
  const [prevPrefill, setPrevPrefill] = useState(prefillRule)
  if (prefillRule !== prevPrefill) {
    setPrevPrefill(prefillRule)
    if (prefillRule) setTab('rules')
  }
  const [prevPlace, setPrevPlace] = useState(placeFrom)
  if (placeFrom !== prevPlace) {
    setPrevPlace(placeFrom)
    if (placeFrom) setTab('placement')
  }

  // The count on the Approvals tab; the panel keeps it current while it is open.
  useEffect(() => {
    let cancelled = false
    listPendingActions(workspaceId, { status: 'pending', limit: 1 })
      .then(({ total }) => { if (!cancelled) setPendingCount(total) })
      .catch(() => {})
    return () => { cancelled = true }
  }, [workspaceId])

  const showActivity = (handler: string) => { setFocus({ handler }); setTab('activity') }

  // A workspace has no rules file until its first rule; the editor needs one to open.
  const openRulesFile = async () => {
    try { await getHook(workspaceId, RULES_PATH) }
    catch { await saveHook(workspaceId, RULES_PATH, `${JSON.stringify({ $schema: 'canvas.hook-rules/v1', rules: [] }, null, 2)}\n`).catch(() => {}) }
    setCodeFile(RULES_PATH)
    setTab('code')
  }

  return (
    // @container: the settings column is halved by docked panels, so the
    // panels below lay out against this width, not the viewport's.
    <div className="@container space-y-4">
      {/* Six tabs do not fit a phone; they wrap so none is hidden off-screen. */}
      <TabBar<AutomationTab>
        className="flex-wrap"
        active={tab}
        onChange={setTab}
        tabs={[
          { id: 'placement', label: 'Placement', icon: FolderSync },
          { id: 'rules', label: 'Rules', icon: Sparkles },
          { id: 'approvals', label: pendingCount > 0 ? `Approvals (${pendingCount})` : 'Approvals', icon: Inbox },
          { id: 'activity', label: 'Activity', icon: History },
          { id: 'code', label: 'Hooks & scripts', icon: Terminal },
          { id: 'settings', label: 'Settings', icon: SlidersHorizontal },
        ]}
      />

      {tab === 'placement' && (
        <PlacementPanel
          workspaceId={workspaceId} batchLimit={batchLimit}
          startFrom={placeFrom} onStartConsumed={onPlaceConsumed}
          onShowActivity={showActivity} onOpenJson={() => void openRulesFile()}
        />
      )}
      {tab === 'rules' && (
        <RuleBuilder
          workspaceId={workspaceId} backfillLimit={batchLimit}
          prefill={prefillRule} onPrefillConsumed={onPrefillConsumed}
          onShowRuns={showActivity} onOpenJson={() => void openRulesFile()}
        />
      )}
      {tab === 'approvals' && <PendingActionsPanel workspaceId={workspaceId} onPendingCount={setPendingCount} />}
      {tab === 'activity' && <AutomationActivity workspaceId={workspaceId} focus={focus} />}
      {tab === 'code' && <HookFilesPanel workspaceId={workspaceId} batchLimit={batchLimit} initialFile={codeFile} />}
      {tab === 'settings' && <AutomationSettings workspaceId={workspaceId} batchLimit={batchLimit} onBatchLimit={setBatchLimit} />}
    </div>
  )
}
