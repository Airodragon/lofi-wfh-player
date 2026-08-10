import { getAccessToken } from './spotify.js'
import { getPlayback } from './db.js'

let activeDeviceId: string | null = null

export function getActiveDeviceId(): string | null {
  return activeDeviceId
}

export async function registerDevice(deviceId: string): Promise<void> {
  activeDeviceId = deviceId
  console.log('Spotify device registered:', deviceId)

  const playback = getPlayback()
  if (!playback.spotify_uri) return

  const positionMs =
    playback.started_at && !playback.paused
      ? Math.max(0, Date.now() - playback.started_at)
      : 0

  const played = await playUriOnDevice(playback.spotify_uri, positionMs)
  if (!played) {
    console.warn('Spotify play request did not succeed — device may not be ready yet')
    return
  }

  if (playback.paused) await pauseDevice()
}

async function spotifyPlayerFetch(path: string, options: RequestInit = {}): Promise<Response> {
  const token = await getAccessToken()
  return fetch(`https://api.spotify.com/v1${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...options.headers,
    },
  })
}

export async function playUriOnDevice(uri: string, positionMs = 0): Promise<boolean> {
  if (!activeDeviceId) {
    console.warn('No Spotify device connected — open the app and tap to start listening')
    return false
  }

  await spotifyPlayerFetch('/me/player', {
    method: 'PUT',
    body: JSON.stringify({ device_ids: [activeDeviceId], play: false }),
  })

  const response = await spotifyPlayerFetch(
    `/me/player/play?device_id=${activeDeviceId}`,
    {
      method: 'PUT',
      body: JSON.stringify({ uris: [uri], position_ms: positionMs }),
    },
  )

  if (!response.ok && response.status !== 204) {
    const text = await response.text().catch(() => '')
    console.warn(`Spotify play failed (${response.status}):`, text)
    return false
  }

  return true
}

export async function pauseDevice(): Promise<void> {
  if (!activeDeviceId) return
  await spotifyPlayerFetch(`/me/player/pause?device_id=${activeDeviceId}`, { method: 'PUT' })
}

export async function resumeDevice(): Promise<void> {
  if (!activeDeviceId) return
  await spotifyPlayerFetch(`/me/player/play?device_id=${activeDeviceId}`, {
    method: 'PUT',
    body: JSON.stringify({}),
  })
}

export async function skipDeviceNext(): Promise<void> {
  if (!activeDeviceId) return
  await spotifyPlayerFetch(`/me/player/next?device_id=${activeDeviceId}`, { method: 'POST' })
}
