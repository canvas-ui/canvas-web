import { LayoutDashboard } from 'lucide-react'
import { MenuItem } from './context-menu'
import { insertKindsForDevice, type InsertKind } from './insert-kinds'

interface InsertMenuProps {
  onSelect: (kind: InsertKind) => void
  // Canvas creation opens the workspace's view editor, outside the document forms.
  onCanvas?: () => void
  variant?: 'list' | 'stack' | 'context' | 'inline'
  include?: InsertKind[]
  omit?: InsertKind[]
}

export function InsertMenu({ onSelect, onCanvas, variant = 'list', include, omit }: InsertMenuProps) {
  const entries = insertKindsForDevice()
    .filter(({ kind }) => (!include || include.includes(kind)) && !omit?.includes(kind))
    .map(({ kind, label, icon }) => ({ label, icon, run: () => onSelect(kind) }))
  if (onCanvas) entries.push({ label: 'Canvas', icon: LayoutDashboard, run: onCanvas })

  const buttons = entries.map(({ label, icon: Icon, run }) => {
    if (variant === 'context') {
      return <MenuItem key={label} icon={<Icon className="size-3.5" />} label={label === 'Folder' ? label : label + '…'} onSelect={run} />
    }
    if (variant === 'inline') {
      return <button key={label} type="button" onClick={run}
        className="inline-flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-2 text-xs font-medium hover:bg-accent">
        <Icon className="size-4" /> New {label === 'Folder' ? 'folder' : label}
      </button>
    }
    if (variant === 'stack') {
      return <button key={label} type="button" onClick={run}
        className="flex items-center gap-2 rounded-full bg-card px-3 py-1.5 text-sm font-medium shadow-elevation-3 transition-transform hover:scale-105">
        {label}<Icon className="h-3.5 w-3.5" />
      </button>
    }
    return <button key={label} type="button" onClick={run}
      className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-foreground transition-colors hover:bg-muted">
      <Icon className="h-4 w-4 text-muted-foreground" />{label}
    </button>
  })
  return variant === 'list' ? <div className="p-2">{buttons}</div> : <>{buttons}</>
}
