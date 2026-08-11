import type { Request, Response, NextFunction } from 'express'
import { extractBearerToken, verifyToken } from './session.js'
import { checkRateLimit, getClientIp, RATE_LIMITS, type RateLimitResult } from './rateLimit.js'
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

function applyRateLimit(
  req: Request,
  res: Response,
  next: NextFunction,
  action: keyof typeof RATE_LIMITS,
): void {
  const ip = req.clientIp ?? getClientIp(req)
  const { limit, windowMs } = RATE_LIMITS[action]
  const result = checkRateLimit(`${action}:${ip}`, limit, windowMs)
  if (!result.ok) {
    if (result.retryAfterSec) res.setHeader('Retry-After', String(result.retryAfterSec))
    res.status(429).json({ error: `Rate limit exceeded — try again in ${result.retryAfterSec}s` })
    return
  }
  next()
}

export function rateLimit(action: keyof typeof RATE_LIMITS) {
  return (req: Request, res: Response, next: NextFunction): void => {
    applyRateLimit(req, res, next, action)
  }
}

export function checkActionRateLimit(
  req: Request,
  action: keyof typeof RATE_LIMITS,
): RateLimitResult {
  const ip = req.clientIp ?? getClientIp(req)
  const { limit, windowMs } = RATE_LIMITS[action]
  return checkRateLimit(`${action}:${ip}`, limit, windowMs)
}
