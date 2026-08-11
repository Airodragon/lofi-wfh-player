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
