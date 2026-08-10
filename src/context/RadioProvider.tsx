import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import type { RadioState, SearchResult } from '../../shared/radio'
import { apiUrl, wsUrl } from '../lib/api'

const SESSION_KEY = 'lofi_wfh_session'

function getSessionId(): string {
  let id = localStorage.getItem(SESSION_KEY)
  if (!id) {
    id = crypto.randomUUID()
    localStorage.setItem(SESSION_KEY, id)
  }
  return id
}

interface RadioContextValue {
  state: RadioState
  connected: boolean
  error: string | null
  search: (q: string) => Promise<SearchResult[]>
  requestTrack: (spotifyUri: string) => Promise<{ ok: boolean; error?: string }>
  vote: (requestId: number) => Promise<{ ok: boolean; error?: string }>
  togglePlay: () => Promise<void>
  skip: () => Promise<void>
  sessionId: string
  localPosition: number
  playerConnected: boolean
  setPlayerConnected: (connected: boolean) => void
  updateLocalPosition: (ms: number) => void
}

const defaultState: RadioState = {
  nowPlaying: null,
  startedAt: null,
  paused: false,
  queue: [],
  onlineCount: 0,
}

const RadioContext = createContext<RadioContextValue | null>(null)

export function RadioProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<RadioState>(defaultState)
  const [connected, setConnected] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [localPosition, setLocalPosition] = useState(0)
  const [playerConnected, setPlayerConnected] = useState(false)
  const sessionId = useMemo(() => getSessionId(), [])
  const wsRef = useRef<WebSocket | null>(null)
  const playerConnectedRef = useRef(false)

  useEffect(() => {
    playerConnectedRef.current = playerConnected
  }, [playerConnected])

  const updateLocalPosition = useCallback((ms: number) => {
    setLocalPosition(ms)
  }, [])

  useEffect(() => {
    let ws: WebSocket | null = null
    let retryTimer: number | null = null

    const fetchState = () => {
      fetch(apiUrl('/api/state'))
        .then((r) => r.json())
        .then((data: RadioState) => {
          setState(data)
          setError(null)
        })
        .catch(() => setError('Radio server offline'))
    }

    const connectWs = () => {
      ws = new WebSocket(wsUrl('/api/live'))
      wsRef.current = ws

      ws.onopen = () => setConnected(true)
      ws.onclose = () => {
        setConnected(false)
        retryTimer = window.setTimeout(connectWs, 3000)
      }
      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data) as { type: string; data: RadioState }
          if (msg.type === 'state') setState(msg.data)
        } catch {
          // ignore
        }
      }
    }

    fetchState()
    connectWs()

    return () => {
      if (retryTimer) clearTimeout(retryTimer)
      ws?.close()
    }
  }, [])

  // Fallback progress when Spotify SDK is not connected yet
  useEffect(() => {
    if (playerConnectedRef.current) return
    if (!state.nowPlaying || state.paused || !state.startedAt) {
      setLocalPosition(0)
      return
    }

    const update = () => {
      const pos = Date.now() - (state.startedAt ?? Date.now())
      setLocalPosition(Math.min(pos, state.nowPlaying?.durationMs ?? 0))
    }
    update()
    const id = setInterval(update, 1000)
    return () => clearInterval(id)
  }, [state.nowPlaying, state.startedAt, state.paused, playerConnected])

  const search = useCallback(async (q: string) => {
    const res = await fetch(apiUrl(`/api/search?q=${encodeURIComponent(q)}`))
    if (!res.ok) throw new Error('Search failed')
    return res.json() as Promise<SearchResult[]>
  }, [])

  const requestTrack = useCallback(
    async (spotifyUri: string) => {
      const res = await fetch(apiUrl('/api/request'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ spotifyUri, sessionId }),
      })
      const data = (await res.json()) as { ok?: boolean; error?: string }
      if (!res.ok) return { ok: false, error: data.error ?? 'Request failed' }
      return { ok: true }
    },
    [sessionId],
  )

  const vote = useCallback(
    async (requestId: number) => {
      const res = await fetch(apiUrl('/api/vote'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requestId, sessionId }),
      })
      const data = (await res.json()) as { ok?: boolean; error?: string }
      if (!res.ok) return { ok: false, error: data.error ?? 'Vote failed' }
      return { ok: true }
    },
    [sessionId],
  )

  const togglePlay = useCallback(async () => {
    await fetch(apiUrl('/api/toggle-play'), { method: 'POST' })
  }, [])

  const skip = useCallback(async () => {
    await fetch(apiUrl('/api/skip'), { method: 'POST' })
  }, [])

  const value = useMemo(
    () => ({
      state,
      connected,
      error,
      search,
      requestTrack,
      vote,
      togglePlay,
      skip,
      sessionId,
      localPosition,
      playerConnected,
      setPlayerConnected,
      updateLocalPosition,
    }),
    [
      state,
      connected,
      error,
      search,
      requestTrack,
      vote,
      togglePlay,
      skip,
      sessionId,
      localPosition,
      playerConnected,
      updateLocalPosition,
    ],
  )

  return <RadioContext.Provider value={value}>{children}</RadioContext.Provider>
}

export function useRadio() {
  const ctx = useContext(RadioContext)
  if (!ctx) throw new Error('useRadio must be used within RadioProvider')
  return ctx
}
