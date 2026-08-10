import { useEffect, useState } from 'react'
import { useRadio } from '../context/RadioProvider'
import { spotifyPlayerManager } from '../lib/spotify/playerManager'

export function SpotifyPlayer() {
  const { setPlayerConnected, updateLocalPosition } = useRadio()
  const [needsInteraction, setNeedsInteraction] = useState(true)
  const [sdkReady, setSdkReady] = useState(false)
  const [playerError, setPlayerError] = useState<string | null>(null)
  const [isStarting, setIsStarting] = useState(false)

  useEffect(() => {
    let mounted = true

    spotifyPlayerManager
      .ensureReady()
      .then(() => {
        if (mounted) {
          setSdkReady(true)
          setPlayerConnected(true)
        }
      })
      .catch((err) => {
        if (mounted) {
          setPlayerError(err instanceof Error ? err.message : 'Spotify connection failed')
        }
      })

    const unsubscribe = spotifyPlayerManager.onPosition((positionMs) => {
      updateLocalPosition(positionMs)
    })

    return () => {
      mounted = false
      unsubscribe()
    }
  }, [setPlayerConnected, updateLocalPosition])

  const startListening = async () => {
    setIsStarting(true)
    setPlayerError(null)

    try {
      await spotifyPlayerManager.activateAndStart()
      setSdkReady(true)
      setPlayerConnected(true)
      setNeedsInteraction(false)
    } catch (err) {
      setPlayerError(err instanceof Error ? err.message : 'Tap again to enable audio')
    } finally {
      setIsStarting(false)
    }
  }

  if (!needsInteraction) return null

  return (
    <>
      <button
        type="button"
        onClick={startListening}
        disabled={isStarting}
        className="absolute inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-sm transition hover:bg-black/40 disabled:cursor-wait"
      >
        <span className="glass rounded-full px-6 py-3 text-sm font-medium text-white">
          {isStarting
            ? 'Starting…'
            : sdkReady
              ? 'Tap to start listening'
              : 'Connecting to Spotify…'}
        </span>
      </button>
      {playerError && (
        <div className="absolute bottom-32 left-1/2 z-[60] max-w-sm -translate-x-1/2 rounded-full bg-red-900/80 px-4 py-2 text-center text-xs text-red-100">
          {playerError}
        </div>
      )}
    </>
  )
}
