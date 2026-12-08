import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'

// The rows of a context menu: items, separators, group labels and submenus
// that open beside their row. They go inside a ContextMenuShell.

const ROW = 'flex w-full items-center gap-2 rounded-sm px-3 py-1.5 text-left text-xs hover:bg-accent focus-visible:bg-accent focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50'
const PANEL = 'fixed z-menu max-h-viewport-modal min-w-44 overflow-y-auto rounded-md border bg-popover p-1 text-popover-foreground shadow-elevation-3'

// The open submenu of one menu level closes when a sibling row is entered.
const SiblingContext = createContext<{ open: string | null; setOpen: React.Dispatch<React.SetStateAction<string | null>> } | null>(null)

/** Gives the rows below it one "which submenu is open" state. ContextMenuShell content wraps in it. */
export function MenuLevel({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState<string | null>(null)
  return <SiblingContext.Provider value={{ open, setOpen }}>{children}</SiblingContext.Provider>
}

export function MenuItem({ icon, label, onSelect, danger = false, checked, disabled, hint }: {
  icon?: ReactNode
  label: ReactNode
  onSelect: () => unknown
  danger?: boolean
  // A check mark in the icon column: this row is already in effect.
  checked?: boolean
  disabled?: boolean
  // Right-aligned, muted: where the row leads or what it applies to.
  hint?: ReactNode
}) {
  const level = useContext(SiblingContext)
  return (
    <button
      type="button" role="menuitem" disabled={disabled}
      className={cn(ROW, danger && 'text-destructive hover:bg-destructive/10 focus-visible:bg-destructive/10')}
      onPointerEnter={() => level?.setOpen(null)}
      onClick={onSelect}
    >
      {checked ? <Check className="h-3 w-3 shrink-0" /> : icon}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {hint && <span className="shrink-0 text-2xs text-muted-foreground">{hint}</span>}
    </button>
  )
}

export function MenuSeparator() {
  return <div role="separator" className="my-1 h-px bg-border" />
}

export function MenuLabel({ children }: { children: ReactNode }) {
  return <div className="px-3 pb-0.5 pt-1 text-2xs uppercase tracking-wide text-muted-foreground">{children}</div>
}

/** A row that says something and does nothing. */
export function MenuNote({ children }: { children: ReactNode }) {
  return <div className="max-w-64 px-3 py-1.5 text-2xs text-muted-foreground">{children}</div>
}

/**
 * A row that opens a menu beside it: on hover with a pointer, on click or
 * Enter/ArrowRight otherwise. The panel is placed right of the row, or left of
 * it when the window has no room, and is kept inside the window.
 */
export function SubMenu({ id, icon, label, children, onOpen }: {
  // Unique among the rows of its menu level.
  id: string
  icon?: ReactNode
  label: ReactNode
  children: ReactNode
  // Called each time the panel opens, for content that loads on demand.
  onOpen?: () => void
}) {
  const level = useContext(SiblingContext)
  const [own, setOwn] = useState(false)
  const open = level ? level.open === id : own
  const levelSetOpen = level?.setOpen
  const rowRef = useRef<HTMLButtonElement>(null)
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const setOpen = useCallback((next: boolean) => {
    if (closeTimer.current) { clearTimeout(closeTimer.current); closeTimer.current = null }
    // A delayed close must not close the sibling that opened in the meantime.
    if (levelSetOpen) levelSetOpen(current => (next ? id : current === id ? null : current))
    else setOwn(next)
  }, [levelSetOpen, id])
  // Leaving towards the panel crosses a gap; a short delay keeps it open.
  const closeSoon = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current)
    closeTimer.current = setTimeout(() => setOpen(false), 250)
  }
  useEffect(() => () => { if (closeTimer.current) clearTimeout(closeTimer.current) }, [])

  const wasOpen = useRef(false)
  useEffect(() => {
    if (open && !wasOpen.current) onOpen?.()
    wasOpen.current = open
  }, [open, onOpen])

  return (
    <>
      <button
        ref={rowRef} type="button" role="menuitem" aria-haspopup="menu" aria-expanded={open}
        className={cn(ROW, open && 'bg-accent')}
        onPointerEnter={(e) => { if (e.pointerType === 'mouse') setOpen(true) }}
        onPointerLeave={(e) => { if (e.pointerType === 'mouse') closeSoon() }}
        onClick={() => setOpen(!open)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight') { e.preventDefault(); setOpen(true) }
          if (e.key === 'ArrowLeft') { e.preventDefault(); setOpen(false) }
        }}
      >
        {icon}
        <span className="min-w-0 flex-1 truncate">{label}</span>
        <ChevronRight className="h-3 w-3 shrink-0 text-muted-foreground" />
      </button>
      {open && (
        <SubMenuPanel
          row={rowRef}
          onEnter={() => { if (closeTimer.current) { clearTimeout(closeTimer.current); closeTimer.current = null } }}
          onLeave={closeSoon}
        >
          {children}
        </SubMenuPanel>
      )}
    </>
  )
}

function SubMenuPanel({ row, onEnter, onLeave, children }: {
  row: React.RefObject<HTMLButtonElement | null>
  onEnter: () => void
  onLeave: () => void
  children: ReactNode
}) {
  const panelRef = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  // Measured after render, and again when the rows change (content that loads).
  useLayoutEffect(() => {
    const anchor = row.current?.getBoundingClientRect()
    const panel = panelRef.current?.getBoundingClientRect()
    if (!anchor || !panel) return
    const margin = 8
    const right = anchor.right - 2
    const left = right + panel.width + margin <= window.innerWidth ? right : Math.max(margin, anchor.left - panel.width + 2)
    const top = Math.max(margin, Math.min(anchor.top - 4, window.innerHeight - panel.height - margin))
    setPos(prev => (prev && prev.left === left && prev.top === top ? prev : { left, top }))
  }, [row, children])

  return createPortal(
    <div
      ref={panelRef} role="menu"
      className={PANEL}
      style={pos ? { left: pos.left, top: pos.top } : { left: 0, top: 0, visibility: 'hidden' }}
      onPointerEnter={onEnter}
      onPointerLeave={(e) => { if (e.pointerType === 'mouse') onLeave() }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <MenuLevel>{children}</MenuLevel>
    </div>,
    document.body,
  )
}
