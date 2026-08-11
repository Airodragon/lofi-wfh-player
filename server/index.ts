import './polyfill.js'
import express from 'express'
import cors from 'cors'
import { createServer } from 'http'
import { WebSocketServer, WebSocket } from 'ws'
import {
  getState,
  getLeaderboardState,
  handleRequest,
  handleSearch,
  handleVote,
  handleVoteSkip,
  initQueue,
  setBroadcast,
  setSkipBroadcast,
  checkSkipThreshold,
} from './queue.js'
import { getAccessToken } from './spotify.js'
import { registerDevice, unregisterDevice, syncDeviceForSession, startPlaybackHandoffJanitor } from './playback.js'
import { touchListener } from './devices.js'
import {
  registerPresence,
  touchPresence,
  removePresence,
  startPresenceJanitor,
  getPresenceState,
  trackWsSession,
  untrackWsSession,
} from './presence.js'
import { isRoom, skipVoteThresholdFor, type Room, type SkipVoter } from '../shared/radio.js'
import { mintSession, verifyToken, verifyTurnstile } from './session.js'
import {
  attachClientIp,
  requireSession,
  requireLiveSession,
  rateLimit,
  checkActionRateLimit,
} from './middleware.js'
import { getClientIp, trackWsConnection, untrackWsConnection } from './rateLimit.js'
import { sanitizeNickname, validateAvatarId, validateNickname } from './validate.js'

const PORT = Number(process.env.PORT ?? 3001)
const HOST = process.env.HOST ?? (process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1')

const allowedOrigins = process.env.ALLOWED_ORIGINS
  ? process.env.ALLOWED_ORIGINS.split(',').map((origin) => origin.trim())
  : ['http://127.0.0.1:5173', 'http://localhost:5173']

const app = express()
const server = createServer(app)

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.includes(origin)) callback(null, true)
      else callback(null, false)
    },
  }),
)
app.use(express.json())
app.use(attachClientIp)

const clientsByRoom = new Map<Room, Set<WebSocket>>([
  ['spotify', new Set()],
  ['youtube', new Set()],
])

function parseRoom(value: unknown): Room {
  if (value === undefined || value === null || value === '') {
    throw new Error('Room required')
  }
  const room = String(value)
  if (!isRoom(room)) throw new Error('Invalid room')
  return room
}

function requireSpotifyRoom(room: Room): void {
  if (room !== 'spotify') {
    throw new Error('This endpoint is only for the Spotify room')
  }
}

function broadcastRoom(room: Room) {
  const clients = clientsByRoom.get(room)!
  const state = getState(room)
  const payload = JSON.stringify({ type: 'state', data: state })
  for (const client of clients) {
    if (client.readyState === WebSocket.OPEN) client.send(payload)
  }
}

function broadcastSkipNotice(room: Room, voters: SkipVoter[]) {
  const clients = clientsByRoom.get(room)!
  const payload = JSON.stringify({ type: 'skipped', data: { voters } })
  for (const client of clients) {
    if (client.readyState === WebSocket.OPEN) client.send(payload)
  }
}

function broadcastPresence(room: Room) {
  const clients = clientsByRoom.get(room)!
  const { onlineCount, listeners } = getPresenceState(room)
  const payload = JSON.stringify({
    type: 'presence',
    data: {
      onlineCount,
      listeners,
      skipVoteThreshold: skipVoteThresholdFor(onlineCount),
    },
  })
  for (const client of clients) {
    if (client.readyState === WebSocket.OPEN) client.send(payload)
  }
}

function notifyPresenceChange(room: Room) {
  broadcastPresence(room)
}

setBroadcast(broadcastRoom)
setSkipBroadcast(broadcastSkipNotice)

app.get('/api/health', (_req, res) => {
  res.json({ ok: true })
})

app.post('/api/session', rateLimit('sessionMint'), async (req, res) => {
  try {
    const { turnstileToken } = req.body as { turnstileToken?: string }
    const ip = req.clientIp ?? getClientIp(req)
    const valid = await verifyTurnstile(turnstileToken ?? '', ip)
    if (!valid) {
      return res.status(403).json({ error: 'Verification failed — please try again' })
    }
    const session = mintSession()
    res.json(session)
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Session creation failed' })
  }
})

app.get('/api/session/verify', requireSession, (req, res) => {
  res.json({ ok: true, sessionId: req.sessionId })
})

app.get('/api/state', (req, res) => {
  try {
    const room = parseRoom(req.query.room)
    res.json(getState(room))
  } catch {
    res.status(400).json({ error: 'Invalid room' })
  }
})

app.get('/api/presence', (req, res) => {
  try {
    const room = parseRoom(req.query.room)
    const { onlineCount, listeners } = getPresenceState(room)
    res.json({
      onlineCount,
      listeners,
      skipVoteThreshold: skipVoteThresholdFor(onlineCount),
    })
  } catch {
    res.status(400).json({ error: 'Invalid room' })
  }
})

app.get('/api/token', requireSession, rateLimit('spotifyToken'), (req, res, next) => {
  try {
    requireSpotifyRoom(parseRoom(req.query.room ?? 'spotify'))
    next()
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid room' })
  }
}, requireLiveSession('spotify'), async (_req, res) => {
  try {
    const access_token = await getAccessToken()
    res.json({ access_token })
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Token unavailable' })
  }
})

app.post('/api/register-device', requireSession, async (req, res) => {
  try {
    const room = parseRoom(req.body?.room)
    requireSpotifyRoom(room)
    requireLiveSession(room)(req, res, async () => {
      try {
        const { deviceId } = req.body as { deviceId?: string }
        const sessionId = req.sessionId!
        if (!deviceId) {
          return res.status(400).json({ error: 'deviceId required' })
        }
        const result = await registerDevice(deviceId, sessionId)
        res.json({ ok: true, ...result })
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Registration failed' })
      }
    })
  } catch (err) {
    res.status(err instanceof Error && err.message.includes('only for') ? 400 : 500).json({
      error: err instanceof Error ? err.message : 'Registration failed',
    })
  }
})

app.post('/api/unregister-device', requireSession, async (req, res) => {
  try {
    const room = parseRoom(req.body?.room)
    requireSpotifyRoom(room)
    const sessionId = req.sessionId!
    await unregisterDevice(sessionId)
    res.json({ ok: true })
  } catch (err) {
    res.status(err instanceof Error && err.message.includes('only for') ? 400 : 500).json({
      error: err instanceof Error ? err.message : 'Unregister failed',
    })
  }
})

app.post('/api/sync-device', requireSession, async (req, res) => {
  try {
    const room = parseRoom(req.body?.room)
    requireSpotifyRoom(room)
    requireLiveSession(room)(req, res, async () => {
      try {
        const sessionId = req.sessionId!
        const synced = await syncDeviceForSession(sessionId)
        res.json({ ok: true, synced })
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Sync failed' })
      }
    })
  } catch (err) {
    res.status(err instanceof Error && err.message.includes('only for') ? 400 : 500).json({
      error: err instanceof Error ? err.message : 'Sync failed',
    })
  }
})

app.get('/api/search', requireSession, rateLimit('search'), async (req, res) => {
  try {
    const q = String(req.query.q ?? '')
    const results = await handleSearch(q)
    res.json(results)
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Search failed' })
  }
})

app.post('/api/request', requireSession, async (req, res) => {
  try {
    const { spotifyUri, room: roomRaw, nickname, avatarId } = req.body as {
      spotifyUri?: string
      room?: string
      nickname?: string
      avatarId?: string
    }
    const sessionId = req.sessionId!
    if (!spotifyUri || !nickname || !avatarId) {
      return res.status(400).json({ error: 'spotifyUri, nickname, and avatarId required' })
    }
    const nickCheck = validateNickname(nickname)
    if (!nickCheck.ok) return res.status(400).json({ error: nickCheck.error })
    if (!validateAvatarId(avatarId)) return res.status(400).json({ error: 'Invalid avatar' })

    const room = parseRoom(roomRaw)
    requireLiveSession(room)(req, res, async () => {
      const ipLimit = checkActionRateLimit(req, 'request')
      if (!ipLimit.ok) {
        if (ipLimit.retryAfterSec) res.setHeader('Retry-After', String(ipLimit.retryAfterSec))
        return res.status(429).json({ error: `Rate limit exceeded — try again in ${ipLimit.retryAfterSec}s` })
      }
      const result = await handleRequest(
        room,
        spotifyUri,
        sessionId,
        sanitizeNickname(nickname),
        avatarId,
      )
      if (!result.ok) return res.status(429).json({ error: result.error })
      res.json(result)
    })
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Request failed' })
  }
})

app.post('/api/vote', requireSession, async (req, res) => {
  try {
    const { requestId, room: roomRaw, nickname, avatarId } = req.body as {
      requestId?: number
      room?: string
      nickname?: string
      avatarId?: string
    }
    const sessionId = req.sessionId!
    if (!requestId || !nickname || !avatarId) {
      return res.status(400).json({ error: 'requestId, nickname, and avatarId required' })
    }
    const nickCheck = validateNickname(nickname)
    if (!nickCheck.ok) return res.status(400).json({ error: nickCheck.error })
    if (!validateAvatarId(avatarId)) return res.status(400).json({ error: 'Invalid avatar' })

    const room = parseRoom(roomRaw)
    requireLiveSession(room)(req, res, () => {
      const ipLimit = checkActionRateLimit(req, 'queueVote')
      if (!ipLimit.ok) {
        if (ipLimit.retryAfterSec) res.setHeader('Retry-After', String(ipLimit.retryAfterSec))
        return res.status(429).json({ error: `Rate limit exceeded — try again in ${ipLimit.retryAfterSec}s` })
      }
      const result = handleVote(room, requestId, sessionId, sanitizeNickname(nickname), avatarId)
      if (!result.ok) return res.status(409).json({ error: result.error })
      res.json(result)
    })
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Vote failed' })
  }
})

app.post('/api/vote-skip', requireSession, async (req, res) => {
  try {
    const { room: roomRaw, nickname, avatarId } = req.body as {
      room?: string
      nickname?: string
      avatarId?: string
    }
    const sessionId = req.sessionId!
    if (!nickname || !avatarId) {
      return res.status(400).json({ error: 'nickname and avatarId required' })
    }
    const nickCheck = validateNickname(nickname)
    if (!nickCheck.ok) return res.status(400).json({ error: nickCheck.error })
    if (!validateAvatarId(avatarId)) return res.status(400).json({ error: 'Invalid avatar' })

    const room = parseRoom(roomRaw)
    requireLiveSession(room)(req, res, async () => {
      const ipLimit = checkActionRateLimit(req, 'skipVote')
      if (!ipLimit.ok) {
        if (ipLimit.retryAfterSec) res.setHeader('Retry-After', String(ipLimit.retryAfterSec))
        return res.status(429).json({ error: `Rate limit exceeded — try again in ${ipLimit.retryAfterSec}s` })
      }
      const result = await handleVoteSkip(room, sessionId, sanitizeNickname(nickname), avatarId)
      if (!result.ok) {
        const status = result.error?.includes('Listen for') ? 403 : 409
        return res.status(status).json({ error: result.error })
      }
      res.json(result)
    })
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Vote skip failed' })
  }
})

app.get('/api/leaderboard', (req, res) => {
  try {
    const room = parseRoom(req.query.room)
    res.json(getLeaderboardState(room))
  } catch {
    res.status(400).json({ error: 'Invalid room' })
  }
})

const wss = new WebSocketServer({ server, path: '/api/live' })

interface LiveSocket extends WebSocket {
  room?: Room
  sessionId?: string
  authenticated?: boolean
  clientIp?: string
}

const PRESENCE_GRACE_MS = 8_000
const WS_AUTH_TIMEOUT_MS = 10_000

const sessionConnectionCount = new Map<string, number>()
const pendingPresenceRemoval = new Map<string, ReturnType<typeof setTimeout>>()

function sessionConnKey(room: Room, sessionId: string): string {
  return `${room}:${sessionId}`
}

function trackSessionConnect(room: Room, sessionId: string | undefined): void {
  if (!sessionId) return
  const key = sessionConnKey(room, sessionId)
  const pending = pendingPresenceRemoval.get(key)
  if (pending) {
    clearTimeout(pending)
    pendingPresenceRemoval.delete(key)
  }
  sessionConnectionCount.set(key, (sessionConnectionCount.get(key) ?? 0) + 1)
  trackWsSession(room, sessionId)
}

function trackSessionDisconnect(room: Room, sessionId: string | undefined, onRemoved: () => void): void {
  if (!sessionId) return
  const key = sessionConnKey(room, sessionId)
  const next = (sessionConnectionCount.get(key) ?? 1) - 1
  if (next > 0) {
    sessionConnectionCount.set(key, next)
    return
  }
  sessionConnectionCount.delete(key)
  untrackWsSession(room, sessionId)

  const pending = pendingPresenceRemoval.get(key)
  if (pending) clearTimeout(pending)

  pendingPresenceRemoval.set(
    key,
    setTimeout(() => {
      pendingPresenceRemoval.delete(key)
      if ((sessionConnectionCount.get(key) ?? 0) > 0) return
      onRemoved()
    }, PRESENCE_GRACE_MS),
  )
}

function handlePresenceMessage(
  ws: LiveSocket,
  room: Room,
  msg: {
    type?: string
    sessionId?: string
    nickname?: string
    avatarId?: string
    token?: string
  },
) {
  if (msg.type === 'auth' && msg.token && !ws.authenticated) {
    const payload = verifyToken(msg.token)
    if (!payload) {
      ws.close(4001, 'Invalid session')
      return
    }
    ws.authenticated = true
    ws.sessionId = payload.sessionId
    trackSessionConnect(room, ws.sessionId)
    ws.send(JSON.stringify({ type: 'auth_ok', data: { sessionId: payload.sessionId } }))
    return
  }

  if (!ws.authenticated || !ws.sessionId) return
  if (msg.sessionId && msg.sessionId !== ws.sessionId) return

  const sessionId = ws.sessionId

  if (msg.type === 'heartbeat') {
    if (msg.nickname && msg.avatarId && validateNickname(msg.nickname).ok && validateAvatarId(msg.avatarId)) {
      registerPresence(room, sessionId, sanitizeNickname(msg.nickname), msg.avatarId)
      notifyPresenceChange(room)
    } else {
      touchPresence(room, sessionId)
    }
    if (room === 'spotify') touchListener(sessionId)
    return
  }

  if (msg.type === 'presence' && msg.nickname && msg.avatarId) {
    if (!validateNickname(msg.nickname).ok || !validateAvatarId(msg.avatarId)) return
    registerPresence(room, sessionId, sanitizeNickname(msg.nickname), msg.avatarId)
    notifyPresenceChange(room)
  }
}

wss.on('connection', (ws: LiveSocket, req) => {
  const url = new URL(req.url ?? '', `http://${req.headers.host ?? 'localhost'}`)
  let room: Room
  try {
    room = parseRoom(url.searchParams.get('room'))
  } catch {
    ws.close()
    return
  }

  const clientIp = getClientIp({ headers: req.headers as Record<string, string | string[] | undefined>, socket: req.socket })
  if (!trackWsConnection(clientIp)) {
    ws.close(4008, 'Too many connections')
    return
  }

  ws.room = room
  ws.clientIp = clientIp
  ws.authenticated = false

  const clients = clientsByRoom.get(room)!
  clients.add(ws)

  const authTimer = setTimeout(() => {
    if (!ws.authenticated) ws.close(4001, 'Authentication timeout')
  }, WS_AUTH_TIMEOUT_MS)

  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(String(raw)) as {
        type?: string
        sessionId?: string
        nickname?: string
        avatarId?: string
        token?: string
      }
      handlePresenceMessage(ws, room, msg)
      if (ws.authenticated) clearTimeout(authTimer)
    } catch {
      // ignore malformed messages
    }
  })

  ws.on('close', () => {
    clearTimeout(authTimer)
    clients.delete(ws)
    if (ws.clientIp) untrackWsConnection(ws.clientIp)

    if (!ws.authenticated || !ws.sessionId) return

    trackSessionDisconnect(room, ws.sessionId, () => {
      removePresence(room, ws.sessionId!)
      void checkSkipThreshold(room)
      notifyPresenceChange(room)
      broadcastRoom(room)

      if (room === 'spotify') {
        void unregisterDevice(ws.sessionId!)
      }
    })
  })
})

initQueue()
  .then(() => {
    startPlaybackHandoffJanitor()
    startPresenceJanitor((room) => {
      void checkSkipThreshold(room)
      notifyPresenceChange(room)
    })
    console.log('Radio queue ready (spotify + youtube rooms)')
  })
  .catch((err) => {
    console.error('Queue init error:', err)
  })

server.on('error', (err: NodeJS.ErrnoException) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${PORT} is already in use. Run: lsof -ti:${PORT} | xargs kill -9`)
  } else {
    console.error('Server error:', err.message)
  }
  process.exit(1)
})

server.listen(PORT, HOST, () => {
  console.log(`Radio server running at http://${HOST}:${PORT}`)
})
