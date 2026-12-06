import * as React from "react"
import { useNavigate, useParams, useSearchParams } from "react-router-dom"
import { Button } from "@/components/ui/button"
import { AuthLayout } from "@/components/auth/auth-layout"
import { completeSocialLogin, safeNextPath } from "@/services/auth"
import { SOCIAL_LABELS, isSocialProvider } from "@/lib/social-login"

// Landing page of "Continue with Google / Facebook": the server redirects
// here with a one-time ?code (swapped for a JWT over XHR) or an ?error to
// show, and optionally ?next, the same-origin page to return to.
export default function SocialCallbackPage() {
  const navigate = useNavigate()
  const { provider } = useParams()
  const [params] = useSearchParams()
  const known = isSocialProvider(provider)
  const label = known ? SOCIAL_LABELS[provider] : 'Provider'
  const [error, setError] = React.useState<string | null>(known ? params.get('error') : 'This sign-in link is not valid.')
  const started = React.useRef(false)

  React.useEffect(() => {
    const code = params.get('code')
    if (!known || !code || started.current) return
    started.current = true
    // `next` is set when a server page started the sign-in (the MCP consent
    // page); it is not an app route, so it is a full navigation.
    const next = safeNextPath(params.get('next'))
    completeSocialLogin(provider, code)
      .then(() => next ? window.location.replace(next) : navigate('/home', { replace: true }))
      .catch((err) => setError(err instanceof Error ? err.message : `${label} sign-in failed`))
  }, [params, navigate, known, provider, label])

  const failed = error ?? (params.get('code') ? null : 'This sign-in link is incomplete. Start again from the sign-in page.')

  return (
    <AuthLayout>
      <div className="flex flex-col space-y-4 text-center">
        {failed ? (
          <>
            <h1 className="text-2xl font-semibold tracking-tight">{label} sign-in failed</h1>
            <p role="alert" className="text-sm text-destructive">{failed}</p>
            <Button type="button" variant="outline" onClick={() => navigate('/login', { replace: true })}>Back to sign in</Button>
          </>
        ) : (
          <>
            <h1 className="text-2xl font-semibold tracking-tight">Signing you in…</h1>
            <p className="text-sm text-muted-foreground">Completing {label} sign-in.</p>
          </>
        )}
      </div>
    </AuthLayout>
  )
}
