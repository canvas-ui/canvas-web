export function emailSender(from: unknown) {
  const value = Array.isArray(from) ? from[0] : from
  const party = value as { name?: unknown; address?: unknown } | null
  const raw = typeof value === 'string' ? value.trim() : ''
  const match = raw.match(/^(.*?)\s*<([^<>]+)>$/)
  const address = String(match?.[2] ?? (raw || party?.address || '')).trim()
  const name = String(match?.[1] ?? party?.name ?? '').trim().replace(/^"(.*)"$/, '$1')
  const label = name || address || 'Unknown sender'
  const domain = address.match(/^[^\s@<>]+@([a-z0-9.-]+)$/i)?.[1].toLowerCase()
  const publicDomain = domain && domain.length <= 253 &&
    /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain) &&
    !/\.(local|internal|localhost|test|invalid|example|home|lan)$/.test(domain)
  const words = label.split('@')[0].split(/\s+/)
  const initials = [words[0], ...(words.length > 1 ? [words[words.length - 1]] : [])]
    .map(word => Array.from(word)[0]).join('').toUpperCase()
  return { label, address, initials: initials || '?', domain: publicDomain ? domain : null }
}
