import { useEffect, useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { SourceLink } from '@/components/common/source-link'
import { LEGAL_UPDATED, PrivacyContent, TermsContent, type LegalContext } from '@/content/legal'
import { useServerSource } from '@/hooks/useServerSource'
import { PRIVACY_PATH, TERMS_PATH } from '@/lib/legal-pages'
import { getAuthConfig } from '@/services/auth'

// The privacy policy and terms of service of this server. They are public:
// the sign-up page links to them, and Google and Meta ask for their URLs
// before an OAuth client may be used by everyone.

/** Who runs this server, once the server has answered (or failed to). */
function useLegalContext(): LegalContext | null {
  const [context, setContext] = useState<LegalContext | null>(null)
  useEffect(() => {
    let alive = true
    void getAuthConfig().then((config) => {
      if (alive) setContext({ operatorName: config.operator?.name ?? '', operatorEmail: config.operator?.email ?? '', host: window.location.host })
    })
    return () => { alive = false }
  }, [])
  return context
}

function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  const { pathname, hash } = useLocation()
  const ready = children !== null
  // The page renders after a request, so the browser's own jump to #anchor
  // has already missed its target.
  useEffect(() => {
    if (ready && hash) document.getElementById(hash.slice(1))?.scrollIntoView()
  }, [ready, hash])
  useEffect(() => {
    const previous = document.title
    document.title = `${title} | Canvas`
    return () => { document.title = previous }
  }, [title])

  return (
    <div className="h-viewport overflow-y-auto bg-background text-foreground">
      <header className="border-b">
        <div className="mx-auto flex w-full max-w-2xl items-center justify-between gap-4 px-4 py-3">
          <Link to="/" aria-label="Canvas home" className="flex items-center">
            <img src="/images/canvas-wordmark-dark.svg" alt="" className="h-5 w-auto dark:hidden" />
            <img src="/images/canvas-wordmark-light.svg" alt="" className="hidden h-5 w-auto dark:block" />
          </Link>
          <nav className="flex items-center gap-4 text-sm text-muted-foreground" aria-label="Legal">
            {[[PRIVACY_PATH, 'Privacy'], [TERMS_PATH, 'Terms']].map(([to, label]) => (
              <Link key={to} to={to} aria-current={pathname === to ? 'page' : undefined}
                className="hover:text-foreground aria-[current=page]:font-medium aria-[current=page]:text-foreground">
                {label}
              </Link>
            ))}
          </nav>
        </div>
      </header>
      <main className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 py-10">
        <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
        {ready ? (
          <>
            <div className="flex flex-col gap-4 text-sm leading-relaxed [&_a]:underline [&_a]:underline-offset-4 [&_h2]:mt-4 [&_h2]:scroll-mt-4 [&_h2]:text-lg [&_h2]:font-semibold [&_li]:ml-5 [&_ol]:flex [&_ol]:list-decimal [&_ol]:flex-col [&_ol]:gap-2 [&_ul]:flex [&_ul]:list-disc [&_ul]:flex-col [&_ul]:gap-1.5">
              {children}
            </div>
            <p className="text-sm text-muted-foreground">Last updated {LEGAL_UPDATED}</p>
          </>
        ) : (
          <div className="space-y-3" aria-busy="true" aria-label={`Loading ${title.toLowerCase()}`}>
            {[0, 1, 2].map((row) => <div key={row} className="h-16 animate-pulse rounded-md bg-muted/40" />)}
          </div>
        )}
        <SourceLink className="border-t pt-6" />
      </main>
    </div>
  )
}

export function PrivacyPage() {
  const context = useLegalContext()
  return <LegalPage title="Privacy Policy">{context && <PrivacyContent {...context} />}</LegalPage>
}

export function TermsPage() {
  const context = useLegalContext()
  const source = useServerSource()
  return <LegalPage title="Terms of Service">{context && <TermsContent {...context} sourceUrl={source?.sourceUrl ?? null} />}</LegalPage>
}
