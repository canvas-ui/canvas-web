import { ChevronLeft, ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { Step } from './use-step-controls'

// The side arrows of useStepControls: shown while the mouse moves, hidden on
// touch devices.
const ARROW = 'canvas-no-drag absolute top-1/2 z-10 -translate-y-1/2 rounded-full bg-foreground/10 p-3 text-foreground backdrop-blur-sm transition-opacity duration-300 hover:bg-foreground/20 focus-visible:opacity-100 [@media(hover:none)]:hidden'

export function StepArrows({ hasPrev, hasNext, onStep, visible }: {
  hasPrev: boolean
  hasNext: boolean
  onStep: (step: Step) => void
  visible: boolean
}) {
  return <>
    {hasPrev && (
      <button type="button" onClick={(e) => { e.stopPropagation(); onStep(-1) }}
        className={cn(ARROW, 'left-3', !visible && 'opacity-0')} title="Previous (←)" aria-label="Previous">
        <ChevronLeft className="h-6 w-6" />
      </button>
    )}
    {hasNext && (
      <button type="button" onClick={(e) => { e.stopPropagation(); onStep(1) }}
        className={cn(ARROW, 'right-3', !visible && 'opacity-0')} title="Next (→)" aria-label="Next">
        <ChevronRight className="h-6 w-6" />
      </button>
    )}
  </>
}
