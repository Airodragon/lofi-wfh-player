import { useCallback, useEffect, useRef, useState } from 'react'
import { useRadio } from '../context/RadioProvider'
import { spotifyPlayerManager } from '../lib/spotify/playerManager'

interface SpotifyPlayerProps {
  onSwitchRoom: () => void
}

function isConnectionError(message: string): boolean {
  const lower = message.toLowerCase()
  return (
    lower.includes('timed out') ||
    lower.includes('failed to load') ||
    lower.includes('connection') ||
    lower.includes('vpn') ||
    lower.includes('authentication')
  )
}

export function SpotifyPlayer({ onSwitchRoom }: SpotifyPlayerProps) {
  const {
    sessionId,
    state,
    setPlayerConnected,
    setPlaybackStatus,
    registerResync,
  } = useRadio()
  const [needsInteraction, setNeedsInteraction] = useState(true)
  const [playerError, setPlayerError] = useState<string | null>(null)
  const [isStarting, setIsStarting] = useState(false)
  const playbackKeyRef = useRef<string | null>(null)
  const stateRef = useRef(state)
  stateRef.current = state

  const playbackKey = state.nowPlaying
    ? `${state.nowPlaying.spotifyUri}:${state.startedAt ?? 0}`
    : null

  const getSyncTarget = useCallback(
    () => ({
      spotifyUri: stateRef.current.nowPlaying?.spotifyUri ?? null,
      startedAt: stateRef.current.startedAt,
      sessionId,
      isActiveDevice: stateRef.current.activeSpotifySessionId === sessionId,
    }),
    [sessionId],
  )

  const resyncActiveDevice = useCallback(() => {
    const target = getSyncTarget()
    if (!target.isActiveDevice) return
    void spotifyPlayerManager.syncToServer(target)
  }, [getSyncTarget])

  useEffect(() => {
    const unsubPlayback = spotifyPlayerManager.onPlaybackState((paused) => {
      setPlaybackStatus(paused ? 'buffering' : 'playing')
    })

    return () => {
      unsubPlayback()
      spotifyPlayerManager.stopSyncLoop()
      void spotifyPlayerManager.stop()
      setPlayerConnected(false)
    }
  }, [setPlayerConnected, setPlaybackStatus])

  useEffect(() => {
    if (needsInteraction) return

    spotifyPlayerManager.startSyncLoop(getSyncTarget)
    return () => spotifyPlayerManager.stopSyncLoop()
  }, [needsInteraction, sessionId, getSyncTarget])

  useEffect(() => registerResync(resyncActiveDevice), [registerResync, resyncActiveDevice])

  useEffect(() => {
    if (needsInteraction || !playbackKey || playbackKey === playbackKeyRef.current) return
    playbackKeyRef.current = playbackKey

    if (state.activeSpotifySessionId !== sessionId) return

    setPlaybackStatus('loading')
    void spotifyPlayerManager.syncToServer(getSyncTarget()).finally(() => {
      setPlaybackStatus('playing')
    })
  }, [
    needsInteraction,
    playbackKey,
    sessionId,
    state.activeSpotifySessionId,
    getSyncTarget,
    setPlaybackStatus,
  ])

  const startListening = async () => {
    setIsStarting(true)
    setPlayerError(null)

    try {
      await spotifyPlayerManager.activateAndStart(sessionId)
      setPlayerConnected(true)
      setNeedsInteraction(false)
      setPlaybackStatus('playing')
      await spotifyPlayerManager.syncToServer(getSyncTarget())
    } catch (err) {
      setPlayerError(err instanceof Error ? err.message : 'Tap again to enable audio')
      setPlaybackStatus('error')
    } finally {
      setIsStarting(false)
    }
  }

  const retryConnection = async () => {
    setPlayerError(null)
    setIsStarting(true)
    try {
      await spotifyPlayerManager.stop()
      await startListening()
    } finally {
      setIsStarting(false)
    }
  }

  if (!needsInteraction) return null

  if (playerError) {
    const vpnHint = isConnectionError(playerError)

    return (
      <div className="pointer-events-none absolute inset-x-0 bottom-0 top-[calc(3.5rem+env(safe-area-inset-top))] z-50 flex items-center justify-center bg-black/25 px-4 pb-[env(safe-area-inset-bottom)]">
        <div className="glass-strong pointer-events-auto w-full max-w-md rounded-2xl p-6 text-center shadow-2xl">
          <p className="text-base font-semibold text-white">Spotify couldn&apos;t connect</p>
          <p className="mt-2 text-sm text-white/55">
            {vpnHint
              ? "VPN may block joining this room. Try the YouTube room if you can't connect."
              : playerError}
          </p>
          {!vpnHint && (
            <p className="mt-1 text-xs text-white/40">{playerError}</p>
          )}
          <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:justify-center">
            <button
              type="button"
              onClick={() => void retryConnection()}
              disabled={isStarting}
              className="rounded-full bg-white/10 px-5 py-2.5 text-sm font-medium text-white transition hover:bg-white/15 disabled:opacity-50"
            >
              {isStarting ? 'Retrying…' : 'Try again'}
            </button>
            <button
              type="button"
              onClick={onSwitchRoom}
              className="rounded-full bg-red-500/20 px-5 py-2.5 text-sm font-medium text-red-100 ring-1 ring-red-400/30 transition hover:bg-red-500/30"
            >
              Switch to YouTube room
            </button>
          </div>
          <button
            type="button"
            onClick={onSwitchRoom}
            className="mt-4 text-xs text-white/45 underline-offset-2 hover:text-white/70 hover:underline"
          >
            Or use Switch room in the top bar
          </button>
        </div>
      </div>
    )
  }

  return (
    <button
      type="button"
      onClick={() => void startListening()}
      disabled={isStarting}
      className="absolute inset-x-0 bottom-0 top-[calc(3.5rem+env(safe-area-inset-top))] z-50 flex items-center justify-center bg-black/15 transition hover:bg-black/25 active:bg-black/30 disabled:cursor-wait"
    >
      <span className="glass rounded-full px-6 py-3 text-sm font-medium text-white">
        {isStarting ? 'Connecting to Spotify…' : 'Tap to join the live stream'}
      </span>
    </button>
  )
}
