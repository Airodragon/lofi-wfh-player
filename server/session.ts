import crypto from 'crypto'

const SESSION_SECRET = process.env.SESSION_SECRET ?? ''
const TURNSTILE_SECRET = process.env.TURNSTILE_SECRET_KEY ?? ''
const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000

export interface SessionPayload {
  sessionId: string
  issuedAt: number
  expiresAt: number
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function getSecret(): string {
  if (SESSION_SECRET) return SESSION_SECRET
  if (process.env.NODE_ENV === 'production') {
    throw new Error('SESSION_SECRET is required in production')
  }
  return 'dev-insecure-session-secret'
}

export function isValidSessionId(sessionId: string): boolean {
  return UUID_RE.test(sessionId)
}

function signPayload(payload: SessionPayload): string {
  const data = `${payload.sessionId}.${payload.issuedAt}.${payload.expiresAt}`
  const sig = crypto.createHmac('sha256', getSecret()).update(data).digest('base64url')
  const encoded = Buffer.from(data).toString('base64url')
  return `${encoded}.${sig}`
}

export function mintSession(): { sessionId: string; token: string; expiresAt: number } {
  const sessionId = crypto.randomUUID()
  const issuedAt = Date.now()
  const expiresAt = issuedAt + TOKEN_TTL_MS
  const token = signPayload({ sessionId, issuedAt, expiresAt })
  return { sessionId, token, expiresAt }
}

export function verifyToken(token: string): SessionPayload | null {
  const dot = token.lastIndexOf('.')
  if (dot <= 0) return null

  const encoded = token.slice(0, dot)
  const sig = token.slice(dot + 1)

  let data: string
  try {
    data = Buffer.from(encoded, 'base64url').toString('utf8')
  } catch {
    return null
  }

  const parts = data.split('.')
  if (parts.length !== 3) return null

  const [sessionId, issuedAtStr, expiresAtStr] = parts
  if (!sessionId || !issuedAtStr || !expiresAtStr) return null
  if (!isValidSessionId(sessionId)) return null

  const issuedAt = Number(issuedAtStr)
  const expiresAt = Number(expiresAtStr)
  if (!Number.isFinite(issuedAt) || !Number.isFinite(expiresAt)) return null
  if (Date.now() > expiresAt) return null

  const expected = crypto.createHmac('sha256', getSecret()).update(data).digest('base64url')
  if (sig.length !== expected.length) return null
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null

  return { sessionId, issuedAt, expiresAt }
}

export function extractBearerToken(authHeader: string | undefined): string | null {
  if (!authHeader?.startsWith('Bearer ')) return null
  const token = authHeader.slice(7).trim()
  return token || null
}

export async function verifyTurnstile(token: string, remoteIp?: string): Promise<boolean> {
  if (!TURNSTILE_SECRET) {
    console.warn('TURNSTILE_SECRET_KEY not set — skipping Turnstile verification')
    return true
  }
  if (!token) return false

  const body = new URLSearchParams({
    secret: TURNSTILE_SECRET,
    response: token,
  })
  if (remoteIp) body.set('remoteip', remoteIp)

  const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  })

  if (!res.ok) return false
  const data = (await res.json()) as { success?: boolean }
  return Boolean(data.success)
}
