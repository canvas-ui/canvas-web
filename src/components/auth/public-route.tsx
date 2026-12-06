import { Navigate } from 'react-router-dom'
import { hasPlausibleSession } from '@/services/auth'

// The sign-in and sign-up pages: someone who is signed in goes to the app.
// The stored credential is judged without the server, because an authenticated
// request from a signed-out page makes the API layer navigate to /login, which
// would take every other public page with it. ProtectedRoute verifies the
// credential once the app loads.
export function PublicRoute({ children }: { children: React.ReactNode }) {
  return hasPlausibleSession() ? <Navigate to="/workspaces" replace /> : <>{children}</>
}
