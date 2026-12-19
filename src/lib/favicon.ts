function webUrl(value: unknown): URL | null {
  if (typeof value !== 'string') return null
  try {
    const url = new URL(value)
    return /^https?:$/.test(url.protocol) && !url.username && !url.password ? url : null
  } catch { return null }
}

// Never forward a page path, search terms or fragment to the icon cache.
export function siteIcons(data?: Record<string, unknown>): string[] {
  const page = webUrl(data?.url) ?? webUrl(data?.uri)
  if (!page) return []
  const saved = webUrl(data?.favIconUrl)
  const root = new URL('/favicon.ico', page)
  root.protocol = 'https:'
  const sources = saved ? [saved.href] : []
  if (cacheableIcon(root.href) && saved?.href !== root.href) sources.push(root.href)
  return sources
}

export function cacheableIcon(src: string) {
  const url = new URL(src)
  return url.protocol === 'https:' && !url.username && !url.password && !url.port && !url.search && !url.hash &&
    /\.(ico|png|jpe?g|gif|webp)$/i.test(url.pathname) &&
    url.hostname.includes('.') && !/(?:\.local|\.internal|\.localhost|\.lan|\.home|\.\d+)$/.test(url.hostname)
}
