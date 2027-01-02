import { useState } from 'react'
import { Bug, CheckCircle2, Copy, ExternalLink, Lightbulb } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { useFeedback } from './use-feedback'

const kinds = [
  { id: 'bug', label: 'Report a bug', icon: Bug },
  { id: 'feature', label: 'Request a feature', icon: Lightbulb },
] as const

export function FeedbackPanel({ feedback }: { feedback: ReturnType<typeof useFeedback> }) {
  const { draft, setDraft, preview, repository, issue, sending } = feedback
  const [copyStatus, setCopyStatus] = useState('')
  const bug = draft.kind === 'bug'
  const title = preview && `[${bug ? 'Bug' : 'Feature'}] ${preview.title}`
  return <section aria-label="Feedback" className="min-h-0 flex-1 overflow-y-auto p-4 text-sm">
    <h2 className="mb-4 text-base font-semibold">Feedback</h2>
    {issue ? <div className="space-y-4">
      <p role="status" className="flex items-center gap-2"><CheckCircle2 className="size-4" />Feedback submitted</p>
      <a href={issue.url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 underline">
        GitHub issue #{issue.number} <ExternalLink className="size-3.5" />
      </a>
      <Button variant="outline" onClick={feedback.edit}>Send more feedback</Button>
    </div> : preview ? <div className="space-y-4">
      <p className="text-muted-foreground">Review your GitHub issue before sending. Remove any private information.</p>
      <article className="space-y-3 rounded-md border p-3 [overflow-wrap:anywhere]">
        <h3 className="font-semibold">{title}</h3>
        <p className="whitespace-pre-wrap">{preview.description}</p>
      </article>
      <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{repository
        ? `Visible to everyone with access to ${repository}.`
        : repository === null ? 'GitHub submission is unavailable. You can copy the report.' : 'Checking the destination…'}</p>
      {feedback.error && <p role="alert" className="text-destructive">{feedback.error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" disabled={sending} onClick={feedback.edit}>Edit</Button>
        <Button variant="ghost" aria-label="Copy report" title="Copy report" onClick={async () => {
          try { await navigator.clipboard.writeText(`${title}\n\n${preview.description}`); setCopyStatus('Report copied') }
          catch { setCopyStatus('Could not copy. Select the text to copy it manually.') }
        }}><Copy className="size-4" /></Button>
        <Button className="ml-auto" disabled={!repository || sending} onClick={feedback.submit}>{sending ? 'Sending…' : 'Send to GitHub'}</Button>
      </div>
      <p role="status" className="text-xs text-muted-foreground">{copyStatus}</p>
    </div> : <form className="space-y-4" onSubmit={event => { event.preventDefault(); setCopyStatus(''); feedback.review() }}>
      <div role="group" aria-label="Feedback type" className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
        {kinds.map(({ id, label, icon: Icon }) => <button key={id} type="button" aria-pressed={draft.kind === id}
          onClick={() => setDraft({ ...draft, kind: id })}
          className="flex min-h-11 items-center justify-center gap-1.5 rounded-md px-1 text-xs font-medium text-muted-foreground aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-sm">
          <Icon className="size-4 shrink-0" />{label}
        </button>)}
      </div>
      <label className="block space-y-1.5">
        <span className="font-medium">Title <span className="font-normal text-muted-foreground">(optional)</span></span>
        <Input maxLength={120} value={draft.title} placeholder="Defaults to the first line" onChange={event => setDraft({ ...draft, title: event.target.value })} />
      </label>
      <label className="block space-y-1.5">
        <span className="font-medium">{bug ? 'What went wrong?' : 'What would you like to do?'}</span>
        <textarea required maxLength={4800} rows={6} value={draft.description} onChange={event => setDraft({ ...draft, description: event.target.value })}
          placeholder={bug ? 'What did you do, and what did you expect to happen?' : 'Describe your idea and how it would help you.'}
          className="block w-full resize-y rounded-md border border-input bg-background p-3 text-sm focus-visible:outline-ring" />
      </label>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={feedback.details}
        onChange={event => feedback.setDetails(event.target.checked)} />Include app version and layout</label>
      <Button className="w-full" disabled={!draft.description.trim()}>Review feedback</Button>
    </form>}
  </section>
}
