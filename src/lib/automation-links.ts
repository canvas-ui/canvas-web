import type { PlaceSpace } from './placement'

const settings = (workspaceName: string, params: Record<string, string>) =>
  `/workspaces/${workspaceName}/settings/automation?${new URLSearchParams(params).toString()}`

/**
 * Opens Automation on a new placement from the folder `from` (tree-qualified:
 * `backends:/workspace/home/Scans`, `dir:/Trips`). With `to` the direction is
 * settled and its editor opens at once.
 */
export function placementLink(workspaceName: string, from: string, to?: PlaceSpace): string {
  return settings(workspaceName, to ? { place: from, placeTo: to } : { place: from })
}

export function folderRuleLink(workspaceName: string, from: string): string {
  return settings(workspaceName, { ruleFrom: from })
}

/** Opens the rule form for fetching what links filed under `from` point at. */
export function downloadRuleLink(workspaceName: string, from: string): string {
  return settings(workspaceName, { downloadFrom: from })
}

/** The tabs of the Automation settings section, in order; `?section=<tab>` opens one. */
export const AUTOMATION_TABS = ['rules', 'approvals', 'activity', 'code', 'settings'] as const
export type AutomationTab = typeof AUTOMATION_TABS[number]
