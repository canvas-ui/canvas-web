import { createContext } from 'react'

// A second sheet lives on the desk alongside the navigation and content sheet.
export const SplitHost = createContext<HTMLDivElement | null>(null)
