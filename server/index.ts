import './polyfill.js'
import express from 'express'
import cors from 'cors'
import { createServer } from 'http'
import { WebSocketServer, WebSocket } from 'ws'
import { resolve, dirname } from 'path'
import { fileURLToPath } from 'url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const openapiPath = resolve(__dirname, '../openapi.json')
import {
  getState,
  getLeaderboardState,
  getTopLikedState,
  handleRequest,
  handleSearch,
  handleVote,
  handleVoteSkip,
  handleLike,
  handleUnlike,
  sessionHasLikedCurrent,
  initQueue,
  setBroadcast,
  setSkipBroadcast,
  setMomentBroadcast,
  checkSkipThreshold,
} from './queue.js'
import { getAccessToken, isSpotifyRoomEnabled } from './spotify.js'
import { registerDevice, unregisterDevice, syncDeviceForSession, startPlaybackHandoffJanitor } from './playback.js'
import { touchListener } from './devices.js'
import {
  registerPresence,
  touchPresence,
  removePresence,
  startPresenceJanitor,
  getPresenceState,
  setWorkStatus,
  trackWsSession,
  untrackWsSession,
} from './presence.js'
import {
  CHAT_COOLDOWN_MS,
  isRoom,
  isWorkStatus,
  skipVoteThresholdFor,
  type ChatMessage,
  type Room,
  type SkipVoter,
} from '../shared/radio.js'
import { mintSession, verifyToken, verifyTurnstile } from './session.js'
import {
  attachClientIp,
  requireSession,
  requireLiveSession,
  rateLimitIp,
  rateLimitSession,
} from './middleware.js'
import { checkRateLimit, getClientIp } from './rateLimit.js'
import { sanitizeNickname, validateAvatarId, validateNickname } from './validate.js'
import { appendChatMessage, listRecentChat, sanitizeChatText } from './chat.js'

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
  if (room === 'spotify' && !isSpotifyRoomEnabled()) {
    throw new Error('Spotify room is disabled')
  }
  return room
}

function requireSpotifyRoom(room: Room): void {
  if (!isSpotifyRoomEnabled()) {
    throw new Error('Spotify room is disabled')
  }
  if (room !== 'spotify') {
    throw new Error('This endpoint is only for the Spotify room')
  }
}

async function broadcastRoom(room: Room) {
  const clients = clientsByRoom.get(room)!
  const state = await getState(room)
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

function broadcastChatMessage(room: Room, message: ChatMessage) {
  const clients = clientsByRoom.get(room)!
  const payload = JSON.stringify({ type: 'chat_message', data: message })
  for (const client of clients) {
    if (client.readyState === WebSocket.OPEN) client.send(payload)
  }
}

function broadcastPresenceMoment(
  room: Room,
  moment: { kind: 'request' | 'bump' | 'skip'; nickname: string; avatarId?: string | null; detail: string },
) {
  const clients = clientsByRoom.get(room)!
  const payload = JSON.stringify({
    type: 'presence_moment',
    data: {
      id: `${moment.kind}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      ...moment,
      createdAt: Date.now(),
    },
  })
  for (const client of clients) {
    if (client.readyState === WebSocket.OPEN) client.send(payload)
  }
}

function sendChatError(
  ws: WebSocket,
  error: 'cooldown' | 'invalid' | 'empty',
  retryAfterSec?: number,
) {
  if (ws.readyState !== WebSocket.OPEN) return
  ws.send(
    JSON.stringify({
      type: 'chat_error',
      data: {
        error,
        ...(retryAfterSec !== undefined ? { retryAfterSec } : {}),
      },
    }),
  )
}

function notifyPresenceChange(room: Room) {
  broadcastPresence(room)
}

setBroadcast(broadcastRoom)
setSkipBroadcast(broadcastSkipNotice)
setMomentBroadcast(broadcastPresenceMoment)

app.get('/api/health', (_req, res) => {
  res.json({ ok: true })
})

app.get('/api/openapi.json', (_req, res) => {
  res.setHeader('Content-Type', 'application/json')
  res.sendFile(openapiPath)
})

app.post('/api/session', rateLimitIp('sessionMint'), async (req, res) => {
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

app.get('/api/state', async (req, res) => {
  try {
    const room = parseRoom(req.query.room)
    res.json(await getState(room))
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

app.get('/api/token', requireSession, rateLimitSession('spotifyToken'), (req, res, next) => {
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

app.get('/api/search', requireSession, rateLimitSession('search'), async (req, res) => {
  try {
    const q = String(req.query.q ?? '')
    const room = parseRoom(req.query.room)
    const results = await handleSearch(q, room)
    res.json(results)
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Search failed' })
  }
})

app.post('/api/request', requireSession, async (req, res) => {
  try {
    const {
      spotifyUri,
      room: roomRaw,
      nickname,
      avatarId,
      youtubeVideoId,
      title,
      artist,
      albumArt,
      durationMs,
    } = req.body as {
      spotifyUri?: string
      room?: string
      nickname?: string
      avatarId?: string
      youtubeVideoId?: string
      title?: string
      artist?: string
      albumArt?: string | null
      durationMs?: number
    }
    const sessionId = req.sessionId!
    if ((!spotifyUri && !youtubeVideoId) || !nickname || !avatarId) {
      return res.status(400).json({ error: 'spotifyUri or youtubeVideoId, nickname, and avatarId required' })
    }
    const nickCheck = validateNickname(nickname)
    if (!nickCheck.ok) return res.status(400).json({ error: nickCheck.error })
    if (!validateAvatarId(avatarId)) return res.status(400).json({ error: 'Invalid avatar' })

    const room = parseRoom(roomRaw)
    requireLiveSession(room)(req, res, async () => {
      const result = await handleRequest(
        room,
        spotifyUri ?? (youtubeVideoId ? `youtube:${youtubeVideoId}` : ''),
        sessionId,
        sanitizeNickname(nickname),
        avatarId,
        {
          youtubeVideoId,
          title,
          artist,
          albumArt,
          durationMs,
        },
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
    requireLiveSession(room)(req, res, async () => {
      const result = await handleVote(room, requestId, sessionId, sanitizeNickname(nickname), avatarId)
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

app.post('/api/like', requireSession, async (req, res) => {
  try {
    const { room: roomRaw } = req.body as { room?: string }
    const sessionId = req.sessionId!
    const room = parseRoom(roomRaw)
    requireLiveSession(room)(req, res, async () => {
      const result = await handleLike(room, sessionId)
      if (!result.ok) {
        const status = result.error === 'nothing_playing' || result.error === 'not_likeable' ? 400 : 409
        return res.status(status).json({ error: result.error })
      }
      res.json(result)
    })
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Like failed' })
  }
})

app.post('/api/unlike', requireSession, async (req, res) => {
  try {
    const { room: roomRaw } = req.body as { room?: string }
    const sessionId = req.sessionId!
    const room = parseRoom(roomRaw)
    requireLiveSession(room)(req, res, async () => {
      const result = await handleUnlike(room, sessionId)
      if (!result.ok) {
        const status = result.error === 'nothing_playing' ? 400 : 409
        return res.status(status).json({ error: result.error })
      }
      res.json(result)
    })
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unlike failed' })
  }
})

app.get('/api/like', requireSession, async (req, res) => {
  try {
    const room = parseRoom(req.query.room)
    const sessionId = req.sessionId!
    res.json({ liked: await sessionHasLikedCurrent(room, sessionId) })
  } catch {
    res.status(400).json({ error: 'Invalid room' })
  }
})

app.get('/api/top-liked', async (req, res) => {
  try {
    const room = parseRoom(req.query.room)
    res.json(await getTopLikedState(room))
  } catch {
    res.status(400).json({ error: 'Invalid room' })
  }
})

app.get('/api/leaderboard', async (req, res) => {
  try {
    const room = parseRoom(req.query.room)
    res.json(await getLeaderboardState(room))
  } catch {
    res.status(400).json({ error: 'Invalid room' })
  }
})

app.get('/api/chat', requireSession, async (req, res) => {
  try {
    const room = parseRoom(req.query.room)
    res.json({ messages: await listRecentChat(room) })
  } catch {
    res.status(400).json({ error: 'Invalid room' })
  }
})

const wss = new WebSocketServer({ server, path: '/api/live' })

interface LiveSocket extends WebSocket {
  room?: Room
  sessionId?: string
  authenticated?: boolean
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

async function handlePresenceMessage(
  ws: LiveSocket,
  room: Room,
  msg: {
    type?: string
    sessionId?: string
    nickname?: string
    avatarId?: string
    token?: string
    text?: string
    workStatus?: string | null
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
      const status =
        msg.workStatus === null
          ? null
          : typeof msg.workStatus === 'string' && isWorkStatus(msg.workStatus)
            ? msg.workStatus
            : undefined
      registerPresence(room, sessionId, sanitizeNickname(msg.nickname), msg.avatarId, status)
      notifyPresenceChange(room)
    } else {
      touchPresence(room, sessionId)
    }
    if (room === 'spotify') touchListener(sessionId)
    return
  }

  if (msg.type === 'presence' && msg.nickname && msg.avatarId) {
    if (!validateNickname(msg.nickname).ok || !validateAvatarId(msg.avatarId)) return
    const status =
      msg.workStatus === null
        ? null
        : typeof msg.workStatus === 'string' && isWorkStatus(msg.workStatus)
          ? msg.workStatus
          : undefined
    registerPresence(room, sessionId, sanitizeNickname(msg.nickname), msg.avatarId, status)
    notifyPresenceChange(room)
    return
  }

  if (msg.type === 'work_status') {
    const status =
      msg.workStatus === null || msg.workStatus === undefined
        ? null
        : isWorkStatus(String(msg.workStatus))
          ? (msg.workStatus as typeof msg.workStatus & string)
          : null
    if (status !== null && !isWorkStatus(String(status))) return
    setWorkStatus(room, sessionId, status && isWorkStatus(status) ? status : null)
    notifyPresenceChange(room)
    return
  }

  if (msg.type === 'chat_send') {
    if (!msg.nickname || !msg.avatarId) {
      sendChatError(ws, 'invalid')
      return
    }
    const nickCheck = validateNickname(msg.nickname)
    if (!nickCheck.ok || !validateAvatarId(msg.avatarId)) {
      sendChatError(ws, 'invalid')
      return
    }
    const text = sanitizeChatText(typeof msg.text === 'string' ? msg.text : '')
    if (!text) {
      sendChatError(ws, 'empty')
      return
    }

    const rate = checkRateLimit(`chat:${room}:${sessionId}`, 1, CHAT_COOLDOWN_MS)
    if (!rate.ok) {
      sendChatError(ws, 'cooldown', rate.retryAfterSec)
      return
    }

    const nowPlaying = (await getState(room)).nowPlaying
    const message = await appendChatMessage(
      room,
      sessionId,
      sanitizeNickname(msg.nickname),
      msg.avatarId,
      text,
      nowPlaying?.title ?? null,
      nowPlaying?.artist ?? null,
    )
    broadcastChatMessage(room, message)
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

  ws.room = room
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
        text?: string
      }
      void handlePresenceMessage(ws, room, msg)
      if (ws.authenticated) clearTimeout(authTimer)
    } catch {
      // ignore malformed messages
    }
  })

  ws.on('close', () => {
    clearTimeout(authTimer)
    clients.delete(ws)

    if (!ws.authenticated || !ws.sessionId) return

    trackSessionDisconnect(room, ws.sessionId, () => {
      removePresence(room, ws.sessionId!)
      void checkSkipThreshold(room)
      notifyPresenceChange(room)
      void broadcastRoom(room)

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
    console.log(
      isSpotifyRoomEnabled()
        ? 'Radio queue ready (spotify + youtube rooms)'
        : 'Radio queue ready (youtube room)',
    )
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
