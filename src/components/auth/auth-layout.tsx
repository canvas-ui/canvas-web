import * as React from "react"
import { Card } from "@/components/ui/card"
import { Link } from "react-router-dom"
import { version } from "../../../package.json"
import { useParticles } from "@/hooks/useParticles"
import { useServerVersion } from "@/hooks/useServerVersion"
import { SourceLink } from "@/components/common/source-link"

interface AuthLayoutProps {
  children: React.ReactNode
}

export function AuthLayout({ children }: AuthLayoutProps) {
  useParticles('particle-js')
  const { serverVersion, isLoading: isLoadingVersion, error: versionError } = useServerVersion()

  return (
    <div className="flex min-h-viewport w-full items-center justify-center p-4 flex-col">
      <Card className="flex w-[95vw] h-viewport-modal overflow-hidden">
        {/* The particle panel is dark by design in every theme — the logo is a
            light-on-dark mark and the particle canvas needs a dark ground.
            `data-scheme="dark"` makes that a scoped theme change rather than
            hardcoded black-and-white: content tokens resolve to the active
            theme's dark values, so it stays on-palette in Nord or Terminal and
            goes true-black under High Contrast. */}
        <div className="hidden md:block w-1/2 relative bg-background" data-scheme="dark" id="particle-js">
          <Link className="absolute top-8 left-8 font-bold text-foreground flex items-center z-raised" to="/">
            <img
              src='/images/logo-wr_128x128.png'
              alt="Canvas Logo"
              className="mr-2 h-6 w-6 touch-target"
            />
            <span className="text-2xl font-bold text-foreground">Canvas</span>
          </Link>
          <div className="absolute bottom-8 left-8 text-sm text-foreground max-w-[80%] z-raised">
            Web UI: v{version}, Server: {
              isLoadingVersion ? 'Loading...' :
              versionError ? 'Unavailable' :
              serverVersion ? `v${serverVersion}` : 'Unknown'
            }
          </div>
        </div>
        <div className="flex w-full md:w-1/2 flex-col justify-center px-4 py-12 sm:px-6 lg:px-8">
          <div className="mx-auto w-full max-w-sm">
            {children}
            <div className="mt-8 border-t pt-6">
              <a href="https://github.com/canvas-ui" target="_blank" className="text-muted-foreground hover:text-foreground justify-center flex items-center space-x-2" rel="noopener noreferrer">
                <svg viewBox="0 0 24 24" width="24" height="24" stroke="currentColor" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-6 h-6"><path d="M9 19c-5 1.5-5-2.5-7-3m14 6v-3.87a3.37 3.37 0 0 0-.94-2.61c3.14-.35 6.44-1.54 6.44-7A5.44 5.44 0 0 0 20 4.77 5.07 5.07 0 0 0 19.91 1S18.73.65 16 2.48a13.38 13.38 0 0 0-7 0C6.27.65 5.09 1 5.09 1A5.07 5.07 0 0 0 5 4.77a5.44 5.44 0 0 0-1.5 3.78c0 5.42 3.3 6.61 6.44 7A3.37 3.37 0 0 0 9 18.13V22"></path></svg>
                <span>View on GitHub</span>
              </a>
              <SourceLink className="mt-4 text-center" />
              <p className="mt-2 text-center text-xs text-muted-foreground">
                <Link to="/privacy" className="underline underline-offset-2 hover:text-foreground">Privacy Policy</Link>
                {' · '}
                <Link to="/terms" className="underline underline-offset-2 hover:text-foreground">Terms of Service</Link>
              </p>
            </div>
          </div>
        </div>
      </Card>
    </div>
  )
}
