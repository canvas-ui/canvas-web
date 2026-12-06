import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { AlertTriangle, Check as CheckIcon, CheckCircle2, ChevronDown, Copy, Eye, EyeOff, Info, ShieldAlert, X, XCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'
import type { MethodState } from '@/lib/auth-methods'
import type { AuthTestResult, AuthUserStatus, AuthUserType } from '@/services/auth-config'

// The building blocks of the Authentication page: form fields, the secret and
// list inputs, and the collapsible card every sign-in method lives in.

const selectClass = 'h-(--input-height) rounded-(--input-radius) border-(length:--input-border-width) border-input bg-transparent px-2 text-sm shadow-elevation-1 focus-ring disabled:opacity-50'

export function Field({ label, hint, children, className }: { label: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={cn('flex min-w-0 flex-col gap-1.5', className)}>
      <span className="text-xs font-medium">{label}</span>
      {children}
      {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
    </label>
  )
}

export function Check({ checked, onChange, disabled, label, hint }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; label: ReactNode; hint?: ReactNode }) {
  return (
    <label className="flex items-start gap-2 text-sm">
      <input type="checkbox" className="mt-0.5 accent-primary" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span>
        {label}
        {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
      </span>
    </label>
  )
}

/** A yes/no setting on its own line: what it does on the left, the switch on the right. */
export function ToggleRow({ checked, onChange, label, hint, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: ReactNode; disabled?: boolean }) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-4">
      <span className="min-w-0">
        <span className="block text-sm font-medium">{label}</span>
        {hint && <span className="mt-0.5 block text-xs text-muted-foreground">{hint}</span>}
      </span>
      <span className="pt-0.5"><Switch checked={checked} disabled={disabled} onClick={() => onChange(!checked)} label={label} /></span>
    </label>
  )
}

export function Subheading({ children }: { children: ReactNode }) {
  return <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{children}</h4>
}

const CALLOUT = {
  info: { icon: Info, box: 'border-border bg-muted/40', tint: 'text-muted-foreground' },
  success: { icon: CheckCircle2, box: 'border-success/40 bg-success/10', tint: 'text-success' },
  warning: { icon: AlertTriangle, box: 'border-warning/50 bg-warning/10', tint: 'text-warning' },
  error: { icon: XCircle, box: 'border-destructive/40 bg-destructive/5', tint: 'text-destructive' },
} as const

export function Callout({ tone, children, className }: { tone: keyof typeof CALLOUT; children: ReactNode; className?: string }) {
  const { icon: Icon, box, tint } = CALLOUT[tone]
  return (
    <div role={tone === 'error' ? 'alert' : undefined} className={cn('flex items-start gap-2 rounded-md border p-2.5 text-xs', box, className)}>
      <Icon className={cn('mt-px h-3.5 w-3.5 shrink-0', tint)} />
      <div className="min-w-0 flex-1 space-y-1">{children}</div>
    </div>
  )
}

export function TestResult({ result }: { result: AuthTestResult | null }) {
  if (!result) return null
  return (
    <Callout tone={result.ok ? 'success' : 'error'}>
      <p>{result.message}</p>
      {result.user && result.user.groups.length > 0 && <p className="break-all text-muted-foreground">Groups: {result.user.groups.join(' · ')}</p>}
    </Callout>
  )
}

const STATE = {
  active: { label: 'Active', dot: 'bg-success', pill: 'bg-success/10 text-success' },
  setup: { label: 'Needs setup', dot: 'bg-warning', pill: 'bg-warning/15 text-warning' },
  off: { label: 'Off', dot: 'bg-muted-foreground/50', pill: 'bg-muted text-muted-foreground' },
} as const

function StateBadge({ state }: { state: MethodState }) {
  const { label, dot, pill } = STATE[state]
  return (
    <span className={cn('inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium', pill)}>
      <span className={cn('h-1.5 w-1.5 rounded-full', dot)} />
      {label}
    </span>
  )
}

/**
 * One sign-in method: a row that says what it is and whether it works, and
 * opens to its settings. The switch is on the row, so a method can be turned
 * off without opening it.
 */
export function MethodCard({ icon, title, summary, state, modified, open, onOpenChange, enabled, onToggle, problems, children }: {
  icon: ReactNode
  title: string
  summary: string
  state?: MethodState
  /** Has edits that are not saved yet. */
  modified?: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
  enabled?: boolean
  onToggle?: (enabled: boolean) => void
  problems?: string[]
  children: ReactNode
}) {
  const panel = useId()
  return (
    <section className={cn('rounded-lg border bg-card transition-shadow', open && 'shadow-elevation-2', problems?.length ? 'border-destructive/50' : undefined)}>
      <div className="flex items-center gap-3 p-3">
        <button type="button" aria-expanded={open} aria-controls={panel} onClick={() => onOpenChange(!open)}
          className="flex min-w-0 flex-1 items-center gap-3 rounded-md text-left focus-ring">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border bg-background [&_svg]:size-4.5">{icon}</span>
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="text-sm font-semibold">{title}</span>
              {state && <StateBadge state={state} />}
              {modified && <span className="text-[11px] font-medium text-warning">Unsaved</span>}
            </span>
            <span className="mt-0.5 block truncate text-xs text-muted-foreground">{summary}</span>
          </span>
        </button>
        {onToggle && <Switch checked={!!enabled} onClick={() => onToggle(!enabled)} label={`${title} sign-in`} />}
        <button type="button" tabIndex={-1} aria-hidden="true" onClick={() => onOpenChange(!open)} className="shrink-0 rounded p-1 text-muted-foreground hover:text-foreground">
          <ChevronDown className={cn('h-4 w-4 transition-transform', open && 'rotate-180')} />
        </button>
      </div>
      {open && (
        <div id={panel} className="space-y-5 border-t p-4">
          {problems && problems.length > 0 && (
            <Callout tone="error">{problems.map((problem) => <p key={problem}>{problem}</p>)}</Callout>
          )}
          {children}
        </div>
      )}
    </section>
  )
}

/**
 * A secret the server never sends back. `value` is what a save will do:
 * undefined keeps the stored secret, a string replaces it, null removes it.
 */
export function SecretInput({ stored, value, onChange, disabled, placeholder }: {
  stored: boolean
  value: string | null | undefined
  onChange: (value: string | null | undefined) => void
  disabled?: boolean
  placeholder?: string
}) {
  const [replacing, setReplacing] = useState(false)
  const [visible, setVisible] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => { if (replacing) input.current?.focus() }, [replacing])

  if (value === null) {
    return (
      <div className="flex h-(--input-height) items-center justify-between gap-2 rounded-(--input-radius) border border-dashed border-destructive/50 px-3 text-xs">
        <span className="text-destructive">Removed when you save</span>
        <button type="button" className="font-medium underline-offset-2 hover:underline" disabled={disabled} onClick={() => onChange(undefined)}>Undo</button>
      </div>
    )
  }

  if (stored && value === undefined && !replacing) {
    return (
      <div className="flex h-(--input-height) items-center justify-between gap-2 rounded-(--input-radius) border border-input bg-muted/40 px-3 text-xs">
        <span className="flex min-w-0 items-center gap-2 text-muted-foreground">
          <span aria-hidden="true" className="tracking-widest">••••••••</span>
          <span className="truncate">Stored on the server</span>
        </span>
        <span className="flex shrink-0 items-center gap-3 font-medium">
          <button type="button" className="underline-offset-2 hover:underline" disabled={disabled} onClick={() => setReplacing(true)}>Replace</button>
          <button type="button" className="text-destructive underline-offset-2 hover:underline" disabled={disabled} onClick={() => onChange(null)}>Remove</button>
        </span>
      </div>
    )
  }

  return (
    <div className="flex items-center gap-2">
      <div className="relative min-w-0 flex-1">
        <Input ref={input} className="pr-9 font-mono text-sm" type={visible ? 'text' : 'password'} autoComplete="new-password" spellCheck={false}
          value={value ?? ''} disabled={disabled} placeholder={placeholder}
          onChange={(e) => onChange(e.target.value === '' ? undefined : e.target.value)} />
        <button type="button" aria-label={visible ? 'Hide' : 'Show'} title={visible ? 'Hide' : 'Show'} onClick={() => setVisible((v) => !v)}
          className="absolute inset-y-0 right-0 flex w-9 items-center justify-center text-muted-foreground hover:text-foreground">
          {visible ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
        </button>
      </div>
      {stored && (
        <button type="button" className="shrink-0 text-xs font-medium underline-offset-2 hover:underline" disabled={disabled}
          onClick={() => { onChange(undefined); setReplacing(false) }}>Keep stored</button>
      )}
    </div>
  )
}

/** A list of short values (domains, origins) edited as removable chips. */
export function TagInput({ value, onChange, placeholder, label, disabled, normalize = (item) => item, valid = () => true }: {
  value: string[]; onChange: (value: string[]) => void; placeholder?: string; label: string; disabled?: boolean
  /** How an entry is stored, applied as it is added. */
  normalize?: (item: string) => string
  /** An entry that fails this is kept and marked, so it can be read and removed. */
  valid?: (item: string) => boolean
}) {
  const [text, setText] = useState('')
  const add = (raw: string) => {
    const items = raw.split(/[\s,;]+/).map((item) => normalize(item.trim())).filter(Boolean)
    if (items.length) onChange([...new Set([...value, ...items])])
    setText('')
  }
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if ((event.key === 'Enter' || event.key === ',' || event.key === ' ') && text.trim()) { event.preventDefault(); add(text) }
    else if (event.key === 'Enter') event.preventDefault()
    else if (event.key === 'Backspace' && !text && value.length) onChange(value.slice(0, -1))
  }
  return (
    <div className={cn('flex min-h-(--input-height) flex-wrap items-center gap-1.5 rounded-(--input-radius) border-(length:--input-border-width) border-input px-2 py-1 shadow-elevation-1 focus-within:border-ring', disabled && 'opacity-50')}>
      {value.map((item) => (
        <span key={item} title={valid(item) ? undefined : 'Not valid'}
          className={cn('inline-flex items-center gap-1 rounded py-0.5 pl-1.5 pr-0.5 font-mono text-xs', valid(item) ? 'bg-muted' : 'bg-destructive/10 text-destructive ring-1 ring-destructive/40')}>
          {item}
          <button type="button" aria-label={`Remove ${item}`} disabled={disabled} onClick={() => onChange(value.filter((v) => v !== item))}
            className="rounded p-0.5 text-muted-foreground hover:bg-background hover:text-foreground">
            <X className="h-3 w-3" />
          </button>
        </span>
      ))}
      <input aria-label={label} className="min-w-[8rem] flex-1 bg-transparent py-0.5 text-sm outline-none placeholder:text-muted-foreground" value={text} disabled={disabled}
        placeholder={value.length ? '' : placeholder}
        onChange={(e) => (/[,;\s]/.test(e.target.value) ? add(e.target.value) : setText(e.target.value))}
        onKeyDown={onKeyDown} onBlur={() => text.trim() && add(text)} />
    </div>
  )
}

/** A value to paste somewhere else, with a button that copies it. */
export function CopyValue({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      clearTimeout(timer.current)
      timer.current = setTimeout(() => setCopied(false), 2000)
    } catch { /* no clipboard access: the value is selectable */ }
  }
  return (
    <div className="flex items-stretch gap-2">
      <code aria-label={label} className="flex min-w-0 flex-1 select-all items-center overflow-x-auto whitespace-nowrap rounded-(--input-radius) border border-input bg-muted/40 px-3 py-1.5 font-mono text-xs">{value}</code>
      <Button type="button" size="sm" variant="outline" className="h-auto shrink-0" onClick={() => void copy()}>
        {copied ? <CheckIcon className="text-success" /> : <Copy />}
        {copied ? 'Copied' : 'Copy'}
      </Button>
    </div>
  )
}

export function NewUserDefaults({ value, onChange, disabled }: { value: { defaultUserType: AuthUserType; defaultStatus: AuthUserStatus }; onChange: (v: { defaultUserType?: AuthUserType; defaultStatus?: AuthUserStatus }) => void; disabled?: boolean }) {
  return (
    <div className="space-y-2">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="New accounts are">
          <select className={selectClass} value={value.defaultUserType} disabled={disabled} onChange={(e) => onChange({ defaultUserType: e.target.value as AuthUserType })}>
            <option value="user">Users</option>
            <option value="admin">Admins</option>
          </select>
        </Field>
        <Field label="Initial status">
          <select className={selectClass} value={value.defaultStatus} disabled={disabled} onChange={(e) => onChange({ defaultStatus: e.target.value as AuthUserStatus })}>
            <option value="active">Active: can sign in right away</option>
            <option value="pending">Pending: an admin activates them</option>
            <option value="inactive">Inactive</option>
          </select>
        </Field>
      </div>
      {value.defaultUserType === 'admin' && (
        <p className="flex items-start gap-1.5 text-xs text-destructive">
          <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          Everyone who can sign in through this method becomes a server admin on first sign-in.
        </p>
      )}
    </div>
  )
}
