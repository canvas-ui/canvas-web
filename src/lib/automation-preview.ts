import type { HookRule, RulePreview } from '../services/hooks'
import { describeEnd, endOfSelector } from './placement.ts'

export const YOUTUBE_HOSTS = 'youtube.com | youtu.be'
export const DOWNLOAD_FILTERS = {
  auto: { label: 'All linked content', regex: '^https?://' },
  video: { label: 'YouTube videos', regex: '^https?://(?:[\\w-]+\\.)*(?:youtu\\.be/|youtube\\.com/(?:watch\\?(?:[^#]*&)?v=|(?:shorts|embed|live|v)/))[\\w-]{11}(?:[?&#/]|$)' },
  images: { label: 'Image links', regex: '^https?://[^?#]+\\.(?:png|jpe?g|gif|webp|avif|svg|tiff?|bmp|heic)(?:[?#]|$)' },
  documents: { label: 'Document links', regex: '^https?://[^?#]+\\.(?:pdf|docx?|xlsx?|pptx?|odt|ods|txt|rtf|csv|epub)(?:[?#]|$)' },
  page: { label: 'Offline web pages', regex: '^https?://' },
}
export type DownloadFilter = keyof typeof DOWNLOAD_FILTERS

export function websiteFilter(input: string): string[] {
  return input.split(/[,|\s]+/).filter(Boolean).map(value => {
    try {
      const url = new URL(value.includes('://') ? value : 'https://' + value)
      if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.pathname !== '/' || url.search || url.hash || url.port) throw new Error()
      return url.hostname.toLowerCase().replace(/^www\./, '')
    } catch { throw new Error('Enter website names such as example.com, without a page path.') }
  })
}

export const folderLabel = (path: string) => describeEnd(endOfSelector(path))

export function downloadSummary(rule: HookRule, sample?: RulePreview['results'][number]) {
  const action = rule.then[0]
  const source = [rule.when.path ?? rule.when.pathExact ?? ''].flat().map(String)[0]
  const root = endOfSelector(source)
  const folder = sample?.folders.map(endOfSelector).find(place => place.where === root.where &&
    (place.path === root.path || place.path.startsWith(root.path.replace(/\/$/, '') + '/')))
  const rel = action.recursive ? folder ? folder.path.slice(root.path.length).replace(/^\//, '') : '〈subfolder〉' : ''
  const storage = [action.to || 'workspace:home', action.folder, rel].filter(Boolean).join('/')
  const filed = action.insert ? [action.insert].flat().map(path => folderLabel(String(path))) : sample?.folders.map(folderLabel)
  return { storage, filing: filed?.join(', ') || (sample ? 'No virtual folder' : 'Same folders as the link') }
}

export function previewSelection(page: RulePreview, choice: 'none' | 'one' | 'all', selected: number) {
  if (page.futureOnly || page.issues.some(issue => issue.blocking)) return []
  return page.results.filter(item => choice === 'all' || (choice === 'one' && item.docId === selected)).map(item => item.docId)
}
