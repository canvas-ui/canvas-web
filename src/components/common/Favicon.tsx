import { useEffect, useRef, useState, type ReactNode } from 'react'
import { API_URL } from '@/config/api'
import { cacheableIcon } from '@/lib/favicon'
import { usePublicShareCode } from '@/components/renderers/public-share'

const pending = new Map<string, Promise<Blob>>()

function getIcon(src: string, token: string) {
  const active = pending.get(src)
  if (active) return active
  const result = fetch(`${API_URL}/proxy/favicon?url=${encodeURIComponent(src)}`, {
    headers: { Authorization: `Bearer ${token}` },
  }).then(response => {
    if (!response.ok || !response.headers.get('content-type')?.startsWith('image/')) throw new Error('No icon')
    return response.blob()
  }).finally(() => pending.delete(src))
  pending.set(src, result)
  return result
}

interface Props {
  sources: string[]
  className: string
  fill?: boolean
  children: ReactNode
}

export function Favicon(props: Props) {
  return <IconCandidates key={JSON.stringify(props.sources)} {...props} />
}

function IconCandidates({ sources, children, className, fill }: Props) {
  const share = usePublicShareCode()
  const ref = useRef<HTMLSpanElement>(null)
  const [index, setIndex] = useState(0)
  const [loaded, setLoaded] = useState<{ src: string; url: string } | null>(null)
  const src = sources[index]

  useEffect(() => {
    const host = ref.current
    if (!src || !host) return
    let disposed = false
    let objectUrl: string | undefined
    const load = async () => {
      if (disposed) return
      const token = !share && localStorage.getItem('authToken')
      // Public shares and custom browser icons (SVG, signed URLs, intranet)
      // stay on the browser's image path and never enter the hub cache.
      if (!token || !cacheableIcon(src)) {
        setLoaded({ src, url: src })
        return
      }
      try {
        const blob = await getIcon(src, token)
        if (disposed) return
        objectUrl = URL.createObjectURL(blob)
        setLoaded({ src, url: objectUrl })
      } catch {
        if (!disposed) setIndex(index + 1)
      }
    }
    const observer = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(entries => {
      if (entries.some(e => e.isIntersecting)) {
        observer?.disconnect()
        void load()
      }
    }, { rootMargin: '100px' })
    if (observer) observer.observe(host)
    else void load()
    return () => {
      disposed = true
      observer?.disconnect()
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [src, share, index])

  if (!src) return children
  return (
    <span ref={ref} className={fill ? 'inline-flex size-full items-center justify-center' : 'inline-flex shrink-0'}>
      {loaded?.src === src
        ? <img src={loaded.url} referrerPolicy="no-referrer" alt="" className={className} onError={() => setIndex(index + 1)} />
        : children}
    </span>
  )
}
