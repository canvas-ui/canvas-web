import { whatsappMarkdown } from '@/lib/whatsapp-markdown'
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { useToastHelpers } from '@/hooks/useToastHelpers'
import { LazyMarkdownEditor } from '@/components/common/lazy-editor'
import { PickDocumentsCard } from '@/components/menu/shared/PickDocumentsCard'
import { getWorkspaceDocument } from '@/services/workspace'
import { FILE_SCHEMA, getDocumentDisplayInfo, getLocationFilename } from '@/lib/document-display'
import { messageAccounts, messageReplyTarget, sendMessage, messageSendStatus, type ComposeMode, type MessageAccount, type MessageSend, type MessageReceipt, type ReplyTarget } from '@/services/messages'

// Reply and Reply all share one draft (the checkbox flips between them); a
// forward is a different message to different people, so it drafts apart.
function draftKey(workspace: string, replyId?: number, forward = false) {
  let hash = 2166136261
  try { for (const c of localStorage.getItem('authToken') || '') hash = Math.imul(hash ^ c.charCodeAt(0), 16777619) } catch { /* unavailable storage */ }
  return `canvas:message-draft:${hash >>> 0}:${workspace}:${replyId || 'new'}${forward ? ':fwd' : ''}`
}

const MAX_FILES = 8
type Attached = { documentId: number; name: string }

const TITLES: Record<ComposeMode, string> = { reply: 'Reply', replyAll: 'Reply all', forward: 'Forward' }

export function MessageComposer({ workspaceId, replyToDocumentId, mode = 'reply', preparedReply, originalSubject, initialAccount, files, testEmail = false, embedded = false, wide = false, onClose }: {
  workspaceId: string
  /** File documents of the workspace sent as attachments of a new message. */
  files?: Array<{ documentId: number; name: string }>
  initialAccount?: { driver: MessageAccount['driver']; address: string }
  testEmail?: boolean
  replyToDocumentId?: number
  /** Only meaningful with replyToDocumentId. Reply/Reply all/Forward apply to email; chats only reply. */
  mode?: ComposeMode
  /** The original's subject, for the Re:/Fwd: placeholder. */
  originalSubject?: string
  /** Canvas-suggested text is editable plain text, isolated from the regular reply draft. */
  preparedReply?: string
  /** Hosted by a surface that has its own title bar and frame (the add panel). */
  embedded?: boolean
  /** Full editor: subject and body on the left at full height, addressing and pictures on the right. */
  wide?: boolean
  onClose: () => void
}) {
  const forward = !!replyToDocumentId && mode === 'forward'
  const key = preparedReply !== undefined ? draftKey(workspaceId, replyToDocumentId) + ':prepared' : testEmail ? `${draftKey(workspaceId)}:smtp-test:${initialAccount?.address}`
    : files ? `${draftKey(workspaceId)}:send:${initialAccount?.driver}:${initialAccount?.address}:${files.map((file) => file.documentId).join(',')}`
      : draftKey(workspaceId, replyToDocumentId, forward)
  const fresh = (): MessageSend => ({ requestId: crypto.randomUUID(), text: testEmail ? 'This is a test email sent from Canvas to check the SMTP configuration.' : preparedReply ?? '', replyToDocumentId,
    ...initialAccount, ...(testEmail ? { subject: 'Canvas SMTP test' } : {}),
    ...(forward ? { forward: true } : replyToDocumentId ? { replyAll: mode === 'replyAll', quote: true } : {}) })
  const [draft, setDraft] = useState<MessageSend>(() => {
    try {
      const saved = localStorage.getItem(key)
      if (saved) {
        const parsed = JSON.parse(saved)
        const restored: MessageSend = parsed.draft || parsed
        // The button that opened the composer decides Reply vs Reply all.
        if (forward || !replyToDocumentId || parsed.attempted) return restored
        const replyAll = mode === 'replyAll'
        return { ...restored, replyAll,
          ...(!!restored.replyAll !== replyAll ? { to: undefined, cc: undefined } : {}),
        }
      }
    } catch { /* storage may be unavailable */ }
    return fresh()
  })
  // The files to send; the draft's own `files` is filled from this on send.
  const [attached, setAttached] = useState<Attached[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key) || '{}').attached
      if (Array.isArray(saved)) return saved
    } catch { /* storage may be unavailable */ }
    return files || []
  })
  const [picking, setPicking] = useState(false)
  const [addingFiles, setAddingFiles] = useState(false)
  const hasFiles = attached.length > 0
  const [replyTarget, setReplyTarget] = useState<ReplyTarget | null>(null)
  const [accounts, setAccounts] = useState<MessageAccount[]>([])
  const [online, setOnline] = useState(navigator.onLine)
  useEffect(() => {
    const update = () => setOnline(navigator.onLine)
    window.addEventListener('online', update); window.addEventListener('offline', update)
    return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update) }
  }, [])
  const readingPictures = useRef(false)
  const [picturesBusy, setPicturesBusy] = useState(false)
  const [busy, setBusy] = useState(false)
  const [attempted, setAttempted] = useState(() => { try { return JSON.parse(localStorage.getItem(key) || '{}').attempted === true } catch { return false } })
  const [error, setError] = useState('')
  const [receipt, setReceipt] = useState<MessageReceipt | null>(null)
  const { showSuccessToast } = useToastHelpers()
  useEffect(() => {
    let active = true
    Promise.all([messageAccounts(workspaceId), replyToDocumentId ? messageReplyTarget(workspaceId, replyToDocumentId) : Promise.resolve(null)])
      .then(([list, target]) => {
        if (!active) return
        if (preparedReply !== undefined && target?.driver !== 'imap') {
          setError('This document has no email reply account.')
          return
        }
        setReplyTarget(target)
        setAccounts(list.filter((a) => a.canSend && (!target || (a.driver === target.driver && a.address === target.address))))
        if (replyToDocumentId && !target) setError('This message has no supported reply account.')
        if (target) setDraft((d) => {
          const recipients = d.replyAll ? target.allRecipients : target.recipients
          return { ...d, driver: target.driver, address: target.address,
            ...(!forward && recipients && !attempted ? {
              to: d.to?.some((value) => value.trim()) ? d.to : recipients.to,
              cc: d.cc?.some((value) => value.trim()) ? d.cc : recipients.cc,
            } : {}),
          }
        })
      }).catch((e) => { if (active) setError(e.message) })
    return () => { active = false }
  }, [workspaceId, replyToDocumentId, forward, attempted, preparedReply])
  useEffect(() => { try { if (receipt?.status === 'accepted') localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify({ draft, attempted, ...(files ? { attached } : {}) })) } catch { /* keep the in-memory draft */ } }, [key, draft, attempted, receipt, attached, files])
  const account = accounts.find((a) => a.driver === draft.driver && a.address === draft.address)
  const isEmail = account?.driver === 'imap'
  const isWhatsApp = account?.driver === 'whatsapp'
  const hasPictures = !!draft.images?.length
  const hasText = !!draft.text.trim()
  const patch = (next: Partial<MessageSend>) => setDraft((d) => ({ ...d, ...next }))
  const send = async () => {
    setBusy(true); setError(''); setAttempted(true)
    // An empty editor's '<p></p>' is not a body; chats take plain text and no
    // email-only options (undefined drops out of the JSON).
    const message: MessageSend = { ...draft, files: hasFiles ? attached.map(({ documentId }) => ({ documentId })) : undefined }
    const body: MessageSend = isEmail
      ? (hasText ? message : { ...message, html: undefined })
      : { ...message, text: isWhatsApp ? whatsappMarkdown(draft.text) : draft.text, html: undefined, quote: undefined, forward: undefined }
    try {
      const result = attempted
        ? await messageSendStatus(workspaceId, draft.requestId).catch((e) => {
          if (e.statusCode === 404) return sendMessage(workspaceId, body)
          throw e
        })
        : await sendMessage(workspaceId, body)
      setReceipt(result)
      if (result.status === 'accepted') {
        try { localStorage.removeItem(key) } catch { /* unavailable storage */ }
        window.dispatchEvent(new CustomEvent('workspace:documents:refresh', { detail: { workspaceName: workspaceId } }))
        // A clean send needs no further attention; anything to read keeps the composer open.
        if (!result.warnings?.length && !result.rejected?.length) {
          showSuccessToast(result.sentFolder ? `Message sent. A copy is in ${result.sentFolder}.` : 'Message sent.')
          onClose()
        }
      }
    } catch (e) {
      const failure = e as Error & { statusCode?: number }
      setError(failure.message)
      if (!attempted && failure.statusCode && failure.statusCode >= 400 && failure.statusCode < 500 && failure.statusCode !== 409) setAttempted(false)
    } finally { setBusy(false) }
  }
  const addPictures = async (files: File[]) => {
    if (locked || readingPictures.current) return
    const pictures = files.filter((file) => ['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type))
    if (!pictures.length) return
    if ((draft.images?.length || 0) + pictures.length > (isWhatsApp ? 1 : 8)) { setError(isWhatsApp ? 'One picture per WhatsApp reply.' : 'Up to 8 pictures per email.'); return }
    const existingBytes = (draft.images || []).reduce((total, image) => total + image.base64.length * 3 / 4, 0)
    if (existingBytes + pictures.reduce((total, file) => total + file.size, 0) > 8 * 1024 * 1024) { setError('Pictures must total at most 8 MB.'); return }
    readingPictures.current = true; setPicturesBusy(true)
    try {
      const images = await Promise.all(pictures.map((file) => new Promise<{ name: string; mimeType: string; base64: string }>((resolve, reject) => {
        const reader = new FileReader()
        reader.onerror = () => reject(new Error('Could not read picture'))
        reader.onload = () => resolve({ name: file.name, mimeType: file.type, base64: String(reader.result).split(',')[1] })
        reader.readAsDataURL(file)
      })))
      setDraft((previous) => ({ ...previous, images: [...(previous.images || []), ...images] }))
      setError('')
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not read picture') } finally { readingPictures.current = false; setPicturesBusy(false) }
  }
  const replyRecipients = draft.replyAll ? replyTarget?.allRecipients : replyTarget?.recipients
  const locked = busy || attempted || picturesBusy
  const title = testEmail ? 'Send test email' : files ? (attached.length > 1 ? `Send ${attached.length} files` : 'Send file') : replyToDocumentId ? (forward ? TITLES.forward : TITLES[draft.replyAll ? 'replyAll' : 'reply']) : 'New message'
  const addFiles = async (documentIds: number[]) => {
    const wanted = documentIds.filter((id) => !attached.some((file) => file.documentId === id))
    setAddingFiles(true); setError('')
    try {
      const documents = await Promise.all(wanted.map((id) => getWorkspaceDocument(workspaceId, id)))
      const added = documents.filter((doc) => doc.schema === FILE_SCHEMA).map((doc) => ({ documentId: doc.id, name: getLocationFilename(doc) || getDocumentDisplayInfo(doc).title }))
      const room = MAX_FILES - attached.length
      setAttached((previous) => [...previous, ...added.slice(0, room)])
      const notes = [
        ...(added.length < documents.length ? ['Only files can be attached; notes, links and other documents were left out.'] : []),
        ...(added.length > room ? [`Up to ${MAX_FILES} files per message; the rest were left out.`] : []),
      ]
      if (notes.length) setError(notes.join(' '))
      setPicking(false)
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not add the files') } finally { setAddingFiles(false) }
  }
  const subjectPlaceholder = replyToDocumentId && originalSubject
    ? `${forward ? 'Fwd' : 'Re'}: ${originalSubject.replace(forward ? /^(fwd?|fw):\s*/i : /^re:\s*/i, '')}`
    : ''
  // One element tree for both layouts, so switching keeps the draft's editor
  // state: addressing, body and pictures stack in the narrow form and become
  // a body column with a details column beside it in the wide one.
  const addressing = <div className={cn('space-y-3', wide && 'md:col-start-2 md:row-start-1')}>
    <label className="block text-xs">Send from
      <select aria-label="Sending account" className="w-full rounded border bg-background p-2" value={account ? `${account.driver}:${account.address}` : ''} disabled={locked || !!replyToDocumentId || !!initialAccount} onChange={(e) => {
        const a = accounts.find((a) => `${a.driver}:${a.address}` === e.target.value)
        if (a) patch({ driver: a.driver, address: a.address, to: [], cc: [], bcc: [], subject: undefined, target: undefined, images: undefined, replyAll: false })
      }}><option value="">Select an enabled sending account</option>{accounts.map((a) => <option key={`${a.driver}:${a.address}`} value={`${a.driver}:${a.address}`}>{a.driver} · {a.from || a.address}</option>)}</select>
    </label>
    {testEmail && <p className="text-xs text-muted-foreground">Uses the saved SMTP settings. Enter a recipient you control, then click Send. This sends a real email; provider acceptance does not guarantee inbox delivery.</p>}
    {!accounts.length && <p className="text-xs text-muted-foreground">Enable sending in the account’s workspace settings. Your draft stays on this device.</p>}
    {isEmail ? <>
      <label className="block text-xs">To {replyToDocumentId && !forward ? '(leave blank to reply to the sender)' : ''}<Input aria-label="To" disabled={locked} value={draft.to?.join(', ') || ''} onChange={(e) => patch({ to: [e.target.value] })} /></label>
      {replyToDocumentId && !forward && !draft.to?.some((s) => s.trim()) && replyRecipients && <p className="text-xs text-muted-foreground">Reply to: {replyRecipients.to.join(', ')}{replyRecipients.cc.length ? ` · Cc: ${replyRecipients.cc.join(', ')}` : ''}</p>}
      {(['cc', 'bcc'] as const).map((field) => <label key={field} className="block text-xs">{field === 'cc' ? 'Cc' : 'Bcc'}<Input aria-label={field === 'cc' ? 'Cc' : 'Bcc'} disabled={locked} value={draft[field]?.join(', ') || ''} onChange={(e) => patch({ [field]: [e.target.value] })} /></label>)}
    </> : !replyToDocumentId && <label className="block text-xs">Conversation (configured channel name or ID)<Input aria-label="Conversation" disabled={locked} value={draft.target || ''} onChange={(e) => patch({ target: e.target.value })} /></label>}
  </div>
  const editorHost = cn(wide && 'md:min-h-0 md:flex-1')
  const body = <div className={cn('flex min-w-0 flex-col gap-3', wide && 'md:col-start-1 md:row-span-2 md:row-start-1 md:min-h-0')}>
    {isEmail ? <>
      {/* Blank keeps the server's Re:/Fwd: subject. */}
      <label className="block text-xs">Subject<Input aria-label="Subject" disabled={locked} value={draft.subject || ''} placeholder={subjectPlaceholder} onChange={(e) => patch({ subject: e.target.value || undefined })} /></label>
      {replyToDocumentId && !forward && <div className="flex flex-wrap gap-4 text-xs">
        <label className="flex gap-2"><input type="checkbox" disabled={locked} checked={draft.replyAll || false} onChange={(e) => {
          const recipients = e.target.checked ? replyTarget?.allRecipients : replyTarget?.recipients
          patch({ replyAll: e.target.checked, ...(recipients ? { to: recipients.to, cc: recipients.cc } : {}) })
        }} />Reply all</label>
        <label className="flex gap-2"><input type="checkbox" disabled={locked} checked={draft.quote || false} onChange={(e) => patch({ quote: e.target.checked })} />Quote original message</label>
      </div>}
      {forward && <p className="text-xs text-muted-foreground">The original message and its attachments are included below your note.</p>}
      {preparedReply !== undefined
        ? <textarea aria-label="Reply body" className="w-full rounded border bg-background p-2 text-base" rows={6} maxLength={32000} disabled={locked} value={draft.text} onChange={event => patch({ text: event.target.value })} />
        : <div className={editorHost}><LazyMarkdownEditor format="html" editable={!locked} value={draft.html || ''} placeholder={forward ? 'Add a note (optional)…' : 'Write a message…'} fill={wide}
        onChange={(html, text) => patch({ html, text: text.slice(0, 32000) })} /></div>}
    </> : isWhatsApp
      ? <div className={editorHost}><LazyMarkdownEditor format="markdown" editable={!locked} value={draft.text} placeholder="Write a message…" fill={wide} onChange={(text) => patch({ text: text.slice(0, 32000) })} /></div>
      : <textarea aria-label="Message text" className={cn('w-full rounded border bg-background p-2 text-sm', wide && 'md:min-h-0 md:flex-1 md:resize-none')} rows={5} maxLength={32000} disabled={locked} value={draft.text} onChange={(e) => patch({ text: e.target.value })} placeholder="Write a message…" />}
  </div>
  // WhatsApp carries one file or one picture per message.
  const pictures = (isEmail || (isWhatsApp && !hasFiles)) && <div className={cn('space-y-2', wide && 'md:col-start-2 md:row-start-2 md:overflow-y-auto')}>
    <label className="block text-xs">Paste a picture into the reply, or attach one<input aria-label="Attach pictures" className="block" type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple={!isWhatsApp} disabled={locked} onChange={(event) => { void addPictures(Array.from(event.target.files || [])); event.target.value = '' }} /></label>
    {draft.images?.map((image, index) => <div key={index} className="flex items-center gap-2"><img className="h-20 w-20 rounded object-contain" src={`data:${image.mimeType};base64,${image.base64}`} alt={image.name} /><span className="text-xs">{image.name}</span><Button size="sm" variant="ghost" disabled={locked} onClick={() => patch({ images: draft.images?.filter((_, position) => position !== index) })}>Remove picture</Button></div>)}
    {isWhatsApp && <p className="text-xs text-muted-foreground">Bold, italic, strikethrough and code are supported. Your reply becomes the picture caption.</p>}
  </div>
  return <section onPasteCapture={(event) => {
    if (!(isEmail || isWhatsApp)) return
    const files = Array.from(event.clipboardData.files)
    if (files.some((file) => file.type.startsWith('image/'))) { event.preventDefault(); event.stopPropagation(); void addPictures(files) }
  }} className={cn('flex flex-col gap-3', embedded ? 'p-4' : 'max-h-[70dvh] overflow-y-auto rounded-md border bg-card p-3', wide && 'md:h-full md:min-h-0 md:p-6')} aria-label={replyToDocumentId ? `${title} to message` : files ? title : 'New message'}>
    {picking && <PickDocumentsCard sizeClassName="h-[55dvh] w-full" fixedWorkspaceName={workspaceId} saving={addingFiles} onConfirm={addFiles} onClose={() => setPicking(false)} />}
    <div className={picking ? 'hidden' : 'contents'}>
    {!embedded && <div className="flex justify-between items-center"><strong className="text-sm">{title}</strong><Button size="sm" variant="ghost" onClick={onClose}>Close</Button></div>}
    <div className={cn('flex flex-col gap-3', wide && 'md:grid md:min-h-0 md:flex-1 md:grid-cols-[minmax(0,1fr)_18rem] md:grid-rows-[auto_minmax(0,1fr)] md:gap-x-6')}>
      {addressing}
      {files && <div className={cn('text-xs', wide && 'md:col-start-2')}>
        <p className="text-muted-foreground">{attached.length === 1 ? 'Attachment' : 'Attachments'}</p>
        <ul aria-label="Attachments">{attached.map((file) => <li key={file.documentId} className="flex items-center gap-2">
          <span className="min-w-0 truncate" title={file.name}>{file.name}</span>
          <Button size="sm" variant="ghost" disabled={locked} aria-label={`Remove ${file.name}`} onClick={() => setAttached((previous) => previous.filter((other) => other.documentId !== file.documentId))}>Remove</Button>
        </li>)}</ul>
        {!isWhatsApp && attached.length < MAX_FILES && <Button size="sm" variant="outline" disabled={locked} onClick={() => setPicking(true)}>Add files…</Button>}
      </div>}
      {body}
      {pictures}
    </div>
    <div className={cn('space-y-2', wide && 'md:border-t md:pt-4')}>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {receipt && <p role="status" className="text-sm">{receipt.status === 'accepted' ? `Message sent.${receipt.sentFolder ? ` A copy is in ${receipt.sentFolder}.` : ''}` : receipt.message} {receipt.warnings?.join(' ')} {receipt.rejected?.length ? `Not accepted for: ${receipt.rejected.join(', ')}` : ''}</p>}
      <div className={cn('flex flex-wrap gap-2', wide && 'md:justify-end')}>
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => {
          if (!window.confirm(attempted ? 'This message may already have been sent. Discard this draft only after checking the conversation.' : 'Discard this draft?')) return
          setDraft({ ...fresh(), driver: draft.driver, address: draft.address }); setAttached(files || []); setAttempted(false); setReceipt(null); setError('')
        }}>Discard draft</Button>
        {receipt?.status === 'accepted' && <Button size="sm" onClick={onClose}>Close</Button>}
        {receipt?.status !== 'accepted' && <Button size="sm" disabled={busy || picturesBusy || (!attempted && (!account || (!hasText && !hasPictures && !hasFiles && !(isEmail && forward)) || (forward && !draft.to?.some((s) => s.trim())))) || !online} onClick={() => void send()}>{busy ? 'Sending…' : attempted ? 'Check send status' : 'Send'}</Button>}
      </div>
      {attempted && receipt?.status !== 'accepted' && <p className="text-xs text-muted-foreground">Do not start another send until you have checked the conversation. The same request will not be delivered twice by Canvas.</p>}
    </div>
    </div>
  </section>
}
