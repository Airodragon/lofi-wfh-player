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
import type {
  ChatMessage,
  Leaderboard,
  PlaybackStatus,
  PresenceMoment,
  PresenceState,
  RadioState,
  Room,
  SearchResult,
  SkipVoter,
  TopLikedTrack,
  WorkStatus,
} from '../../shared/radio'
import { CHAT_COOLDOWN_MS, CHAT_HISTORY_LIMIT } from '../../shared/radio'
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
  requestTrack: (
    track: Pick<SearchResult, 'spotifyUri' | 'title' | 'artist' | 'albumArt' | 'durationMs' | 'youtubeVideoId'>,
  ) => Promise<{ ok: boolean; error?: string; message?: string }>
  vote: (requestId: number) => Promise<{ ok: boolean; error?: string }>
  voteSkip: () => Promise<{ ok: boolean; error?: string; skipped?: boolean }>
  likeTrack: () => Promise<{ ok: boolean; error?: string }>
  unlikeTrack: () => Promise<{ ok: boolean; error?: string }>
  fetchLeaderboard: () => Promise<Leaderboard>
  fetchTopLiked: () => Promise<TopLikedTrack[]>
  sessionId: string
  nickname: string
  avatarId: string
  hasVotedSkip: boolean
  hasLiked: boolean
  isLiking: boolean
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
  messages: ChatMessage[]
  sendChat: (text: string) => void
  chatCooldownSec: number
  presenceMoment: PresenceMoment | null
  clearPresenceMoment: () => void
  workStatus: WorkStatus | null
  setWorkStatus: (status: WorkStatus | null) => void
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
  const [hasLiked, setHasLiked] = useState(false)
  const [isLiking, setIsLiking] = useState(false)
  const [skipNotice, setSkipNotice] = useState<SkipVoter[] | null>(null)
  const [skipCooldownUntil, setSkipCooldownUntil] = useState(0)
  const [skipCooldownSec, setSkipCooldownSec] = useState(0)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [chatCooldownUntil, setChatCooldownUntil] = useState(0)
  const [chatCooldownSec, setChatCooldownSec] = useState(0)
  const [presenceMoment, setPresenceMoment] = useState<PresenceMoment | null>(null)
  const [workStatus, setWorkStatusState] = useState<WorkStatus | null>(() => {
    const stored = localStorage.getItem('lofi_wfh_work_status')
    if (stored === 'focusing' || stored === 'break' || stored === 'afk') return stored
    return null
  })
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
        workStatus,
      }),
    )
  }, [sessionId, workStatus])

  const sendHeartbeat = useCallback(() => {
    const ws = wsRef.current
    if (ws?.readyState !== WebSocket.OPEN) return
    ws.send(
      JSON.stringify({
        type: 'heartbeat',
        sessionId,
        nickname: getDisplayNickname(),
        avatarId: getAvatarId(),
        workStatus,
      }),
    )
  }, [sessionId, workStatus])

  const setWorkStatus = useCallback(
    (status: WorkStatus | null) => {
      setWorkStatusState(status)
      if (status) localStorage.setItem('lofi_wfh_work_status', status)
      else localStorage.removeItem('lofi_wfh_work_status')
      const ws = wsRef.current
      if (ws?.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'work_status', workStatus: status }))
      }
    },
    [],
  )

  const clearPresenceMoment = useCallback(() => setPresenceMoment(null), [])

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

  useEffect(() => {
    if (!chatCooldownUntil) {
      setChatCooldownSec(0)
      return
    }

    const tick = () => {
      const remaining = Math.max(0, Math.ceil((chatCooldownUntil - Date.now()) / 1000))
      setChatCooldownSec(remaining)
      if (remaining === 0) setChatCooldownUntil(0)
    }

    tick()
    const id = window.setInterval(tick, 1000)
    return () => clearInterval(id)
  }, [chatCooldownUntil])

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

  const fetchChat = useCallback(() => {
    return authFetch(`/api/chat?room=${encodeURIComponent(room)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { messages?: ChatMessage[] } | null) => {
        if (data?.messages) setMessages(data.messages.slice(-CHAT_HISTORY_LIMIT))
        return data
      })
      .catch(() => null)
  }, [room])

  useEffect(() => {
    setMessages([])
    setChatCooldownUntil(0)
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
      void fetchChat()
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
            data:
              | RadioState
              | (PresenceState & { skipVoteThreshold: number })
              | { voters: SkipVoter[]; sessionId?: string }
              | ChatMessage
              | PresenceMoment
              | { error?: string; retryAfterSec?: number }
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
          if (msg.type === 'presence_moment') {
            setPresenceMoment(msg.data as PresenceMoment)
          }
          if (msg.type === 'chat_message') {
            const message = msg.data as ChatMessage
            setMessages((prev) => {
              if (prev.some((m) => m.id === message.id)) return prev
              return [...prev, message].slice(-CHAT_HISTORY_LIMIT)
            })
          }
          if (msg.type === 'chat_error') {
            const payload = msg.data as { error?: string; retryAfterSec?: number }
            if (payload.error === 'cooldown' && payload.retryAfterSec) {
              setChatCooldownUntil(Date.now() + payload.retryAfterSec * 1000)
            } else if (payload.error === 'empty' || payload.error === 'invalid') {
              setChatCooldownUntil(0)
            }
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
  }, [room, fetchState, fetchPresence, fetchChat, sendPresence, sendHeartbeat])

  useEffect(() => {
    const key = playbackKeyFrom(state)
    if (key && key !== playbackKeyRef.current) {
      playbackKeyRef.current = key
      playerPositionRef.current = null
      setLocalPosition(0)
      setHasVotedSkip(false)
      setHasLiked(false)
      if (room === 'youtube' && state.nowPlaying) {
        setPlaybackStatus('loading')
      }
      void authFetch(`/api/like?room=${encodeURIComponent(room)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data: { liked?: boolean } | null) => {
          if (data && playbackKeyRef.current === key) setHasLiked(Boolean(data.liked))
        })
        .catch(() => undefined)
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
    const res = await authFetch(`/api/search?q=${encodeURIComponent(q)}&room=${encodeURIComponent(room)}`)
    if (!res.ok) throw new Error('Search failed')
    return res.json() as Promise<SearchResult[]>
  }, [room])

  const requestTrack = useCallback(
    async (track: Pick<SearchResult, 'spotifyUri' | 'title' | 'artist' | 'albumArt' | 'durationMs' | 'youtubeVideoId'>) => {
      const res = await authFetch('/api/request', {
        method: 'POST',
        body: JSON.stringify({
          spotifyUri: track.spotifyUri,
          youtubeVideoId: track.youtubeVideoId,
          title: track.title,
          artist: track.artist,
          albumArt: track.albumArt,
          durationMs: track.durationMs,
          room,
          nickname: getDisplayNickname(),
          avatarId: getAvatarId(),
        }),
      })
      const data = (await res.json()) as { ok?: boolean; error?: string; message?: string }
      if (!res.ok) return { ok: false, error: data.error ?? 'Request failed' }
      return { ok: true, message: data.message }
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

  const likeTrack = useCallback(async () => {
    setIsLiking(true)
    try {
      const res = await authFetch('/api/like', {
        method: 'POST',
        body: JSON.stringify({ room }),
      })
      const data = (await res.json()) as { ok?: boolean; error?: string }
      if (!res.ok) return { ok: false, error: data.error ?? 'Like failed' }
      setHasLiked(true)
      return { ok: true }
    } finally {
      setIsLiking(false)
    }
  }, [room])

  const unlikeTrack = useCallback(async () => {
    setIsLiking(true)
    try {
      const res = await authFetch('/api/unlike', {
        method: 'POST',
        body: JSON.stringify({ room }),
      })
      const data = (await res.json()) as { ok?: boolean; error?: string }
      if (!res.ok) return { ok: false, error: data.error ?? 'Unlike failed' }
      setHasLiked(false)
      return { ok: true }
    } finally {
      setIsLiking(false)
    }
  }, [room])

  const fetchLeaderboard = useCallback(async () => {
    const res = await fetch(apiUrl('/api/leaderboard', { room }))
    if (!res.ok) throw new Error('Leaderboard unavailable')
    return res.json() as Promise<Leaderboard>
  }, [room])

  const fetchTopLiked = useCallback(async () => {
    const res = await fetch(apiUrl('/api/top-liked', { room }))
    if (!res.ok) throw new Error('Top liked unavailable')
    return res.json() as Promise<TopLikedTrack[]>
  }, [room])

  const sendChat = useCallback(
    (text: string) => {
      const ws = wsRef.current
      if (ws?.readyState !== WebSocket.OPEN) return
      if (chatCooldownUntil > Date.now()) return
      const trimmed = text.replace(/\s+/g, ' ').trim()
      if (!trimmed) return
      setChatCooldownUntil(Date.now() + CHAT_COOLDOWN_MS)
      ws.send(
        JSON.stringify({
          type: 'chat_send',
          sessionId,
          nickname: getDisplayNickname(),
          avatarId: getAvatarId(),
          text: trimmed,
        }),
      )
    },
    [sessionId, chatCooldownUntil],
  )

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
      likeTrack,
      unlikeTrack,
      fetchLeaderboard,
      fetchTopLiked,
      sessionId,
      nickname,
      avatarId,
      hasVotedSkip,
      hasLiked,
      isLiking,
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
      messages,
      sendChat,
      chatCooldownSec,
      presenceMoment,
      clearPresenceMoment,
      workStatus,
      setWorkStatus,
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
      likeTrack,
      unlikeTrack,
      fetchLeaderboard,
      fetchTopLiked,
      sessionId,
      nickname,
      avatarId,
      hasVotedSkip,
      hasLiked,
      isLiking,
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
      messages,
      sendChat,
      chatCooldownSec,
      presenceMoment,
      clearPresenceMoment,
      workStatus,
      setWorkStatus,
    ],
  )

  return <RadioContext.Provider value={value}>{children}</RadioContext.Provider>
}

export function useRadio() {
  const ctx = useContext(RadioContext)
  if (!ctx) throw new Error('useRadio must be used within RadioProvider')
  return ctx
}
