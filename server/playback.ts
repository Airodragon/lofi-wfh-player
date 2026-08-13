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

const MIN_COMMAND_INTERVAL_MS = 3_000
const MIN_IDENTICAL_PLAY_MS = 8_000
const DRIFT_THRESHOLD_MS = 4_000

let lastCommandAt = 0
let lastPlayCommandAt = 0
let lastPlayedUri: string | null = null
let shuffleEnabledForSession = false

function currentPositionMs(): Promise<number> {
  return getPlayback('spotify').then((playback) => {
    if (!playback.started_at) return 0
    return Math.max(0, Date.now() - playback.started_at)
  })
}

async function throttledCommand<T>(fn: () => Promise<T>, force = false): Promise<T | null> {
  const now = Date.now()
  if (!force && now - lastCommandAt < MIN_COMMAND_INTERVAL_MS) return null
  lastCommandAt = now
  return fn()
}

interface SpotifyPlayerState {
  is_playing?: boolean
  progress_ms?: number
  device?: { id?: string }
  item?: { uri?: string }
}

async function getPlayerState(): Promise<SpotifyPlayerState | null> {
  const response = await spotifyPlayerFetch('/me/player')
  if (response.status === 204) return null
  if (!response.ok) return null
  return (response.json() as Promise<SpotifyPlayerState>)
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

async function transferToDevice(deviceId: string, play = false): Promise<void> {
  await spotifyPlayerFetch('/me/player', {
    method: 'PUT',
    body: JSON.stringify({ device_ids: [deviceId], play }),
  })
}

async function playOnDevice(deviceId: string, uri: string, positionMs = 0, force = false): Promise<boolean> {
  const now = Date.now()
  if (
    !force &&
    uri === lastPlayedUri &&
    now - lastPlayCommandAt < MIN_IDENTICAL_PLAY_MS
  ) {
    return true
  }

  const player = await getPlayerState()
  if (player?.device?.id !== deviceId) {
    await transferToDevice(deviceId, false)
  }

  const response = await spotifyPlayerFetch(`/me/player/play?device_id=${deviceId}`, {
    method: 'PUT',
    body: JSON.stringify({ uris: [uri], position_ms: positionMs }),
  })

  if (!response.ok && response.status !== 204) {
    const text = await response.text().catch(() => '')
    console.warn(`Spotify play failed (${response.status}) on ${deviceId.slice(0, 8)}:`, text)
    return false
  }

  lastPlayCommandAt = now
  lastPlayedUri = uri
  return true
}

async function seekDevice(positionMs: number, deviceId?: string): Promise<boolean> {
  const id = deviceId ?? getActiveDeviceId()
  if (!id) return false

  const result = await throttledCommand(async () => {
    const response = await spotifyPlayerFetch(
      `/me/player/seek?position_ms=${Math.max(0, Math.floor(positionMs))}&device_id=${id}`,
      { method: 'PUT' },
    )
    return response.ok || response.status === 204
  })

  return result ?? false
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

/** Enable shuffle once per server session (first autopilot track). */
export async function enableAutopilotShuffleOnce(): Promise<void> {
  if (shuffleEnabledForSession) return
  const deviceId = getActiveDeviceId()
  if (!deviceId) return
  await setShuffle(true, deviceId)
  shuffleEnabledForSession = true
}

export async function startTrackOnDevice(uri: string, positionMs = 0): Promise<boolean> {
  let deviceId = getActiveDeviceId()
  if (!deviceId) {
    console.warn('No Spotify listeners connected — waiting for someone to join the stream')
    return false
  }

  let played = await throttledCommand(
    () => playOnDevice(deviceId!, uri, positionMs, true),
    true,
  )
  if (played === null) {
    played = await playOnDevice(deviceId, uri, positionMs, true)
  }

  if (!played) {
    const rotated = rotateActiveDevice(deviceId)
    if (!rotated) return false
    console.log('Spotify retry on rotated device:', rotated.slice(0, 8))
    deviceId = rotated
    played = await playOnDevice(deviceId, uri, positionMs, true)
  }

  return played ?? false
}

/** @deprecated Use startTrackOnDevice for new tracks. Kept for handoff paths. */
export async function playUriOnDevice(uri: string, positionMs = 0): Promise<boolean> {
  return startTrackOnDevice(uri, positionMs)
}

export async function pauseDevice(): Promise<void> {
  const deviceId = getActiveDeviceId()
  if (!deviceId) return
  await spotifyPlayerFetch(`/me/player/pause?device_id=${deviceId}`, { method: 'PUT' })
}

export async function resumeDevice(): Promise<void> {
  const deviceId = getActiveDeviceId()
  if (!deviceId) return

  await throttledCommand(async () => {
    const response = await spotifyPlayerFetch(`/me/player/play?device_id=${deviceId}`, {
      method: 'PUT',
      body: JSON.stringify({}),
    })
    return response.ok || response.status === 204
  })
}

async function syncDeviceToRadio(force = false): Promise<boolean> {
  const playback = await getPlayback('spotify')
  if (!playback.spotify_uri) return false

  const deviceId = getActiveDeviceId()
  if (!deviceId) return false

  const expectedUri = playback.spotify_uri
  const expectedPos = await currentPositionMs()
  const player = await getPlayerState()

  if (!player) {
    return (await throttledCommand(
      () => playOnDevice(deviceId, expectedUri, expectedPos, true),
      force,
    )) ?? false
  }

  const onWrongDevice = player.device?.id !== deviceId
  const currentUri = player.item?.uri
  const onWrongTrack = currentUri && currentUri !== expectedUri

  if (onWrongDevice || onWrongTrack) {
    const played = await throttledCommand(
      () => playOnDevice(deviceId, expectedUri, onWrongTrack ? expectedPos : 0, true),
      force,
    )
    return played ?? false
  }

  if (player.is_playing === false) {
    await resumeDevice()
    return true
  }

  const drift = Math.abs((player.progress_ms ?? 0) - expectedPos)
  if (drift > DRIFT_THRESHOLD_MS) {
    await seekDevice(expectedPos, deviceId)
  }

  return true
}

export async function registerDevice(deviceId: string, sessionId: string): Promise<{ active: boolean }> {
  const becameActive = registerListener(sessionId, deviceId)
  console.log(
    becameActive ? 'Spotify active device:' : 'Spotify backup listener:',
    deviceId.slice(0, 8),
    sessionId.slice(0, 8),
  )

  if (becameActive) {
    await syncDeviceToRadio(true)
  }

  return { active: becameActive }
}

export async function unregisterDevice(sessionId: string): Promise<void> {
  const promotedDeviceId = unregisterListener(sessionId)
  if (promotedDeviceId) {
    console.log('Spotify handoff to device:', promotedDeviceId.slice(0, 8))
    const playback = await getPlayback('spotify')
    if (playback.spotify_uri) {
      await playOnDevice(promotedDeviceId, playback.spotify_uri, await currentPositionMs(), true)
    }
  }
}

export async function syncActiveDeviceToRadio(): Promise<boolean> {
  return syncDeviceToRadio(true)
}

/** Keep the registered Web Playback device playing (24/7 radio). */
export async function ensureDevicePlaying(): Promise<void> {
  const deviceId = getActiveDeviceId()
  if (!deviceId) return

  const playback = await getPlayback('spotify')
  if (!playback.spotify_uri) return

  await syncDeviceToRadio(false)
}

export async function syncDeviceForSession(sessionId: string): Promise<boolean> {
  touchListener(sessionId)
  if (getActiveSessionId() !== sessionId) return false
  return syncDeviceToRadio(true)
}

export async function skipDeviceNext(): Promise<void> {
  const deviceId = getActiveDeviceId()
  if (!deviceId) return
  await spotifyPlayerFetch(`/me/player/next?device_id=${deviceId}`, { method: 'POST' })
}

export function startPlaybackHandoffJanitor() {
  startDeviceJanitor(async (deviceId) => {
    const playback = await getPlayback('spotify')
    if (!playback.spotify_uri) return
    await playOnDevice(deviceId, playback.spotify_uri, await currentPositionMs(), true)
  })
}
