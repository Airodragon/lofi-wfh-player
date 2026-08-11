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
import type { Leaderboard, PlaybackStatus, PresenceState, RadioState, Room, SearchResult, SkipVoter } from '../../shared/radio'
import { apiUrl, wsUrl, authFetch, getAuthToken } from '../lib/api'
import { getIdentity, getDisplayNickname, getAvatarId } from '../lib/identity'

function playbackKeyFrom(state: RadioState): string | null {
  if (!state.nowPlaying) return null
  return `${state.nowPlaying.spotifyUri}:${state.startedAt ?? 0}`
}

function computeExpectedPosition(state: RadioState): number {
  if (!state.startedAt) return 0
  return Math.max(0, Date.now() - state.startedAt)
}

interface RadioContextValue {
  room: Room
  state: RadioState
  connected: boolean
  error: string | null
  search: (q: string) => Promise<SearchResult[]>
  requestTrack: (spotifyUri: string) => Promise<{ ok: boolean; error?: string }>
  vote: (requestId: number) => Promise<{ ok: boolean; error?: string }>
  voteSkip: () => Promise<{ ok: boolean; error?: string; skipped?: boolean }>
  fetchLeaderboard: () => Promise<Leaderboard>
  sessionId: string
  nickname: string
  avatarId: string
  hasVotedSkip: boolean
  localPosition: number
  playerConnected: boolean
  playbackStatus: PlaybackStatus
  isVotingSkip: boolean
  setPlayerConnected: (connected: boolean) => void
  setPlaybackStatus: (status: PlaybackStatus) => void
  updateLocalPosition: (ms: number) => void
  registerResync: (fn: () => void) => () => void
  resync: () => void
  refreshIdentity: () => void
  skipNotice: SkipVoter[] | null
  clearSkipNotice: () => void
  skipCooldownSec: number
}

const defaultState: RadioState = {
  nowPlaying: null,
  startedAt: null,
  positionMs: null,
  paused: false,
  queue: [],
  onlineCount: 0,
  listeners: [],
  skipVoteCount: 0,
  skipVoteThreshold: 1,
  activeSpotifySessionId: null,
}

const SKIP_COOLDOWN_MS = 5 * 60 * 1000
const HEARTBEAT_MS = 5_000
const PRESENCE_POLL_MS = 15_000

function mergePresence(prev: RadioState, presence: PresenceState & { skipVoteThreshold: number }): RadioState {
  return {
    ...prev,
    onlineCount: presence.onlineCount,
    listeners: presence.listeners,
    skipVoteThreshold: presence.skipVoteThreshold,
  }
}

function parseSkipCooldownError(error: string): number | null {
  const match = error.match(/^Wait (\d+)s before skipping again$/)
  if (!match) return null
  return Number(match[1])
}

const RadioContext = createContext<RadioContextValue | null>(null)

export function RadioProvider({ room, children }: { room: Room; children: ReactNode }) {
  const identity = useMemo(() => getIdentity(), [])
  const [state, setState] = useState<RadioState>(defaultState)
  const [connected, setConnected] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [localPosition, setLocalPosition] = useState(0)
  const [playerConnected, setPlayerConnected] = useState(false)
  const [playbackStatus, setPlaybackStatus] = useState<PlaybackStatus>('idle')
  const [isVotingSkip, setIsVotingSkip] = useState(false)
  const [hasVotedSkip, setHasVotedSkip] = useState(false)
  const [skipNotice, setSkipNotice] = useState<SkipVoter[] | null>(null)
  const [skipCooldownUntil, setSkipCooldownUntil] = useState(0)
  const [skipCooldownSec, setSkipCooldownSec] = useState(0)
  const [nickname, setNickname] = useState(identity.nickname)
  const [avatarId] = useState(identity.avatarId)
  const sessionId = identity.sessionId
  const playbackKeyRef = useRef<string | null>(null)
  const resyncFnRef = useRef<(() => void) | null>(null)
  const stateRef = useRef(state)
  const wsRef = useRef<WebSocket | null>(null)
  const playerPositionRef = useRef<{ ms: number; at: number } | null>(null)
  stateRef.current = state

  const sendPresence = useCallback(() => {
    const ws = wsRef.current
    if (ws?.readyState !== WebSocket.OPEN) return
    ws.send(
      JSON.stringify({
        type: 'presence',
        sessionId,
        nickname: getDisplayNickname(),
        avatarId: getAvatarId(),
      }),
    )
  }, [sessionId])

  const sendHeartbeat = useCallback(() => {
    const ws = wsRef.current
    if (ws?.readyState !== WebSocket.OPEN) return
    ws.send(
      JSON.stringify({
        type: 'heartbeat',
        sessionId,
        nickname: getDisplayNickname(),
        avatarId: getAvatarId(),
      }),
    )
  }, [sessionId])

  const refreshIdentity = useCallback(() => {
    setNickname(getDisplayNickname())
    sendPresence()
  }, [sendPresence])

  const updateLocalPosition = useCallback((ms: number) => {
    playerPositionRef.current = { ms, at: Date.now() }
    setLocalPosition(ms)
  }, [])

  const registerResync = useCallback((fn: () => void) => {
    resyncFnRef.current = fn
    return () => {
      if (resyncFnRef.current === fn) resyncFnRef.current = null
    }
  }, [])

  const resync = useCallback(() => {
    resyncFnRef.current?.()
  }, [])

  const clearSkipNotice = useCallback(() => setSkipNotice(null), [])

  useEffect(() => {
    if (!skipCooldownUntil) {
      setSkipCooldownSec(0)
      return
    }

    const tick = () => {
      const remaining = Math.max(0, Math.ceil((skipCooldownUntil - Date.now()) / 1000))
      setSkipCooldownSec(remaining)
      if (remaining === 0) setSkipCooldownUntil(0)
    }

    tick()
    const id = window.setInterval(tick, 1000)
    return () => clearInterval(id)
  }, [skipCooldownUntil])

  const fetchState = useCallback(() => {
    return fetch(apiUrl('/api/state', { room }))
      .then((r) => r.json())
      .then((data: RadioState) => {
        setState(data)
        setError(null)
        return data
      })
      .catch(() => {
        setError('Radio server offline')
        return null
      })
  }, [room])

  const fetchPresence = useCallback(() => {
    return fetch(apiUrl('/api/presence', { room }))
      .then((r) => r.json())
      .then((data: PresenceState & { skipVoteThreshold: number }) => {
        setState((prev) => mergePresence(prev, data))
        return data
      })
      .catch(() => null)
  }, [room])

  useEffect(() => {
    let ws: WebSocket | null = null
    let retryTimer: number | null = null
    let heartbeatTimer: number | null = null
    let authenticated = false

    const startHeartbeat = () => {
      if (heartbeatTimer) clearInterval(heartbeatTimer)
      sendHeartbeat()
      heartbeatTimer = window.setInterval(() => {
        sendHeartbeat()
      }, HEARTBEAT_MS)
    }

    const onConnected = () => {
      setConnected(true)
      fetchState()
      sendPresence()
      sendHeartbeat()
      startHeartbeat()
      void fetchPresence()
    }

    const connectWs = () => {
      authenticated = false
      ws = new WebSocket(wsUrl('/api/live', { room }))
      wsRef.current = ws

      ws.onopen = () => {
        const token = getAuthToken()
        if (!token) {
          ws?.close()
          return
        }
        ws?.send(JSON.stringify({ type: 'auth', token }))
      }
      ws.onclose = () => {
        setConnected(false)
        wsRef.current = null
        if (heartbeatTimer) clearInterval(heartbeatTimer)
        retryTimer = window.setTimeout(connectWs, 3000)
      }
      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data) as {
            type: string
            data: RadioState | PresenceState & { skipVoteThreshold: number } | { voters: SkipVoter[]; sessionId?: string }
          }
          if (msg.type === 'auth_ok') {
            authenticated = true
            onConnected()
            return
          }
          if (!authenticated) return
          if (msg.type === 'state') setState(msg.data as RadioState)
          if (msg.type === 'presence') {
            setState((prev) => mergePresence(prev, msg.data as PresenceState & { skipVoteThreshold: number }))
          }
          if (msg.type === 'skipped') {
            const payload = msg.data as { voters: SkipVoter[] }
            if (payload.voters?.length) setSkipNotice(payload.voters)
          }
        } catch {
          // ignore
        }
      }
    }

    fetchState()
    connectWs()

    return () => {
      if (retryTimer) clearTimeout(retryTimer)
      if (heartbeatTimer) clearInterval(heartbeatTimer)
      ws?.close()
      wsRef.current = null
    }
  }, [room, fetchState, fetchPresence, sendPresence, sendHeartbeat])

  useEffect(() => {
    const key = playbackKeyFrom(state)
    if (key && key !== playbackKeyRef.current) {
      playbackKeyRef.current = key
      playerPositionRef.current = null
      setLocalPosition(0)
      setHasVotedSkip(false)
      if (room === 'youtube' && state.nowPlaying) {
        setPlaybackStatus('loading')
      }
    }
  }, [state.nowPlaying, state.startedAt, room])

  useEffect(() => {
    if (!state.nowPlaying) {
      playerPositionRef.current = null
      setLocalPosition(0)
      return
    }

    const tick = () => {
      const current = stateRef.current
      const max = current.nowPlaying?.durationMs ?? 0
      const serverPos = computeExpectedPosition(current)
      setLocalPosition(Math.min(serverPos, max))
    }

    tick()
    const id = setInterval(tick, 1000)
    return () => clearInterval(id)
  }, [state.nowPlaying, state.startedAt, state.positionMs, room])

  useEffect(() => {
    const poll = () => void fetchPresence()
    poll()
    const id = window.setInterval(poll, PRESENCE_POLL_MS)
    return () => clearInterval(id)
  }, [fetchPresence])

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        fetchState().then(() => {
          sendPresence()
          sendHeartbeat()
          void fetchPresence()
          resyncFnRef.current?.()
        })
      }
    }
    const onFocus = () => {
      sendHeartbeat()
      void fetchPresence()
    }
    const onOnline = () => {
      sendPresence()
      sendHeartbeat()
      void fetchPresence()
    }

    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('focus', onFocus)
    window.addEventListener('online', onOnline)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('online', onOnline)
    }
  }, [fetchState, fetchPresence, sendPresence, sendHeartbeat])

  const search = useCallback(async (q: string) => {
    const res = await authFetch(`/api/search?q=${encodeURIComponent(q)}`)
    if (!res.ok) throw new Error('Search failed')
    return res.json() as Promise<SearchResult[]>
  }, [])

  const requestTrack = useCallback(
    async (spotifyUri: string) => {
      const res = await authFetch('/api/request', {
        method: 'POST',
        body: JSON.stringify({
          spotifyUri,
          room,
          nickname: getDisplayNickname(),
          avatarId: getAvatarId(),
        }),
      })
      const data = (await res.json()) as { ok?: boolean; error?: string }
      if (!res.ok) return { ok: false, error: data.error ?? 'Request failed' }
      return { ok: true }
    },
    [room],
  )

  const vote = useCallback(
    async (requestId: number) => {
      const res = await authFetch('/api/vote', {
        method: 'POST',
        body: JSON.stringify({
          requestId,
          room,
          nickname: getDisplayNickname(),
          avatarId: getAvatarId(),
        }),
      })
      const data = (await res.json()) as { ok?: boolean; error?: string }
      if (!res.ok) return { ok: false, error: data.error ?? 'Vote failed' }
      return { ok: true }
    },
    [room],
  )

  const voteSkip = useCallback(async () => {
    setIsVotingSkip(true)
    try {
      const res = await authFetch('/api/vote-skip', {
        method: 'POST',
        body: JSON.stringify({
          room,
          nickname: getDisplayNickname(),
          avatarId: getAvatarId(),
        }),
      })
      const data = (await res.json()) as {
        ok?: boolean
        error?: string
        skipped?: boolean
        skippedBy?: SkipVoter[]
      }
      if (!res.ok) {
        const waitSec = data.error ? parseSkipCooldownError(data.error) : null
        if (waitSec) setSkipCooldownUntil(Date.now() + waitSec * 1000)
        return { ok: false, error: data.error ?? 'Vote failed' }
      }
      setSkipCooldownUntil(Date.now() + SKIP_COOLDOWN_MS)
      setHasVotedSkip(true)
      if (data.skipped && data.skippedBy?.length) setSkipNotice(data.skippedBy)
      return { ok: true, skipped: data.skipped }
    } finally {
      setIsVotingSkip(false)
    }
  }, [room])

  const fetchLeaderboard = useCallback(async () => {
    const res = await fetch(apiUrl('/api/leaderboard', { room }))
    if (!res.ok) throw new Error('Leaderboard unavailable')
    return res.json() as Promise<Leaderboard>
  }, [room])

  const value = useMemo(
    () => ({
      room,
      state,
      connected,
      error,
      search,
      requestTrack,
      vote,
      voteSkip,
      fetchLeaderboard,
      sessionId,
      nickname,
      avatarId,
      hasVotedSkip,
      localPosition,
      playerConnected,
      playbackStatus,
      isVotingSkip,
      setPlayerConnected,
      setPlaybackStatus,
      updateLocalPosition,
      registerResync,
      resync,
      refreshIdentity,
      skipNotice,
      clearSkipNotice,
      skipCooldownSec,
    }),
    [
      room,
      state,
      connected,
      error,
      search,
      requestTrack,
      vote,
      voteSkip,
      fetchLeaderboard,
      sessionId,
      nickname,
      avatarId,
      hasVotedSkip,
      localPosition,
      playerConnected,
      playbackStatus,
      isVotingSkip,
      updateLocalPosition,
      registerResync,
      resync,
      refreshIdentity,
      skipNotice,
      clearSkipNotice,
      skipCooldownSec,
    ],
  )

  return <RadioContext.Provider value={value}>{children}</RadioContext.Provider>
}

export function useRadio() {
  const ctx = useContext(RadioContext)
  if (!ctx) throw new Error('useRadio must be used within RadioProvider')
  return ctx
}
