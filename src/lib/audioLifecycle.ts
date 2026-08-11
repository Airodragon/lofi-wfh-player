import type { Room } from '../../shared/radio'
import { spotifyPlayerManager } from './spotify/playerManager'

type StopFn = () => void | Promise<void>

let youtubeStop: StopFn | null = null

export function registerYouTubeStop(fn: StopFn): () => void {
  youtubeStop = fn
  return () => {
    if (youtubeStop === fn) youtubeStop = null
  }
}

export async function stopAllPlayback(room?: Room): Promise<void> {
  if (room === 'youtube') {
    if (youtubeStop) {
      try {
        await youtubeStop()
      } catch {
        // ignore teardown errors
      }
    }
    return
  }

  if (room === 'spotify') {
    await spotifyPlayerManager.stop()
    return
  }

  // Leaving app / unknown — stop both
  await spotifyPlayerManager.stop()
  if (youtubeStop) {
    try {
      await youtubeStop()
    } catch {
      // ignore teardown errors
    }
  }
}
