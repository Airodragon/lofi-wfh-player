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
  setOnlineCount,
  checkSkipThreshold,
  ensureRoomLive,
} from './queue.js'
import { getAccessToken } from './spotify.js'
import { registerDevice, unregisterDevice, syncDeviceForSession, startPlaybackHandoffJanitor } from './playback.js'
import { touchListener } from './devices.js'
import {
  registerPresence,
  touchPresence,
  removePresence,
  startPresenceJanitor,
} from './presence.js'
import { isRoom, type Room, type SkipVoter } from '../shared/radio.js'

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

setBroadcast(broadcastRoom)
setSkipBroadcast(broadcastSkipNotice)

app.get('/api/health', (_req, res) => {
  res.json({ ok: true })
})

app.get('/api/state', (req, res) => {
  try {
    const room = parseRoom(req.query.room)
    res.json(getState(room))
  } catch {
    res.status(400).json({ error: 'Invalid room' })
  }
})

app.get('/api/token', async (_req, res) => {
  try {
    const access_token = await getAccessToken()
    res.json({ access_token })
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Token unavailable' })
  }
})

app.post('/api/register-device', async (req, res) => {
  try {
    const room = parseRoom(req.body?.room)
    requireSpotifyRoom(room)
    const { deviceId, sessionId } = req.body as { deviceId?: string; sessionId?: string }
    if (!deviceId || !sessionId) {
      return res.status(400).json({ error: 'deviceId and sessionId required' })
    }
    const result = await registerDevice(deviceId, sessionId)
    res.json({ ok: true, ...result })
  } catch (err) {
    res.status(err instanceof Error && err.message.includes('only for') ? 400 : 500).json({
      error: err instanceof Error ? err.message : 'Registration failed',
    })
  }
})

app.post('/api/unregister-device', async (req, res) => {
  try {
    const room = parseRoom(req.body?.room)
    requireSpotifyRoom(room)
    const { sessionId } = req.body as { sessionId?: string }
    if (!sessionId) return res.status(400).json({ error: 'sessionId required' })
    await unregisterDevice(sessionId)
    res.json({ ok: true })
  } catch (err) {
    res.status(err instanceof Error && err.message.includes('only for') ? 400 : 500).json({
      error: err instanceof Error ? err.message : 'Unregister failed',
    })
  }
})

app.post('/api/sync-device', async (req, res) => {
  try {
    const room = parseRoom(req.body?.room)
    requireSpotifyRoom(room)
    const { sessionId } = req.body as { sessionId?: string }
    if (!sessionId) return res.status(400).json({ error: 'sessionId required' })
    const synced = await syncDeviceForSession(sessionId)
    res.json({ ok: true, synced })
  } catch (err) {
    res.status(err instanceof Error && err.message.includes('only for') ? 400 : 500).json({
      error: err instanceof Error ? err.message : 'Sync failed',
    })
  }
})

app.get('/api/search', async (req, res) => {
  try {
    const q = String(req.query.q ?? '')
    const results = await handleSearch(q)
    res.json(results)
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Search failed' })
  }
})

app.post('/api/request', async (req, res) => {
  try {
    const { spotifyUri, sessionId, room: roomRaw, nickname, avatarId } = req.body as {
      spotifyUri?: string
      sessionId?: string
      room?: string
      nickname?: string
      avatarId?: string
    }
    if (!spotifyUri || !sessionId || !nickname || !avatarId) {
      return res.status(400).json({ error: 'spotifyUri, sessionId, nickname, and avatarId required' })
    }
    const room = parseRoom(roomRaw)
    const result = await handleRequest(room, spotifyUri, sessionId, nickname, avatarId)
    if (!result.ok) return res.status(429).json({ error: result.error })
    res.json(result)
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Request failed' })
  }
})

app.post('/api/vote', (req, res) => {
  try {
    const { requestId, sessionId, room: roomRaw, nickname, avatarId } = req.body as {
      requestId?: number
      sessionId?: string
      room?: string
      nickname?: string
      avatarId?: string
    }
    if (!requestId || !sessionId || !nickname || !avatarId) {
      return res.status(400).json({ error: 'requestId, sessionId, nickname, and avatarId required' })
    }
    const room = parseRoom(roomRaw)
    const result = handleVote(room, requestId, sessionId, nickname, avatarId)
    if (!result.ok) return res.status(409).json({ error: result.error })
    res.json(result)
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Vote failed' })
  }
})

app.post('/api/vote-skip', async (req, res) => {
  try {
    const { sessionId, room: roomRaw, nickname, avatarId } = req.body as {
      sessionId?: string
      room?: string
      nickname?: string
      avatarId?: string
    }
    if (!sessionId || !nickname || !avatarId) {
      return res.status(400).json({ error: 'sessionId, nickname, and avatarId required' })
    }
    const room = parseRoom(roomRaw)
    const result = await handleVoteSkip(room, sessionId, nickname, avatarId)
    if (!result.ok) return res.status(409).json({ error: result.error })
    res.json(result)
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

app.post('/api/ensure-live', async (req, res) => {
  try {
    const room = parseRoom(req.body?.room ?? req.query.room)
    await ensureRoomLive(room)
    res.json({ live: true, paused: false })
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Ensure live failed' })
  }
})

app.post('/api/toggle-play', async (req, res) => {
  try {
    const room = parseRoom(req.body?.room ?? req.query.room)
    await ensureRoomLive(room)
    res.json({ live: true, paused: false })
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Toggle failed' })
  }
})

const wss = new WebSocketServer({ server, path: '/api/live' })

interface LiveSocket extends WebSocket {
  room?: Room
  sessionId?: string
}

const PRESENCE_GRACE_MS = 8_000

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

function handlePresenceMessage(room: Room, msg: {
  type?: string
  sessionId?: string
  nickname?: string
  avatarId?: string
}) {
  if (msg.type === 'heartbeat' && msg.sessionId) {
    if (msg.nickname && msg.avatarId) {
      registerPresence(room, msg.sessionId, msg.nickname, msg.avatarId)
      setOnlineCount(room, 0)
    } else {
      touchPresence(room, msg.sessionId)
    }
    if (room === 'spotify') touchListener(msg.sessionId)
    return
  }
  if (msg.type === 'presence' && msg.sessionId && msg.nickname && msg.avatarId) {
    registerPresence(room, msg.sessionId, msg.nickname, msg.avatarId)
    setOnlineCount(room, 0)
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
  ws.sessionId = url.searchParams.get('session') ?? undefined
  trackSessionConnect(room, ws.sessionId)

  const clients = clientsByRoom.get(room)!
  clients.add(ws)
  setOnlineCount(room, 0)
  ws.send(JSON.stringify({ type: 'state', data: getState(room) }))

  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(String(raw)) as {
        type?: string
        sessionId?: string
        nickname?: string
        avatarId?: string
      }
      handlePresenceMessage(room, msg)
    } catch {
      // ignore malformed messages
    }
  })

  ws.on('close', () => {
    clients.delete(ws)
    trackSessionDisconnect(room, ws.sessionId, () => {
      if (ws.sessionId) {
        removePresence(room, ws.sessionId)
        void checkSkipThreshold(room)
      }
      setOnlineCount(room, 0)
      broadcastRoom(room)

      if (room === 'spotify' && ws.sessionId) {
        void unregisterDevice(ws.sessionId)
      }
    })
  })
})

initQueue()
  .then(() => {
    startPlaybackHandoffJanitor()
    startPresenceJanitor((room) => {
      void checkSkipThreshold(room)
      broadcastRoom(room)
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
