import { emailSender } from '@/lib/email-sender'
import { useEmailFavicons } from '@/lib/email-favicons'
import { EMAIL_SCHEMA, LINK_SCHEMA, TAB_SCHEMA } from '@/components/renderers/types'
import { usePublicShareCode } from '@/components/renderers/public-share'
import { Favicon } from './Favicon'
import { siteIcons } from '@/lib/favicon'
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

export function DocumentIcon({ document, size = 4, chip = false, className }: DocumentIconProps) {
  const spec = getDocumentIconSpec(document)
  if (document.schema === EMAIL_SCHEMA) {
    return <SenderAvatar from={document.data?.from} size={size} chip={chip} className={className} />
  }

  const fallback = <spec.Icon className={cn(SIZE_CLASS[size], spec.color, !chip && 'shrink-0', !chip && className)} />
  const glyph = document.schema === TAB_SCHEMA || document.schema === LINK_SCHEMA ? (
    <Favicon sources={siteIcons(document.data)}
      className={cn(SIZE_CLASS[size], 'rounded-xs object-contain', !chip && 'shrink-0', !chip && className)}>
      {fallback}
    </Favicon>
  ) : fallback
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
  const hash = Array.from(address || label).reduce((n, c) => (31 * n + c.charCodeAt(0)) >>> 0, 0)
  return (
    <span aria-hidden="true" className={cn('inline-flex shrink-0 items-center justify-center rounded-full font-semibold',
      chip ? size === 10 ? 'size-16 text-lg' : 'size-9 text-xs' : [SIZE_CLASS[size], 'text-[9px]'],
      colors[hash % colors.length], className)}>
      {enabled && !share && domain ? (
        <Favicon fill sources={[`https://icons.duckduckgo.com/ip3/${domain}.ico`]}
          className="size-full rounded-full bg-white object-contain p-[18%]">
          {initials}
        </Favicon>
      ) : initials}
    </span>
  )
}
