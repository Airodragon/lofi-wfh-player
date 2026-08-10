import type { QueueItem, RadioState, TrackInfo } from '../shared/radio.js'
import {
  getLastRequestTime,
  getPendingRequests,
  getPlayback,
  incrementVote,
  insertRequest,
  markRequestPlayed,
  savePlayback,
  setLastRequestTime,
  setPaused,
  type RequestRow,
} from './db.js'
import { getNextPlaylistTrack, isSpotifyConfigured, loadPlaylistTracks, searchTracks } from './spotify.js'
import { pauseDevice, playUriOnDevice, resumeDevice } from './playback.js'

const REQUEST_COOLDOWN_MS = 3 * 60 * 1000

let onlineCount = 0
let paused = false

type BroadcastFn = (state: RadioState) => void
let broadcast: BroadcastFn = () => {}

export function setBroadcast(fn: BroadcastFn) {
  broadcast = fn
}

export function setOnlineCount(count: number) {
  onlineCount = count
  broadcastState()
}

function rowToQueueItem(row: RequestRow): QueueItem {
  return {
    id: row.id,
    spotifyUri: row.spotify_uri,
    title: row.title,
    artist: row.artist,
    albumArt: row.album_art,
    durationMs: row.duration_ms,
    votes: row.votes,
  }
}

function playbackToTrack(): TrackInfo | null {
  const p = getPlayback()
  if (!p.spotify_uri || !p.title) return null
  return {
    spotifyUri: p.spotify_uri,
    title: p.title,
    artist: p.artist ?? '',
    albumArt: p.album_art,
    durationMs: p.duration_ms ?? 180_000,
  }
}

export function getState(): RadioState {
  return {
    nowPlaying: playbackToTrack(),
    startedAt: getPlayback().started_at,
    paused,
    queue: getPendingRequests().map(rowToQueueItem),
    onlineCount,
  }
}

function broadcastState() {
  broadcast(getState())
}

export async function initQueue() {
  if (!isSpotifyConfigured()) {
    console.warn('Spotify not configured — run npm run auth:spotify')
    return
  }

  await loadPlaylistTracks()

  const current = getPlayback()
  if (!current.spotify_uri) {
    await advanceTrack()
  } else {
    paused = current.paused === 1
    broadcastState()
  }

  setInterval(() => {
    tick().catch((err) => console.error('Queue tick error:', err))
  }, 2000)
}

async function playTrack(
  track: {
    spotifyUri: string
    title: string
    artist: string
    albumArt: string | null
    durationMs: number
  },
  requestId?: number,
) {
  savePlayback({
    spotify_uri: track.spotifyUri,
    title: track.title,
    artist: track.artist,
    album_art: track.albumArt,
    duration_ms: track.durationMs,
    youtube_video_id: null,
    started_at: Date.now(),
    paused: paused ? 1 : 0,
  })

  if (requestId) markRequestPlayed(requestId)

  if (!paused) {
    await playUriOnDevice(track.spotifyUri)
  }

  broadcastState()
}

export async function advanceTrack() {
  const pending = getPendingRequests()

  if (pending.length > 0) {
    const next = pending[0]
    paused = false
    await playTrack(
      {
        spotifyUri: next.spotify_uri,
        title: next.title,
        artist: next.artist,
        albumArt: next.album_art,
        durationMs: next.duration_ms,
      },
      next.id,
    )
    return
  }

  paused = false
  const fallback = getNextPlaylistTrack()
  await playTrack(fallback)
}

async function tick() {
  if (paused) return

  const playback = getPlayback()
  if (!playback.started_at || !playback.duration_ms) return

  const elapsed = Date.now() - playback.started_at
  if (elapsed >= playback.duration_ms - 1000) {
    await advanceTrack()
  }
}

export async function handleSearch(q: string) {
  if (!q.trim()) return []
  return searchTracks(q.trim())
}

export async function handleRequest(
  spotifyUri: string,
  sessionId: string,
): Promise<{ ok: boolean; error?: string; requestId?: number; message?: string }> {
  const last = getLastRequestTime(sessionId)
  if (last && Date.now() - last < REQUEST_COOLDOWN_MS) {
    const waitSec = Math.ceil((REQUEST_COOLDOWN_MS - (Date.now() - last)) / 1000)
    return { ok: false, error: `Wait ${waitSec}s before requesting again` }
  }

  const trackId = spotifyUri.replace('spotify:track:', '')
  const token = await import('./spotify.js').then((m) => m.getAccessToken())
  const res = await fetch(`https://api.spotify.com/v1/tracks/${trackId}`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  if (!res.ok) return { ok: false, error: 'Track not found' }

  const t = (await res.json()) as {
    uri: string
    name: string
    duration_ms: number
    artists: { name: string }[]
    album: { images: { url: string }[] }
  }

  const requestId = insertRequest({
    spotify_uri: t.uri,
    title: t.name,
    artist: t.artists.map((a) => a.name).join(', '),
    album_art: t.album.images[0]?.url ?? null,
    duration_ms: t.duration_ms,
    youtube_video_id: null,
    created_at: Date.now(),
  })
  setLastRequestTime(sessionId)
  broadcastState()
  return { ok: true, requestId, message: 'queued' }
}

export function handleVote(requestId: number, sessionId: string): { ok: boolean; error?: string } {
  const voted = incrementVote(requestId, sessionId)
  if (!voted) return { ok: false, error: 'already_voted' }
  broadcastState()
  return { ok: true }
}

export async function togglePause(): Promise<boolean> {
  paused = !paused
  setPaused(paused)

  if (paused) await pauseDevice()
  else await resumeDevice()

  broadcastState()
  return paused
}

export async function skipTrack() {
  await advanceTrack()
}

export { getState as getRadioState }
