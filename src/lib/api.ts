/** Base URL for the radio API. Empty in dev (Vite proxy). Set in production, e.g. https://your-app.up.railway.app */
export function getApiBase(): string {
  const base = import.meta.env.VITE_API_URL ?? ''
  return base.replace(/\/$/, '')
}

function withQuery(path: string, params: Record<string, string>): string {
  const normalized = path.startsWith('/') ? path : `/${path}`
  const search = new URLSearchParams(params).toString()
  return search ? `${normalized}?${search}` : normalized
}

export function apiUrl(path: string, params?: Record<string, string>): string {
  const base = getApiBase()
  const fullPath = params ? withQuery(path, params) : path.startsWith('/') ? path : `/${path}`
  return base ? `${base}${fullPath}` : fullPath
}

export function wsUrl(path: string, params?: Record<string, string>): string {
  const base = getApiBase()
  const normalized = params ? withQuery(path, params) : path.startsWith('/') ? path : `/${path}`

  if (base) {
    const url = new URL(base)
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
    return `${url.origin}${normalized}`
  }

  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  return `${protocol}//${window.location.host}${normalized}`
}

const TOKEN_KEY = 'lofi_wfh_token'

export function getAuthToken(): string | null {
  return localStorage.getItem(TOKEN_KEY)
}

export function setAuthToken(token: string): void {
  localStorage.setItem(TOKEN_KEY, token)
}

export function clearAuthToken(): void {
  localStorage.removeItem(TOKEN_KEY)
}

export async function authFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const token = getAuthToken()
  const headers = new Headers(init.headers)
  if (token) headers.set('Authorization', `Bearer ${token}`)
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }
  return fetch(apiUrl(path), { ...init, headers })
}

export async function mintSession(turnstileToken: string): Promise<{
  sessionId: string
  token: string
  expiresAt: number
}> {
  const res = await fetch(apiUrl('/api/session'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ turnstileToken }),
  })
  const data = (await res.json()) as {
    sessionId?: string
    token?: string
    expiresAt?: number
    error?: string
  }
  if (!res.ok || !data.sessionId || !data.token) {
    throw new Error(data.error ?? 'Could not create session')
  }
  return { sessionId: data.sessionId, token: data.token, expiresAt: data.expiresAt ?? 0 }
}

export async function verifySession(): Promise<boolean> {
  const token = getAuthToken()
  if (!token) return false
  try {
    const res = await authFetch('/api/session/verify')
    return res.ok
  } catch {
    return false
  }
}
