import type { SpotifyPlayer as SpotifyWebPlayer } from './types'
import { apiUrl } from '../api'

const SYNC_INTERVAL_MS = 8_000
const DRIFT_THRESHOLD_MS = 3_000
const PAUSE_RESUME_DELAY_MS = 2_000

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

type PlaybackStateListener = (paused: boolean) => void

export interface ServerSyncTarget {
  spotifyUri: string | null
  startedAt: number | null
  sessionId: string
  isActiveDevice: boolean
}

class SpotifyPlayerManager {
  private player: SpotifyWebPlayer | null = null
  private deviceId: string | null = null
  private sessionId: string | null = null
  private initPromise: Promise<string> | null = null
  private playbackStateListeners = new Set<PlaybackStateListener>()
  private syncIntervalId: number | null = null
  private getSyncTarget: (() => ServerSyncTarget) | null = null
  private pausedSince: number | null = null

  onPlaybackState(listener: PlaybackStateListener): () => void {
    this.playbackStateListeners.add(listener)
    return () => this.playbackStateListeners.delete(listener)
  }

  private emitPlaybackState(paused: boolean) {
    for (const listener of this.playbackStateListeners) listener(paused)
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
      this.emitPlaybackState(playbackState.paused)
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

  async activateAndStart(sessionId: string): Promise<void> {
    this.sessionId = sessionId
    const deviceId = await this.ensureReady()
    await this.player!.activateElement()

    const res = await fetch(apiUrl('/api/register-device'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceId, sessionId, room: 'spotify' }),
    })

    if (!res.ok) {
      const data = (await res.json()) as { error?: string }
      throw new Error(data.error ?? 'Could not start playback')
    }
  }

  getDeviceId(): string | null {
    return this.deviceId
  }

  async syncPlayback(sessionId: string): Promise<void> {
    await fetch(apiUrl('/api/sync-device'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId, room: 'spotify' }),
    }).catch(() => {
      // best-effort sync on track changes
    })
  }

  async syncToServer(target: ServerSyncTarget): Promise<void> {
    if (!target.isActiveDevice || !target.spotifyUri || !target.startedAt) return
    if (!this.player) return

    let state
    try {
      state = await this.player.getCurrentState()
    } catch {
      return
    }

    const serverPos = Math.max(0, Date.now() - target.startedAt)
    const currentUri = state?.track_window?.current_track?.uri

    if (currentUri && currentUri !== target.spotifyUri) {
      this.pausedSince = null
      await this.syncPlayback(target.sessionId)
      return
    }

    if (state?.paused) {
      if (!this.pausedSince) {
        this.pausedSince = Date.now()
        return
      }
      if (Date.now() - this.pausedSince >= PAUSE_RESUME_DELAY_MS) {
        try {
          await this.player.resume()
        } catch {
          // ignore resume errors
        }
        this.pausedSince = null
      }
      return
    }

    this.pausedSince = null

    if (state && Math.abs(state.position - serverPos) > DRIFT_THRESHOLD_MS) {
      try {
        await this.player.seek(serverPos)
      } catch {
        // ignore seek errors
      }
    }
  }

  startSyncLoop(getTarget: () => ServerSyncTarget): void {
    this.stopSyncLoop()
    this.getSyncTarget = getTarget

    const tick = () => {
      if (!this.getSyncTarget) return
      void this.syncToServer(this.getSyncTarget())
    }

    tick()
    this.syncIntervalId = window.setInterval(tick, SYNC_INTERVAL_MS)
  }

  stopSyncLoop(): void {
    if (this.syncIntervalId !== null) {
      window.clearInterval(this.syncIntervalId)
      this.syncIntervalId = null
    }
    this.getSyncTarget = null
    this.pausedSince = null
  }

  private async unregisterFromServer(): Promise<void> {
    if (!this.sessionId) return
    const sessionId = this.sessionId
    try {
      await fetch(apiUrl('/api/unregister-device'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId, room: 'spotify' }),
        keepalive: true,
      })
    } catch {
      // ignore unregister errors on teardown
    }
    this.sessionId = null
  }

  async stop(): Promise<void> {
    this.stopSyncLoop()
    await this.unregisterFromServer()
    try {
      await this.player?.pause()
      this.player?.disconnect()
    } catch {
      // ignore disconnect errors
    }
    this.player = null
    this.deviceId = null
    this.initPromise = null
  }
}

export const spotifyPlayerManager = new SpotifyPlayerManager()
