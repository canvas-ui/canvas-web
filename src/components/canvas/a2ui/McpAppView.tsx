import { useEffect, useRef, useState } from 'react'
import { AppBridge, PostMessageTransport } from '@modelcontextprotocol/ext-apps/app-bridge'
import { useDocumentBlobUrl } from '@/components/renderers/useDocumentBlobUrl'
import { useSurfaceCanvas } from './surface-canvas'

// Self-contained MCP Apps only. No account credentials, tool forwarding,
// same-origin access, external resources or navigation of the parent.
const policy = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; base-uri 'none'; form-action 'none'">`
const maxLength = 2_000_000

export default function McpAppView({ id, input }: { id: number; input: Record<string, unknown> }) {
  const { workspaceId } = useSurfaceCanvas()
  const { text, mime, loading, error } = useDocumentBlobUrl(workspaceId, id, {
    mode: 'text',
    maxTextLength: maxLength + 1,
  })
  if (loading) return <p>Loading app…</p>
  if (error || !text || text.length > maxLength || !/^text\/html(?:;|$)/i.test(mime || ''))
    return <p role="alert">{error || 'Expected a self-contained HTML app under 2 million characters.'}</p>
  return <AppFrame html={text} input={input} />
}

function AppFrame({ html, input }: { html: string; input: Record<string, unknown> }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const [connected, setConnected] = useState<AppBridge>()
  const [error, setError] = useState(false)
  useEffect(() => {
    const element = frame.current!
    const view = element.contentWindow!
    const bridge = new AppBridge(null, { name: 'Canvas', version: __APP_VERSION__ }, {})
    let active = true
    bridge.oninitialized = () => {
      if (active) setConnected(bridge)
    }
    bridge
      .connect(new PostMessageTransport(view, view))
      .then(() => {
        if (active) element.srcdoc = policy + html
      })
      .catch(() => {
        if (active) setError(true)
      })
    return () => {
      active = false
      void bridge.close()
    }
  }, [html])
  useEffect(() => {
    if (connected) void connected.sendToolInput({ arguments: input }).catch(() => setError(true))
  }, [connected, input])
  return (
    <>
      {error && <p role="alert">Could not connect to the app.</p>}
      <iframe
        ref={frame}
        title="MCP app"
        sandbox="allow-scripts"
        referrerPolicy="no-referrer"
        className="h-80 w-full rounded border"
      />
    </>
  )
}
