import { createContext } from 'react'
import type { Document } from '@/types/workspace'

// What the card or dialog showing a document offers the renderer inside it,
// including through a portal.

/** Maximize / restore the host. */
export const DocumentMaximizeContext = createContext<{ maximized: boolean; toggle: () => void } | null>(null)

/** Show another document in place of this one (previous / next picture). */
export const DocumentStepContext = createContext<((document: Document) => void) | null>(null)
