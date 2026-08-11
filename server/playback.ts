import { getAccessToken } from './spotify.js'
import { getPlayback } from './db.js'
import {
  getActiveDeviceId,
  getActiveSessionId,
  registerListener,
  rotateActiveDevice,
  touchListener,
  unregisterListener,
  startDeviceJanitor,
} from './devices.js'

export { getActiveDeviceId, getActiveSessionId, getListenerCount } from './devices.js'

function currentPositionMs(): number {
  const playback = getPlayback('spotify')
  if (!playback.started_at) return 0
  return Math.max(0, Date.now() - playback.started_at)
}

export async function registerDevice(deviceId: string, sessionId: string): Promise<{ active: boolean }> {
  const becameActive = registerListener(sessionId, deviceId)
  console.log(
    becameActive ? 'Spotify active device:' : 'Spotify backup listener:',
    deviceId.slice(0, 8),
    sessionId.slice(0, 8),
  )

  if (becameActive) {
    await syncActiveDeviceToRadio()
  }

  return { active: becameActive }
}

export async function unregisterDevice(sessionId: string): Promise<void> {
  const promotedDeviceId = unregisterListener(sessionId)
  if (promotedDeviceId) {
    console.log('Spotify handoff to device:', promotedDeviceId.slice(0, 8))
    await playOnDevice(promotedDeviceId, getPlayback('spotify').spotify_uri!, currentPositionMs())
  }
}

export async function syncActiveDeviceToRadio(): Promise<boolean> {
  const playback = getPlayback('spotify')
  if (!playback.spotify_uri) return false
  return playUriOnDevice(playback.spotify_uri, currentPositionMs())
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

async function playOnDevice(deviceId: string, uri: string, positionMs = 0): Promise<boolean> {
  await spotifyPlayerFetch('/me/player', {
    method: 'PUT',
    body: JSON.stringify({ device_ids: [deviceId], play: false }),
  })

  const response = await spotifyPlayerFetch(`/me/player/play?device_id=${deviceId}`, {
    method: 'PUT',
    body: JSON.stringify({ uris: [uri], position_ms: positionMs }),
  })

  if (!response.ok && response.status !== 204) {
    const text = await response.text().catch(() => '')
    console.warn(`Spotify play failed (${response.status}) on ${deviceId.slice(0, 8)}:`, text)
    return false
  }

  return true
}

export async function setShuffle(state: boolean, deviceId?: string): Promise<void> {
  const id = deviceId ?? getActiveDeviceId()
  if (!id) return

  const response = await spotifyPlayerFetch(`/me/player/shuffle?state=${state}&device_id=${id}`, {
    method: 'PUT',
  })
  if (!response.ok && response.status !== 204) {
    console.warn(`Spotify shuffle toggle failed (${response.status})`)
  }
}

export async function playUriOnDevice(
  uri: string,
  positionMs = 0,
  options?: { shuffle?: boolean },
): Promise<boolean> {
  let deviceId = getActiveDeviceId()
  if (!deviceId) {
    console.warn('No Spotify listeners connected — waiting for someone to join the stream')
    return false
  }

  let played = await playOnDevice(deviceId, uri, positionMs)
  if (!played) {
    const rotated = rotateActiveDevice(deviceId)
    if (!rotated) return false
    console.log('Spotify retry on rotated device:', rotated.slice(0, 8))
    deviceId = rotated
    played = await playOnDevice(deviceId, uri, positionMs)
  }

  if (played && options?.shuffle) {
    await setShuffle(true, deviceId)
  }

  return played
}

export async function pauseDevice(): Promise<void> {
  const deviceId = getActiveDeviceId()
  if (!deviceId) return
  await spotifyPlayerFetch(`/me/player/pause?device_id=${deviceId}`, { method: 'PUT' })
}

export async function resumeDevice(): Promise<void> {
  const deviceId = getActiveDeviceId()
  if (!deviceId) return
  await spotifyPlayerFetch(`/me/player/play?device_id=${deviceId}`, {
    method: 'PUT',
    body: JSON.stringify({}),
  })
}

/** Keep the registered Web Playback device playing (24/7 radio). */
export async function ensureDevicePlaying(): Promise<void> {
  const deviceId = getActiveDeviceId()
  if (!deviceId) return

  const playback = getPlayback('spotify')
  if (!playback.spotify_uri) return

  const response = await spotifyPlayerFetch('/me/player')
  if (response.status === 204) {
    await syncActiveDeviceToRadio()
    return
  }

  if (!response.ok) return

  const player = (await response.json()) as {
    is_playing?: boolean
    device?: { id?: string }
    item?: { uri?: string }
  }

  const onWrongDevice = player.device?.id !== deviceId
  const onWrongTrack = player.item?.uri && player.item.uri !== playback.spotify_uri

  if (onWrongDevice || onWrongTrack) {
    await syncActiveDeviceToRadio()
    return
  }

  if (player.is_playing === false) {
    await resumeDevice()
  }
}

export async function syncDeviceForSession(sessionId: string): Promise<boolean> {
  touchListener(sessionId)
  if (getActiveSessionId() !== sessionId) return false
  return syncActiveDeviceToRadio()
}

export async function skipDeviceNext(): Promise<void> {
  const deviceId = getActiveDeviceId()
  if (!deviceId) return
  await spotifyPlayerFetch(`/me/player/next?device_id=${deviceId}`, { method: 'POST' })
}

export function startPlaybackHandoffJanitor() {
  startDeviceJanitor(async (deviceId) => {
    const playback = getPlayback('spotify')
    if (!playback.spotify_uri) return
    await playOnDevice(deviceId, playback.spotify_uri, currentPositionMs())
  })
}
