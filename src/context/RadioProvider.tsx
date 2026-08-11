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
import type { Leaderboard, PlaybackStatus, RadioState, Room, SearchResult, SkipVoter } from '../../shared/radio'
import { apiUrl, wsUrl } from '../lib/api'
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

  useEffect(() => {
    let ws: WebSocket | null = null
    let retryTimer: number | null = null
    let heartbeatTimer: number | null = null

    const connectWs = () => {
      ws = new WebSocket(wsUrl('/api/live', { room, session: sessionId }))
      wsRef.current = ws

      ws.onopen = () => {
        setConnected(true)
        fetchState()
        sendPresence()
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
            data: RadioState | { voters: SkipVoter[] }
          }
          if (msg.type === 'state') setState(msg.data as RadioState)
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

    heartbeatTimer = window.setInterval(() => {
      sendHeartbeat()
    }, 10_000)

    return () => {
      if (retryTimer) clearTimeout(retryTimer)
      if (heartbeatTimer) clearInterval(heartbeatTimer)
      ws?.close()
      wsRef.current = null
    }
  }, [room, sessionId, fetchState, sendPresence, sendHeartbeat])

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

      // YouTube room: everyone sees the same server clock.
      // Spotify room: active listener's SDK position when available.
      if (room === 'spotify') {
        const player = playerPositionRef.current
        if (player && Date.now() - player.at < 5000) {
          const pos = player.ms + (Date.now() - player.at)
          setLocalPosition(Math.min(pos, max))
          return
        }
      }

      setLocalPosition(Math.min(serverPos, max))
    }

    tick()
    const id = setInterval(tick, 1000)
    return () => clearInterval(id)
  }, [state.nowPlaying, state.startedAt, state.positionMs, room])

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        fetchState().then(() => {
          sendPresence()
          resyncFnRef.current?.()
        })
      }
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [fetchState, sendPresence])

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
        body: JSON.stringify({
          spotifyUri,
          sessionId,
          room,
          nickname: getDisplayNickname(),
          avatarId: getAvatarId(),
        }),
      })
      const data = (await res.json()) as { ok?: boolean; error?: string }
      if (!res.ok) return { ok: false, error: data.error ?? 'Request failed' }
      return { ok: true }
    },
    [sessionId, room],
  )

  const vote = useCallback(
    async (requestId: number) => {
      const res = await fetch(apiUrl('/api/vote'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requestId,
          sessionId,
          room,
          nickname: getDisplayNickname(),
          avatarId: getAvatarId(),
        }),
      })
      const data = (await res.json()) as { ok?: boolean; error?: string }
      if (!res.ok) return { ok: false, error: data.error ?? 'Vote failed' }
      return { ok: true }
    },
    [sessionId, room],
  )

  const voteSkip = useCallback(async () => {
    setIsVotingSkip(true)
    try {
      const res = await fetch(apiUrl('/api/vote-skip'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId,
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
  }, [sessionId, room])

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
