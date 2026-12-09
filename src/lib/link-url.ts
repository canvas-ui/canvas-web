/** The http(s) link a document points at (`data.url`, else `data.uri`), null when none. */
export function linkUrlOf(doc: { data?: Record<string, unknown> | null }): string | null {
  const url = [doc.data?.url, doc.data?.uri].find((value): value is string => typeof value === 'string' && value.trim() !== '')
  return url && /^https?:\/\//i.test(url.trim()) ? url.trim() : null
}
