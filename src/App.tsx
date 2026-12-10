import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { useEffect, lazy, Suspense } from 'react'

// The experimental content-centric shell (src/next/) — lazily mounted so the
// management UI's bundle is unaffected. This is its ONLY entry point.
const NextShell = lazy(() => import('./next/NextShell'))
import LoginPage from './pages/auth/login'
import RegisterPage from './pages/auth/register'
import SocialCallbackPage from './pages/auth/social-callback'
import { PrivacyPage, TermsPage } from './pages/legal'
import { PRIVACY_PATH, TERMS_PATH } from './lib/legal-pages'
import { ProtectedRoute } from './components/auth/protected-route'
import { PublicRoute } from './components/auth/public-route'
import PublicCanvasPage from './pages/pub/canvas'
import { UpdateBanner } from './components/common/update-banner'
import { RememberLastScreen } from './components/shell/RememberLastScreen'
import { AppShell } from './components/shell/AppShell'
import { shellRoutes } from './routes/shell-routes'
import { ToastContainer } from './components/ui/toast-container'
import { useToast } from './components/ui/use-toast'
import { NotificationsProvider } from './components/notifications/notifications-context'
import { CanvasPinsProvider } from './components/home/pins-context'
import { startServerConnectionMonitor } from '@/lib/server-connection'
import { setGlobalErrorHandler } from './lib/error-handler'
import { ThemeProvider } from './theme'
import { ToolboxWindowApp } from './components/toolbox/ToolboxWindowApp'
import { isToolboxWindow } from './components/toolbox/toolbox-window-link'

function AppContent() {
  const { showToast } = useToast()

  useEffect(() => {
    // Set up global error handler for API errors
    setGlobalErrorHandler((error: Error, context?: string) => {
      showToast({
        title: 'Error',
        description: context ? `${error.message} (${context})` : error.message,
        variant: 'destructive'
      })
    })

  }, [showToast])

  useEffect(() => startServerConnectionMonitor(), [])

  // A toolbox window (opened from the toolbox header) is the toolbox alone.
  if (isToolboxWindow()) return <ToolboxWindowApp />

  return (
    <BrowserRouter>
      <RememberLastScreen />
      <UpdateBanner />
      <Routes>
        {/* Authentication routes */}
        <Route path="/login" element={<PublicRoute><LoginPage /></PublicRoute>} />
        <Route path="/register" element={<PublicRoute><RegisterPage /></PublicRoute>} />
        {/* Not a PublicRoute: it finishes a sign-in whatever session the browser already holds. */}
        <Route path="/auth/:provider/callback" element={<SocialCallbackPage />} />
        <Route path={PRIVACY_PATH} element={<PrivacyPage />} />
        <Route path={TERMS_PATH} element={<TermsPage />} />
        <Route path="/pub/c/:code" element={<PublicCanvasPage />} />

        {/* /next — the experimental content-centric shell. Chrome-free; auth required (it talks to the same API). */}
        <Route path="/next/*" element={<ProtectedRoute><Suspense fallback={null}><NextShell /></Suspense></ProtectedRoute>} />

        {/* Dashboard layout for authenticated routes */}
        <Route path="/" element={<ProtectedRoute><NotificationsProvider><CanvasPinsProvider><AppShell /></CanvasPinsProvider></NotificationsProvider></ProtectedRoute>}>
          {shellRoutes}
        </Route>

        {/* Catch-all redirect to home */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  )
}

function App() {
  return (
    // ThemeProvider is outermost: it owns the data-* attributes on <html> that
    // every other component's styling resolves against, including toasts and
    // dialogs that portal outside the router.
    <ThemeProvider>
      <ToastContainer>
        <AppContent />
      </ToastContainer>
    </ThemeProvider>
  )
}

export default App
