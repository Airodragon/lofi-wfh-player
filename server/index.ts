import express from 'express'
import cors from 'cors'
import { createServer } from 'http'
import { WebSocketServer, WebSocket } from 'ws'
import {
  getState,
  handleRequest,
  handleSearch,
  handleVote,
  initQueue,
  setBroadcast,
  setOnlineCount,
  skipTrack,
  togglePause,
} from './queue.js'
import { getAccessToken } from './spotify.js'
import { registerDevice } from './playback.js'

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

const clients = new Set<WebSocket>()

function broadcastState() {
  const state = getState()
  const payload = JSON.stringify({ type: 'state', data: state })
  for (const client of clients) {
    if (client.readyState === WebSocket.OPEN) client.send(payload)
  }
}

setBroadcast(broadcastState)

app.get('/api/health', (_req, res) => {
  res.json({ ok: true })
})

app.get('/api/state', (_req, res) => {
  res.json(getState())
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
    const { deviceId } = req.body as { deviceId?: string }
    if (!deviceId) return res.status(400).json({ error: 'deviceId required' })
    await registerDevice(deviceId)
    res.json({ ok: true })
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Registration failed' })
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
    const { spotifyUri, sessionId } = req.body as { spotifyUri?: string; sessionId?: string }
    if (!spotifyUri || !sessionId) {
      return res.status(400).json({ error: 'spotifyUri and sessionId required' })
    }
    const result = await handleRequest(spotifyUri, sessionId)
    if (!result.ok) return res.status(429).json({ error: result.error })
    res.json(result)
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Request failed' })
  }
})

app.post('/api/vote', (req, res) => {
  try {
    const { requestId, sessionId } = req.body as { requestId?: number; sessionId?: string }
    if (!requestId || !sessionId) {
      return res.status(400).json({ error: 'requestId and sessionId required' })
    }
    const result = handleVote(requestId, sessionId)
    if (!result.ok) return res.status(409).json({ error: result.error })
    res.json(result)
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Vote failed' })
  }
})

app.post('/api/skip', async (_req, res) => {
  try {
    await skipTrack()
    res.json({ ok: true })
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Skip failed' })
  }
})

app.post('/api/toggle-play', async (_req, res) => {
  try {
    const isPaused = await togglePause()
    res.json({ paused: isPaused })
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Toggle failed' })
  }
})

const wss = new WebSocketServer({ server, path: '/api/live' })

wss.on('connection', (ws) => {
  clients.add(ws)
  setOnlineCount(clients.size)
  ws.send(JSON.stringify({ type: 'state', data: getState() }))

  ws.on('close', () => {
    clients.delete(ws)
    setOnlineCount(clients.size)
  })
})

initQueue()
  .then(() => {
    console.log('Radio queue ready')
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
