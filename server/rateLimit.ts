interface Bucket {
  timestamps: number[]
}

const buckets = new Map<string, Bucket>()

export interface RateLimitResult {
  ok: boolean
  retryAfterSec?: number
}

export function checkRateLimit(key: string, limit: number, windowMs: number): RateLimitResult {
  const now = Date.now()
  const bucket = buckets.get(key) ?? { timestamps: [] }
  bucket.timestamps = bucket.timestamps.filter((t) => now - t < windowMs)

  if (bucket.timestamps.length >= limit) {
    const oldest = bucket.timestamps[0]!
    return {
      ok: false,
      retryAfterSec: Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000)),
    }
  }

  bucket.timestamps.push(now)
  buckets.set(key, bucket)
  return { ok: true }
}

export function getClientIp(req: { headers: Record<string, string | string[] | undefined>; socket: { remoteAddress?: string | null } }): string {
  const forwarded = req.headers['x-forwarded-for']
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0]!.trim()
  }
  if (Array.isArray(forwarded) && forwarded[0]) {
    return forwarded[0].split(',')[0]!.trim()
  }
  return req.socket.remoteAddress ?? 'unknown'
}

/** IP-only limits — used for unauthenticated entry points (session mint). */
export const IP_RATE_LIMITS = {
  sessionMint: { limit: 15, windowMs: 60 * 60 * 1000 },
} as const

/** Session-based limits — each listener has their own bucket (shared WiFi safe). */
export const SESSION_RATE_LIMITS = {
  search: { limit: 30, windowMs: 60 * 1000 },
  spotifyToken: { limit: 10, windowMs: 60 * 60 * 1000 },
} as const

export function checkIpRateLimit(
  ip: string,
  action: keyof typeof IP_RATE_LIMITS,
): RateLimitResult {
  const { limit, windowMs } = IP_RATE_LIMITS[action]
  return checkRateLimit(`ip:${action}:${ip}`, limit, windowMs)
}

export function checkSessionRateLimit(
  sessionId: string,
  action: keyof typeof SESSION_RATE_LIMITS,
): RateLimitResult {
  const { limit, windowMs } = SESSION_RATE_LIMITS[action]
  return checkRateLimit(`session:${action}:${sessionId}`, limit, windowMs)
}
