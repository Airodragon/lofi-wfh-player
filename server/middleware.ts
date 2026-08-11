import type { Request, Response, NextFunction } from 'express'
import { extractBearerToken, verifyToken } from './session.js'
import {
  checkIpRateLimit,
  checkSessionRateLimit,
  getClientIp,
  IP_RATE_LIMITS,
  SESSION_RATE_LIMITS,
  type RateLimitResult,
} from './rateLimit.js'
import type { Room } from '../shared/radio.js'
import { isSessionLive } from './presence.js'

declare module 'express-serve-static-core' {
  interface Request {
    sessionId?: string
    clientIp?: string
  }
}

export function attachClientIp(req: Request, _res: Response, next: NextFunction): void {
  req.clientIp = getClientIp(req)
  next()
}

export function requireSession(req: Request, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req.headers.authorization)
  if (!token) {
    res.status(401).json({ error: 'Authentication required' })
    return
  }

  const payload = verifyToken(token)
  if (!payload) {
    res.status(401).json({ error: 'Invalid or expired session' })
    return
  }

  req.sessionId = payload.sessionId
  next()
}

export function requireLiveSession(room: Room) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const sessionId = req.sessionId
    if (!sessionId) {
      res.status(401).json({ error: 'Authentication required' })
      return
    }
    if (!isSessionLive(room, sessionId)) {
      res.status(403).json({ error: 'Active connection required — stay on the page and try again' })
      return
    }
    next()
  }
}

function sendRateLimitResponse(res: Response, result: RateLimitResult): void {
  if (result.retryAfterSec) res.setHeader('Retry-After', String(result.retryAfterSec))
  res.status(429).json({ error: `Rate limit exceeded — try again in ${result.retryAfterSec}s` })
}

/** IP rate limit — session creation only. */
export function rateLimitIp(action: keyof typeof IP_RATE_LIMITS) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const ip = req.clientIp ?? getClientIp(req)
    const result = checkIpRateLimit(ip, action)
    if (!result.ok) {
      sendRateLimitResponse(res, result)
      return
    }
    next()
  }
}

/** Session rate limit — authenticated actions (WiFi-safe). */
export function rateLimitSession(action: keyof typeof SESSION_RATE_LIMITS) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const sessionId = req.sessionId
    if (!sessionId) {
      res.status(401).json({ error: 'Authentication required' })
      return
    }
    const result = checkSessionRateLimit(sessionId, action)
    if (!result.ok) {
      sendRateLimitResponse(res, result)
      return
    }
    next()
  }
}

export function checkSessionActionRateLimit(
  req: Request,
  action: keyof typeof SESSION_RATE_LIMITS,
): RateLimitResult {
  const sessionId = req.sessionId
  if (!sessionId) return { ok: false, retryAfterSec: 60 }
  return checkSessionRateLimit(sessionId, action)
}
