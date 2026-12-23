export function InactiveDivider() {
  return (
    <div role="separator" aria-label="Inactive" className="flex items-center gap-2 px-2 py-2 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
      Inactive
      <span className="h-px flex-1 bg-border" />
    </div>
  )
}
