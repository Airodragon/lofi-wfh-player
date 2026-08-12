import { useEffect, useRef, useState } from 'react'
import { YOUTUBE_DEFAULT_VIDEO_ID } from '../../shared/radio'
import { useRadio } from '../context/RadioProvider'
import { registerYouTubeStop } from '../lib/audioLifecycle'

declare global {
  interface Window {
    YT: {
      Player: new (
        element: HTMLElement,
        config: {
          height: string
          width: string
          videoId?: string
          playerVars: Record<string, number | string>
          events: {
            onReady?: (e: { target: YTPlayer }) => void
            onStateChange?: (e: { data: number; target: YTPlayer }) => void
            onError?: (e: { data: number }) => void
          }
        },
      ) => YTPlayer
      PlayerState: {
        UNSTARTED: number
        ENDED: number
        PLAYING: number
        PAUSED: number
        BUFFERING: number
        CUED: number
      }
    }
    onYouTubeIframeAPIReady: () => void
  }
}

interface YTPlayer {
  playVideo: () => void
  pauseVideo: () => void
  stopVideo: () => void
  seekTo: (seconds: number, allowSeekAhead: boolean) => void
  getCurrentTime: () => number
  loadVideoById: (
    videoIdOrOptions: string | { videoId: string; startSeconds?: number; suggestedQuality?: string },
    startSeconds?: number,
  ) => void
  setPlaybackQuality: (quality: string) => void
  getPlaybackQuality: () => string
  setVolume: (volume: number) => void
  destroy: () => void
}

const PLAYER_WIDTH = '1280'
const PLAYER_HEIGHT = '720'
const QUALITY_LADDER = ['highres', 'hd1080', 'hd720'] as const
const LOW_QUALITIES = new Set(['tiny', 'small', 'medium', 'unknown'])

function loadYouTubeApi(): Promise<void> {
  return new Promise((resolve, reject) => {
    if (window.YT?.Player) {
      resolve()
      return
    }

    const previous = window.onYouTubeIframeAPIReady
    window.onYouTubeIframeAPIReady = () => {
      previous?.()
      resolve()
    }

    if (!document.querySelector('script[src="https://www.youtube.com/iframe_api"]')) {
      const script = document.createElement('script')
      script.src = 'https://www.youtube.com/iframe_api'
      script.onerror = () => reject(new Error('YouTube SDK failed to load'))
      document.body.appendChild(script)
    }
  })
}

function expectedOffsetSec(startedAt: number | null, durationMs: number, loop: boolean): number {
  if (!startedAt) return 0
  const elapsedSec = Math.max(0, Math.floor((Date.now() - startedAt) / 1000))
  if (!loop || durationMs <= 0) return elapsedSec
  const durationSec = Math.max(1, Math.floor(durationMs / 1000))
  return elapsedSec % durationSec
}

function applyBestQuality(player: YTPlayer) {
  try {
    player.setVolume(100)
  } catch {
    // player not ready
  }

  for (const quality of QUALITY_LADDER) {
    try {
      player.setPlaybackQuality(quality)
      const current = player.getPlaybackQuality()
      if (current && !LOW_QUALITIES.has(current)) return
    } catch {
      // quality API unavailable
    }
  }
}

export function YouTubePlayer() {
  const { state, setPlayerConnected, setPlaybackStatus, registerResync } = useRadio()

  const containerRef = useRef<HTMLDivElement>(null)
  const playerRef = useRef<YTPlayer | null>(null)
  const loadedKeyRef = useRef<string | null>(null)
  const shouldPlayRef = useRef(false)
  const loadTimeoutRef = useRef<number | null>(null)

  const [needsInteraction, setNeedsInteraction] = useState(true)
  const [ready, setReady] = useState(false)
  const [playerError, setPlayerError] = useState<string | null>(null)
  const [isStarting, setIsStarting] = useState(false)

  const playbackKey = state.nowPlaying
    ? `${state.nowPlaying.spotifyUri}:${state.startedAt}`
    : null
  const videoId = state.nowPlaying?.youtubeVideoId ?? null
  const durationMs = state.nowPlaying?.durationMs ?? 0
  const isDefaultLoop =
    state.queue.length === 0 &&
    !!state.nowPlaying?.spotifyUri.startsWith('youtube:') &&
    (videoId === YOUTUBE_DEFAULT_VIDEO_ID ||
      state.nowPlaying.spotifyUri === `youtube:${YOUTUBE_DEFAULT_VIDEO_ID}`)

  const seekToRoom = () => {
    const player = playerRef.current
    if (!player || !state.startedAt) return
    try {
      player.seekTo(expectedOffsetSec(state.startedAt, durationMs, isDefaultLoop), true)
    } catch {
      // player not ready
    }
  }

  const loadCurrentTrack = () => {
    const player = playerRef.current
    if (!player || !ready || !playbackKey || !videoId) return

    const loadKey = isDefaultLoop ? videoId : playbackKey
    if (loadedKeyRef.current === loadKey) return

    loadedKeyRef.current = loadKey
    setPlaybackStatus('loading')
    setPlayerError(null)

    if (loadTimeoutRef.current) clearTimeout(loadTimeoutRef.current)
    loadTimeoutRef.current = window.setTimeout(() => {
      setPlaybackStatus('error')
      setPlayerError('Track took too long to load — tap to retry')
    }, 12_000)

    player.loadVideoById({
      videoId,
      startSeconds: expectedOffsetSec(state.startedAt, durationMs, isDefaultLoop),
      suggestedQuality: 'highres',
    })
    applyBestQuality(player)

    if (shouldPlayRef.current) {
      window.setTimeout(() => {
        if (shouldPlayRef.current) {
          player.playVideo()
          applyBestQuality(player)
        }
      }, 500)
    }
  }

  useEffect(() => {
    shouldPlayRef.current = !needsInteraction
  }, [needsInteraction])

  useEffect(() => {
    return registerYouTubeStop(() => {
      if (loadTimeoutRef.current) clearTimeout(loadTimeoutRef.current)
      try {
        playerRef.current?.stopVideo()
        playerRef.current?.destroy()
      } catch {
        // ignore
      }
      playerRef.current = null
      loadedKeyRef.current = null
      setPlayerConnected(false)
    })
  }, [setPlayerConnected])

  useEffect(() => {
    let mounted = true

    loadYouTubeApi()
      .then(() => {
        if (!mounted || !containerRef.current || playerRef.current) return

        playerRef.current = new window.YT.Player(containerRef.current, {
          height: PLAYER_HEIGHT,
          width: PLAYER_WIDTH,
          playerVars: {
            autoplay: 0,
            controls: 0,
            disablekb: 1,
            fs: 0,
            modestbranding: 1,
            rel: 0,
            playsinline: 1,
            loop: 1,
            playlist: YOUTUBE_DEFAULT_VIDEO_ID,
            suggestedQuality: 'highres',
          },
          events: {
            onReady: (event) => {
              applyBestQuality(event.target)
              setReady(true)
              setPlayerConnected(true)
            },
            onError: () => {
              setPlaybackStatus('error')
              setPlayerError('YouTube playback error — tap to retry')
            },
            onStateChange: (event) => {
              const YT = window.YT
              if (event.data === YT.PlayerState.BUFFERING) {
                setPlaybackStatus('buffering')
              }
              if (event.data === YT.PlayerState.PLAYING) {
                if (loadTimeoutRef.current) clearTimeout(loadTimeoutRef.current)
                setPlaybackStatus('playing')
                applyBestQuality(event.target)
                window.setTimeout(() => applyBestQuality(event.target), 1500)
              }
              if (event.data === YT.PlayerState.PAUSED && shouldPlayRef.current) {
                event.target.playVideo()
              }
              if (event.data === YT.PlayerState.ENDED && shouldPlayRef.current) {
                event.target.seekTo(0, true)
                event.target.playVideo()
              }
              if (event.data === YT.PlayerState.CUED) {
                if (loadTimeoutRef.current) clearTimeout(loadTimeoutRef.current)
                if (shouldPlayRef.current) {
                  setPlaybackStatus('buffering')
                  event.target.playVideo()
                }
              }
            },
          },
        })
      })
      .catch((err) => {
        setPlayerError(err instanceof Error ? err.message : 'YouTube player failed to load')
        setPlaybackStatus('error')
      })

    return () => {
      mounted = false
      if (loadTimeoutRef.current) clearTimeout(loadTimeoutRef.current)
      try {
        playerRef.current?.stopVideo()
        playerRef.current?.destroy()
      } catch {
        // ignore
      }
      playerRef.current = null
      setPlayerConnected(false)
    }
  }, [setPlayerConnected, setPlaybackStatus])

  useEffect(() => registerResync(seekToRoom), [registerResync, state.startedAt, ready, needsInteraction])

  useEffect(() => {
    if (!needsInteraction) loadCurrentTrack()
  }, [playbackKey, videoId, ready, needsInteraction, state.startedAt, isDefaultLoop, durationMs])

  useEffect(() => {
    if (!ready || needsInteraction || !state.startedAt) return

    const id = setInterval(() => {
      const player = playerRef.current
      if (!player) return
      try {
        const expected = expectedOffsetSec(state.startedAt, durationMs, isDefaultLoop)
        const current = player.getCurrentTime()
        if (current > 0 && Math.abs(current - expected) > 4) {
          player.seekTo(expected, true)
        }
      } catch {
        // player not ready
      }
    }, 5000)

    return () => clearInterval(id)
  }, [state.startedAt, ready, needsInteraction, durationMs, isDefaultLoop])

  const startPlayback = async () => {
    setIsStarting(true)
    setPlayerError(null)

    try {
      setNeedsInteraction(false)
      shouldPlayRef.current = true
      loadedKeyRef.current = null
      loadCurrentTrack()
    } catch (err) {
      setPlayerError(err instanceof Error ? err.message : 'Could not start playback')
      setPlaybackStatus('error')
    } finally {
      setIsStarting(false)
    }
  }

  const overlayLabel = !ready
    ? 'Connecting to YouTube…'
    : isStarting
      ? 'Tuning in…'
      : 'Tap to join the live stream'

  return (
    <>
      <div
        ref={containerRef}
        className="pointer-events-none fixed -left-[1400px] -top-[800px] h-[720px] w-[1280px] overflow-hidden opacity-0"
        aria-hidden
      />
      {needsInteraction ? (
        <button
          type="button"
          onClick={startPlayback}
          disabled={isStarting || !ready}
          className="absolute inset-x-0 bottom-0 top-14 z-50 flex items-center justify-center bg-black/15 transition hover:bg-black/25 disabled:cursor-wait"
        >
          <span className="glass rounded-full px-6 py-3 text-sm font-medium text-white">
            {overlayLabel}
          </span>
        </button>
      ) : (
        !videoId &&
        state.nowPlaying && (
          <div className="absolute bottom-32 left-1/2 z-20 max-w-sm -translate-x-1/2 rounded-full bg-amber-900/80 px-4 py-2 text-center text-xs text-amber-100">
            No YouTube match for this track — try skipping or request another song
          </div>
        )
      )}
      {playerError && (
        <button
          type="button"
          onClick={startPlayback}
          className="absolute bottom-32 left-1/2 z-[60] max-w-sm -translate-x-1/2 rounded-full bg-red-900/80 px-4 py-2 text-center text-xs text-red-100 hover:bg-red-900"
        >
          {playerError}
        </button>
      )}
    </>
  )
}
