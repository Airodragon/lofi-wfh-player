import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { mintSession, verifySession } from '../lib/api'
import { clearSession, hasStoredSession, saveSession } from '../lib/identity'

declare global {
  interface Window {
    turnstile?: {
      render: (
        container: HTMLElement,
        options: {
          sitekey: string
          callback: (token: string) => void
          'error-callback'?: () => void
          'expired-callback'?: () => void
          theme?: 'light' | 'dark' | 'auto'
        },
      ) => string
      reset: (widgetId: string) => void
      remove: (widgetId: string) => void
    }
    onTurnstileLoad?: () => void
  }
}

const TURNSTILE_SITE_KEY = import.meta.env.VITE_TURNSTILE_SITE_KEY ?? ''

function loadTurnstileScript(): Promise<void> {
  if (window.turnstile) return Promise.resolve()
  return new Promise((resolve, reject) => {
    window.onTurnstileLoad = () => resolve()
    const existing = document.querySelector('script[src*="challenges.cloudflare.com/turnstile"]')
    if (existing) {
      const poll = window.setInterval(() => {
        if (window.turnstile) {
          window.clearInterval(poll)
          resolve()
        }
      }, 100)
      return
    }
    const script = document.createElement('script')
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?onload=onTurnstileLoad'
    script.async = true
    script.defer = true
    script.onerror = () => reject(new Error('Could not load verification'))
    document.head.appendChild(script)
    window.setTimeout(() => reject(new Error('Verification timed out')), 15_000)
  })
}

interface SessionGateProps {
  children: ReactNode
}

export function SessionGate({ children }: SessionGateProps) {
  const [ready, setReady] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [bootstrapping, setBootstrapping] = useState(true)
  const widgetRef = useRef<HTMLDivElement>(null)
  const widgetIdRef = useRef<string | null>(null)

  const completeSession = useCallback(async (turnstileToken: string) => {
    setError(null)
    setBootstrapping(true)
    try {
      const session = await mintSession(turnstileToken)
      saveSession(session.sessionId, session.token, session.expiresAt)
      setReady(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Session creation failed')
      if (widgetIdRef.current && window.turnstile) {
        window.turnstile.reset(widgetIdRef.current)
      }
    } finally {
      setBootstrapping(false)
    }
  }, [])

  useEffect(() => {
    let cancelled = false

    async function bootstrap() {
      if (hasStoredSession()) {
        const valid = await verifySession()
        if (valid) {
          if (!cancelled) {
            setReady(true)
          }
          return
        }
        clearSession()
      }

      if (!cancelled) setBootstrapping(true)
      if (!TURNSTILE_SITE_KEY) {
        await completeSession('dev-bypass')
        return
      }

      try {
        await loadTurnstileScript()
        if (cancelled || !widgetRef.current || !window.turnstile) return
        widgetIdRef.current = window.turnstile.render(widgetRef.current, {
          sitekey: TURNSTILE_SITE_KEY,
          theme: 'dark',
          callback: (token) => void completeSession(token),
          'error-callback': () => setError('Verification failed — please refresh'),
          'expired-callback': () => {
            if (widgetIdRef.current && window.turnstile) {
              window.turnstile.reset(widgetIdRef.current)
            }
          },
        })
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Verification unavailable')
        }
      }
    }

    void bootstrap()
    return () => {
      cancelled = true
      if (widgetIdRef.current && window.turnstile) {
        window.turnstile.remove(widgetIdRef.current)
      }
    }
  }, [completeSession])

  if (ready) return <>{children}</>

  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-4 bg-[#0a0a0a] px-6 py-8 text-center safe-top safe-bottom">
      {bootstrapping ? (
        <span className="text-sm text-white/70">Joining radio…</span>
      ) : TURNSTILE_SITE_KEY && !error ? (
        <>
          <p className="max-w-sm text-sm text-white/80">
            Verify you&apos;re human to join the radio. No account needed.
          </p>
          <div ref={widgetRef} className="min-h-[65px]" />
        </>
      ) : error ? (
        <>
          <p className="max-w-sm text-sm text-red-400">{error}</p>
          <button
            type="button"
            className="glass rounded-full px-5 py-2 text-sm text-white/90 hover:bg-white/10"
            onClick={() => window.location.reload()}
          >
            Try again
          </button>
        </>
      ) : (
        <span className="text-sm text-white/70">Joining radio…</span>
      )}
    </div>
  )
}
