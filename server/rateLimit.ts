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

export const RATE_LIMITS = {
  sessionMint: { limit: 15, windowMs: 60 * 60 * 1000 },
  request: { limit: 3, windowMs: 60 * 60 * 1000 },
  skipVote: { limit: 5, windowMs: 60 * 60 * 1000 },
  queueVote: { limit: 30, windowMs: 60 * 60 * 1000 },
  search: { limit: 20, windowMs: 60 * 1000 },
  spotifyToken: { limit: 10, windowMs: 60 * 60 * 1000 },
} as const

const wsConnectionsByIp = new Map<string, number>()
const MAX_WS_PER_IP = 5

export function trackWsConnection(ip: string): boolean {
  const count = wsConnectionsByIp.get(ip) ?? 0
  if (count >= MAX_WS_PER_IP) return false
  wsConnectionsByIp.set(ip, count + 1)
  return true
}

export function untrackWsConnection(ip: string): void {
  const count = wsConnectionsByIp.get(ip) ?? 0
  if (count <= 1) wsConnectionsByIp.delete(ip)
  else wsConnectionsByIp.set(ip, count - 1)
}
