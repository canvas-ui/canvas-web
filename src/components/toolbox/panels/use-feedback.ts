import { useEffect, useRef, useState } from 'react'
import { API_URL } from '@/config/api'
import { api } from '@/lib/api'
import { loadLayoutMode } from '@/lib/layout-mode'

const endpoint = `${API_URL}/feedback`
type Kind = 'bug' | 'feature'
type Issue = { number: number; url: string }
type Draft = { kind: Kind; title: string; description: string }
const empty: Draft = { kind: 'bug', title: '', description: '' }

// Keep drafts in memory while switching tabs or closing the Toolbox.
export function useFeedback(active: boolean) {
  const [draft, setDraft] = useState(empty)
  const [details, setDetails] = useState(false)
  const [repository, setRepository] = useState<string | null>()
  const [preview, setPreview] = useState<Draft | null>(null)
  const [sending, setSending] = useState(false)
  const [issue, setIssue] = useState<Issue | null>(null)
  const [error, setError] = useState('')
  const pending = useRef(false)
  useEffect(() => {
    if (!active) return
    let cancelled = false
    api.get<{ repository: string | null }>(endpoint, { quiet: true }).then(result => {
      if (!cancelled) setRepository(result.repository)
    }).catch(() => {
      if (!cancelled) setRepository(null)
    })
    return () => { cancelled = true }
  }, [active])

  function review() {
    const description = draft.description.trim()
    if (!description) return
    const title = draft.title.trim() || Array.from(description.split(/\r?\n/)[0]).slice(0, 60).join('')
    const extra = details ? `\n\nCanvas Web ${__APP_VERSION__} · ${loadLayoutMode()} layout` : ''
    setPreview({ kind: draft.kind, title, description: description + extra })
    setError('')
  }

  async function submit() {
    if (!repository || !preview || pending.current) return
    pending.current = true
    setSending(true)
    setError('')
    try {
      setIssue(await api.post<Issue>(endpoint, preview, { quiet: true }))
      setDraft(empty)
      setDetails(false)
      setPreview(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not submit feedback.')
    } finally {
      pending.current = false
      setSending(false)
    }
  }

  return { draft, setDraft, details, setDetails, repository, preview, review, submit, sending, issue, error,
    edit: () => { setPreview(null); setIssue(null); setError('') } }
}
