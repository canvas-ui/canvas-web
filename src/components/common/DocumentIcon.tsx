import { emailSender } from '@/lib/email-sender'
import { useEmailFavicons } from '@/lib/email-favicons'
import { EMAIL_SCHEMA } from '@/components/renderers/types'
import { usePublicShareCode } from '@/components/renderers/public-share'
import { useState } from 'react'
import { cn } from '@/lib/utils'
import type { Document } from '@/types/workspace'
import { getDocumentIconSpec } from './document-icon-spec'

interface DocumentIconProps {
  document: Pick<Document, 'schema' | 'metadata'> & { data?: Document['data'] }
  /** Glyph size (tailwind h-/w- value), default 4 (1rem). */
  size?: 3.5 | 4 | 5 | 10
  /** Wrap the glyph in a soft colored chip (list rows). */
  chip?: boolean
  className?: string
}

const SIZE_CLASS: Record<NonNullable<DocumentIconProps['size']>, string> = {
  3.5: 'h-3.5 w-3.5',
  4: 'h-4 w-4',
  5: 'h-5 w-5',
  10: 'h-10 w-10',
}

// Favicon candidates for a tab document: the URL the browser extension stored
// (tab.favIconUrl), then the site's conventional /favicon.ico. Both load as
// plain <img> straight from the client (CSP already allows https: images —
// same path LinkCardRenderer uses), so the server is never involved.
function faviconCandidates(data?: Document['data']): string[] {
  const out: string[] = []
  const stored = typeof data?.favIconUrl === 'string' ? data.favIconUrl : ''
  if (/^https?:\/\//i.test(stored)) out.push(stored)
  const url = typeof data?.url === 'string' ? data.url : ''
  try {
    const origin = new URL(url).origin
    if (/^https?:/i.test(origin)) {
      const guess = `${origin}/favicon.ico`
      if (!out.includes(guess)) out.push(guess)
    }
  } catch { /* not a parseable URL — glyph fallback */ }
  return out
}

export function DocumentIcon({ document, size = 4, chip = false, className }: DocumentIconProps) {
  const spec = getDocumentIconSpec(document)
  const isTab = document.schema === 'data/schema/tab'
  const candidates = isTab ? faviconCandidates(document.data) : []
  // Walk the candidate list on load errors; past the end = default glyph.
  const [candidateIdx, setCandidateIdx] = useState(0)
  const faviconUrl = candidates[candidateIdx] ?? null

  if (document.schema === EMAIL_SCHEMA) {
    return <SenderAvatar from={document.data?.from} size={size} chip={chip} className={className} />
  }

  const glyph = faviconUrl ? (
    <img
      src={faviconUrl}
      alt=""
      loading="lazy"
      onError={() => setCandidateIdx((i) => i + 1)}
      className={cn(SIZE_CLASS[size], 'rounded-xs object-contain', !chip && 'shrink-0', !chip && className)}
    />
  ) : (
    <spec.Icon className={cn(SIZE_CLASS[size], spec.color, !chip && 'shrink-0', !chip && className)} />
  )
  if (!chip) return glyph
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-md',
        size >= 10 ? 'p-3' : 'p-1',
        spec.chip,
        className,
      )}
    >
      {glyph}
    </span>
  )
}

const colors = ['bg-teal-500/15 text-teal-700 dark:text-teal-300', 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300',
  'bg-rose-500/15 text-rose-700 dark:text-rose-300', 'bg-amber-500/15 text-amber-800 dark:text-amber-300']

function SenderAvatar({ from, size = 4, chip, className }: Omit<DocumentIconProps, 'document'> & { from: unknown }) {
  const { address, label, initials, domain } = emailSender(from)
  const enabled = useEmailFavicons()
  const share = usePublicShareCode()
  const [failed, setFailed] = useState<string | null>(null)
  const hash = Array.from(address || label).reduce((n, c) => (31 * n + c.charCodeAt(0)) >>> 0, 0)
  return (
    <span aria-hidden="true" className={cn('inline-flex shrink-0 items-center justify-center rounded-full font-semibold',
      chip ? size === 10 ? 'size-16 text-lg' : 'size-9 text-xs' : [SIZE_CLASS[size], 'text-[9px]'],
      colors[hash % colors.length], className)}>
      {enabled && !share && domain && failed !== domain ? (
        <img key={domain} src={`https://icons.duckduckgo.com/ip3/${domain}.ico`} loading="lazy"
          referrerPolicy="no-referrer" alt="" className="size-full rounded-full bg-white object-contain p-[18%]"
          onError={() => setFailed(domain)} />
      ) : initials}
    </span>
  )
}
