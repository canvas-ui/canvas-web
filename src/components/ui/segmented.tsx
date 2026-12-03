import { cn } from '@/lib/utils'

/** A small set of exclusive choices shown side by side. */
export function Segmented<T extends string>({ value, options, onChange, className }: {
  value: T
  options: Array<{ value: T; label: string }>
  onChange: (value: T) => void
  className?: string
}) {
  return (
    <div className={cn('inline-flex h-10 max-w-full overflow-x-auto rounded-md border bg-background p-1', className)}>
      {options.map((option) => (
        <button
          key={option.value} type="button" aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
          className={cn('whitespace-nowrap rounded px-3 text-sm transition-colors', value === option.value ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}
