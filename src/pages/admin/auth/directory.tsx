import { useState } from 'react'
import { Loader2, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { testImapDomain, testLdapServer, type AuthTestResult } from '@/services/auth-config'
import { ldapEntry, type ImapRow, type LdapRow } from './draft'
import { Check, Field, SecretInput, TestResult } from './parts'

// One LDAP server and one IMAP mail domain, each with a test that runs against
// the settings as edited, before anything is saved.

export function LdapServerCard({ row, index, onChange, onRemove }: { row: LdapRow; index: number; onChange: (patch: Partial<LdapRow>) => void; onRemove: () => void }) {
  const [testEmail, setTestEmail] = useState('')
  const [testing, setTesting] = useState(false)
  const [result, setResult] = useState<AuthTestResult | null>(null)

  const runTest = async () => {
    setTesting(true)
    setResult(null)
    try {
      setResult(await testLdapServer(row.originalName ?? row.name, ldapEntry(row), testEmail.trim() || undefined))
    } catch (err) {
      setResult({ ok: false, message: err instanceof Error ? err.message : 'Test failed' })
    } finally {
      setTesting(false)
    }
  }

  return (
    <div className="space-y-3 rounded-md border bg-background p-3">
      <div className="flex items-center gap-2">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-muted text-[11px] font-medium text-muted-foreground" title="Servers are tried in this order">{index + 1}</span>
        <Input className="max-w-[14rem] font-mono text-sm" value={row.name} onChange={(e) => onChange({ name: e.target.value })} placeholder="primary" aria-label="Server name" />
        <div className="flex-1" />
        <Button type="button" size="sm" variant="ghost" onClick={onRemove} aria-label={`Remove server ${row.name}`} title="Remove server">
          <Trash2 />
        </Button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Server URL" hint="ldap:// or ldaps://host:port">
          <Input className="font-mono text-sm" value={row.url} onChange={(e) => onChange({ url: e.target.value })} placeholder="ldaps://dc1.example.com:636" />
        </Field>
        <Field label="Search base">
          <Input className="font-mono text-sm" value={row.searchBase} onChange={(e) => onChange({ searchBase: e.target.value })} placeholder="ou=users,dc=example,dc=com" />
        </Field>
        <Field label="Bind DN" hint="Service account used to look users up. Empty: anonymous search.">
          <Input className="font-mono text-sm" value={row.bindDN} onChange={(e) => onChange({ bindDN: e.target.value })} placeholder="cn=canvas,ou=services,dc=example,dc=com" />
        </Field>
        <Field label="Bind password">
          <SecretInput stored={row.bindPasswordSet} value={row.bindPassword} onChange={(bindPassword) => onChange({ bindPassword })} />
        </Field>
        <Field label="User search filter" hint={<><span className="font-mono">{'{{email}}'}</span> is replaced by the address typed at sign-in.</>}>
          <Input className="font-mono text-sm" value={row.searchFilter} onChange={(e) => onChange({ searchFilter: e.target.value })} />
        </Field>
        <Field label="Group attribute" hint="Group memberships drive team workspace sharing.">
          <Input className="font-mono text-sm" value={row.groupAttribute} onChange={(e) => onChange({ groupAttribute: e.target.value })} placeholder="memberOf" />
        </Field>
        <Field label="Attributes to read" hint="Comma-separated." className="sm:col-span-2">
          <Input
            className="font-mono text-sm"
            value={row.attributes.join(', ')}
            onChange={(e) => onChange({ attributes: e.target.value.split(',').map((a) => a.trim()).filter(Boolean) })}
          />
        </Field>
      </div>
      <Check
        checked={row.tls}
        onChange={(tls) => onChange({ tls })}
        label="Accept self-signed certificates"
        hint="Skips certificate verification for ldaps://. Only for directories with a private CA."
      />
      <div className="flex flex-wrap items-end gap-2 border-t pt-3">
        <Field label="Test with a user (optional)" className="min-w-[14rem] flex-1">
          <Input className="text-sm" type="email" value={testEmail} onChange={(e) => setTestEmail(e.target.value)} placeholder="someone@example.com" />
        </Field>
        <Button type="button" size="sm" variant="outline" onClick={runTest} disabled={testing}>
          {testing && <Loader2 className="animate-spin" />}
          Test connection
        </Button>
        <p className="w-full text-xs text-muted-foreground">Binds with the settings above, unsaved edits included. With an e-mail address it also looks that user up.</p>
      </div>
      <TestResult result={result} />
    </div>
  )
}

export function ImapDomainCard({ row, onChange, onRemove }: { row: ImapRow; onChange: (patch: Partial<ImapRow>) => void; onRemove: () => void }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [testing, setTesting] = useState(false)
  const [result, setResult] = useState<AuthTestResult | null>(null)

  const runTest = async () => {
    setTesting(true)
    setResult(null)
    try {
      const { id: _id, domain: _domain, ...domain } = row
      setResult(await testImapDomain(domain, email.trim(), password))
    } catch (err) {
      setResult({ ok: false, message: err instanceof Error ? err.message : 'Test failed' })
    } finally {
      setTesting(false)
      setPassword('')
    }
  }

  return (
    <div className="space-y-3 rounded-md border bg-background p-3">
      <div className="flex items-center gap-2">
        <span className="shrink-0 text-sm text-muted-foreground">@</span>
        <Input className="max-w-[16rem] font-mono text-sm" value={row.domain} onChange={(e) => onChange({ domain: e.target.value })} placeholder="example.com" aria-label="E-mail domain" />
        <div className="flex-1" />
        <Button type="button" size="sm" variant="ghost" onClick={onRemove} aria-label={`Remove domain ${row.domain}`} title="Remove domain">
          <Trash2 />
        </Button>
      </div>
      <div className="grid gap-3 sm:grid-cols-[1fr_6rem_1fr]">
        <Field label="IMAP host">
          <Input className="font-mono text-sm" value={row.host} onChange={(e) => onChange({ host: e.target.value })} placeholder="imap.example.com" />
        </Field>
        <Field label="Port">
          <Input className="text-sm" type="number" min={1} max={65535} value={row.port} onChange={(e) => onChange({ port: Number(e.target.value) })} />
        </Field>
        <Field label="Label on the sign-in form" hint="Optional.">
          <Input className="text-sm" value={row.name} onChange={(e) => onChange({ name: e.target.value })} placeholder="Example Mail" />
        </Field>
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <Check checked={row.secure} onChange={(secure) => onChange({ secure, ...(secure ? { startTLS: false } : {}) })} label="TLS from the start" hint="Usually port 993." />
        <Check checked={row.startTLS} disabled={row.secure} onChange={(startTLS) => onChange({ startTLS })} label="Require STARTTLS" hint="Plain port 143 upgraded to TLS." />
        <Check checked={row.requireAppPassword} onChange={(requireAppPassword) => onChange({ requireAppPassword })} label="Needs an app password" hint="Shown as a hint on the sign-in form." />
      </div>
      <div className="flex flex-wrap items-end gap-2 border-t pt-3">
        <Field label="Test sign-in" className="min-w-[12rem] flex-1">
          <Input className="text-sm" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder={`someone@${row.domain || 'example.com'}`} />
        </Field>
        <Field label="Password" className="min-w-[10rem] flex-1">
          <Input className="text-sm" type="password" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <Button type="button" size="sm" variant="outline" onClick={runTest} disabled={testing || !email || !password}>
          {testing && <Loader2 className="animate-spin" />}
          Test
        </Button>
        <p className="w-full text-xs text-muted-foreground">A real IMAP login with these credentials, logged straight out. Nothing is stored.</p>
      </div>
      <TestResult result={result} />
    </div>
  )
}
