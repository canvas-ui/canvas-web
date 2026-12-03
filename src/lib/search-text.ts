// Case and accent folding for client-side filters, the same folding the server
// applies to full-text search (canvas-synapsd src/utils/search-text.js):
// "nakup" finds "Nákup", whether the name is stored composed or decomposed (NFD,
// as macOS writes file names).

// Latin letters with no Unicode decomposition, so stripping marks leaves them as is.
const UNDECOMPOSED_LETTERS: Record<string, string> = { 'ł': 'l', 'ø': 'o', 'đ': 'd', 'ð': 'd', 'ħ': 'h', 'ŧ': 't', 'ß': 'ss', 'æ': 'ae', 'œ': 'oe', 'þ': 'th', 'ı': 'i' }

export function foldSearchText(text: string): string {
  return String(text).toLowerCase().normalize('NFKD').replace(/\p{M}+/gu, '')
    .replace(/[łøđðħŧßæœþı]/g, c => UNDECOMPOSED_LETTERS[c])
}

/**
 * True when every word of the query occurs in one of the fields, ignoring case
 * and accents. An empty query matches everything.
 */
export function matchesSearch(query: string, ...fields: Array<string | null | undefined>): boolean {
  const words = foldSearchText(query).split(/\s+/).filter(Boolean)
  if (!words.length) return true
  const haystack = foldSearchText(fields.filter(Boolean).join('\n'))
  return words.every(word => haystack.includes(word))
}

/**
 * Find the query in text, ignoring case and accents.
 * @returns [start, end) in the original text, or null
 */
export function findFolded(text: string, query: string): [number, number] | null {
  const needle = foldSearchText(query.trim())
  if (!needle) return null
  let folded = ''
  const starts: number[] = []
  const ends: number[] = []
  let i = 0
  for (const ch of text) {
    const part = foldSearchText(ch)
    // A combining mark (decomposed input) belongs to the letter before it.
    if (part === '' && ends.length) ends[ends.length - 1] = i + ch.length
    for (let k = 0; k < part.length; k++) {
      starts.push(i)
      ends.push(i + ch.length)
    }
    folded += part
    i += ch.length
  }
  const at = folded.indexOf(needle)
  return at === -1 ? null : [starts[at], ends[at + needle.length - 1]]
}
