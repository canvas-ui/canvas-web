import type { ComponentType } from 'react'
import { getLocationFilename } from '@/lib/document-display'
import type { Document } from '@/types/workspace'
import {
  classifyMime, youTubeVideoId,
  NOTE_SCHEMA, EMAIL_SCHEMA, FILE_SCHEMA, DRAWING_SCHEMA, LINK_SCHEMA, TAB_SCHEMA, TODO_SCHEMA, EVENT_SCHEMA, IDENTITY_SCHEMA,
  type RendererProps,
} from './types'
import { ImageRenderer, AudioRenderer, VideoRenderer, PdfRenderer } from './media'
import { PlaintextRenderer, MarkdownRenderer } from './text'
import { YouTubeEmbed } from './YouTubeEmbed'
import { UrlPdfRenderer } from './UrlPdfRenderer'
import { isPdfUrl } from './pdf-url'
import { LinkCardRenderer } from './LinkCardRenderer'
import { TodoRenderer } from './TodoRenderer'
import { EventRenderer } from './EventRenderer'
import { EmailRenderer } from './EmailRenderer'
import { HtmlRenderer } from './HtmlRenderer'
import { MessageRenderer } from './MessageRenderer'
import { IdentityRenderer } from './IdentityRenderer'
import { BinaryFallback } from './BinaryFallback'

// Central schema+mime → renderer mapping (replaces the ad-hoc if-chains that
// used to live in DocumentSideCard / file-preview). Renderers are
// self-fetching (RendererProps), so they are equally usable from the object
// properties card, toolbox panels and canvas widgets.
export function resolveRenderer(document: Document): ComponentType<RendererProps> | null {
  const schema = document.schema
  if (schema === NOTE_SCHEMA) return MarkdownRenderer
  // A drawing's rendered preview IS its stored blob — image pipeline applies.
  if (schema === DRAWING_SCHEMA) return ImageRenderer
  if (schema === TODO_SCHEMA) return TodoRenderer
  if (schema === EVENT_SCHEMA) return EventRenderer
  if (schema === EMAIL_SCHEMA) return EmailRenderer
  if (schema === 'data/schema/message') return MessageRenderer
  // Subtypes (`data/schema/identity/person`) render the same way — the leaf
  // is the schema id, which the renderer shows as a badge.
  if (schema === IDENTITY_SCHEMA || schema.startsWith(`${IDENTITY_SCHEMA}/`)) return IdentityRenderer
  if (schema === TAB_SCHEMA || schema === LINK_SCHEMA) {
    const url = String(document.data?.url ?? document.data?.uri ?? '')
    if (youTubeVideoId(url)) return YouTubeEmbed
    if (isPdfUrl(url)) return UrlPdfRenderer
    return LinkCardRenderer
  }
  if (schema !== FILE_SCHEMA) return null

  const mime = String(document.metadata?.contentType || '')
  switch (classifyMime(mime, getLocationFilename(document))) {
    case 'image': return ImageRenderer
    case 'audio': return AudioRenderer
    case 'video': return VideoRenderer
    case 'pdf': return PdfRenderer
    case 'html': return HtmlRenderer
    case 'markdown': return MarkdownRenderer
    case 'text': return PlaintextRenderer
    default: return BinaryFallback
  }
}

export function hasRenderer(document: Document): boolean {
  return resolveRenderer(document) != null
}
