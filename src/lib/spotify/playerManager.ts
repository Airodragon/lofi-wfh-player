import type { SpotifyPlayer as SpotifyWebPlayer } from './types'
import { apiUrl } from '../api'

function loadSpotifySdk(): Promise<void> {
  return new Promise((resolve, reject) => {
    if (window.Spotify?.Player) {
      resolve()
      return
    }

    const timeout = window.setTimeout(() => {
      reject(new Error('Spotify SDK timed out — check your connection'))
    }, 15_000)

    const finish = () => {
      window.clearTimeout(timeout)
      resolve()
    }

    const previous = window.onSpotifyWebPlaybackSDKReady
    window.onSpotifyWebPlaybackSDKReady = () => {
      previous?.()
      finish()
    }

    if (!document.querySelector('script[src="https://sdk.scdn.co/spotify-player.js"]')) {
      const script = document.createElement('script')
      script.src = 'https://sdk.scdn.co/spotify-player.js'
      script.async = true
      script.onerror = () => {
        window.clearTimeout(timeout)
        reject(new Error('Spotify SDK failed to load'))
      }
      document.body.appendChild(script)
    } else {
      const poll = window.setInterval(() => {
        if (window.Spotify?.Player) {
          window.clearInterval(poll)
          finish()
        }
      }, 100)
    }
  })
}

type PositionListener = (positionMs: number) => void

class SpotifyPlayerManager {
  private player: SpotifyWebPlayer | null = null
  private deviceId: string | null = null
  private initPromise: Promise<string> | null = null
  private positionListeners = new Set<PositionListener>()

  onPosition(listener: PositionListener): () => void {
    this.positionListeners.add(listener)
    return () => this.positionListeners.delete(listener)
  }

  private emitPosition(positionMs: number) {
    for (const listener of this.positionListeners) listener(positionMs)
  }

  async ensureReady(): Promise<string> {
    if (this.deviceId) return this.deviceId

    if (!this.initPromise) {
      this.initPromise = this.init().catch((err) => {
        this.initPromise = null
        this.player = null
        this.deviceId = null
        throw err
      })
    }

    return this.initPromise
  }

  private async init(): Promise<string> {
    await loadSpotifySdk()
    if (!window.Spotify) throw new Error('Spotify SDK unavailable')

    const player = new window.Spotify.Player({
      name: 'Lo-Fi WFH Radio',
      getOAuthToken: (cb) => {
        fetch(apiUrl('/api/token'))
          .then((r) => {
            if (!r.ok) throw new Error('Token unavailable — run npm run auth:spotify')
            return r.json()
          })
          .then((data: { access_token?: string; error?: string }) => {
            if (data.access_token) cb(data.access_token)
            else throw new Error(data.error ?? 'Could not get Spotify token')
          })
          .catch(() => {
            // Spotify SDK has no error callback here; token fetch failure shows as auth error
          })
      },
      volume: 0.85,
    })

    this.player = player

    player.addListener('player_state_changed', (playbackState) => {
      if (!playbackState) return
      this.emitPosition(playbackState.position)
    })

    return new Promise<string>((resolve, reject) => {
      const timeout = window.setTimeout(() => {
        reject(new Error('Spotify player timed out — refresh the page and try again'))
      }, 20_000)

      const fail = (message: string) => {
        window.clearTimeout(timeout)
        reject(new Error(message))
      }

      player.addListener('ready', ({ device_id }: { device_id: string }) => {
        window.clearTimeout(timeout)
        this.deviceId = device_id
        resolve(device_id)
      })

      player.addListener('authentication_error', ({ message }: { message: string }) => {
        fail(message || 'Spotify authentication failed — run npm run auth:spotify')
      })

      player.addListener('account_error', () => {
        fail('Spotify Premium is required for playback')
      })

      player.addListener('initialization_error', ({ message }: { message: string }) => {
        fail(
          message ||
            'Failed to initialize Spotify player — confirm Premium and re-run npm run auth:spotify',
        )
      })

      player.connect().then((connected) => {
        if (!connected) fail('Could not connect to Spotify player')
      })
    })
  }

  async activateAndStart(): Promise<void> {
    const deviceId = await this.ensureReady()
    await this.player!.activateElement()

    const res = await fetch(apiUrl('/api/register-device'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceId }),
    })

    if (!res.ok) {
      const data = (await res.json()) as { error?: string }
      throw new Error(data.error ?? 'Could not start playback')
    }
  }
}

export const spotifyPlayerManager = new SpotifyPlayerManager()
