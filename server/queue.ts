import type { QueueItem, RadioState, Room, SkipVoter } from '../shared/radio.js'
import { skipVoteThresholdFor } from '../shared/radio.js'
import { ROOMS } from '../shared/radio.js'
import {
  addSkipVote,
  clearSkipVotes,
  getLastRequestTime,
  getLastSkipVoteTime,
  getLeaderboard,
  getPendingRequests,
  getPlayback,
  getSkipVoteCount,
  getSkipVoters,
  incrementVote,
  insertRequest,
  markRequestPlayed,
  savePlayback,
  setLastRequestTime,
  setLastSkipVoteTime,
  setPausedState,
  shiftStartedAt,
  upsertListenerStats,
  type RequestRow,
} from './db.js'
import { getNextSpotifyAutopilotTrack, isSpotifyConfigured, loadPlaylistTracks, searchTracks } from './spotify.js'
import { startTrackOnDevice, ensureDevicePlaying, enableAutopilotShuffleOnce } from './playback.js'
import { getActiveSessionId } from './devices.js'
import { fetchVideoMetadata, findYoutubeVideo } from './youtube.js'
import { getDefaultYoutubeTrack, initDefaultYoutubeTrack, isDefaultYoutubeUri } from './youtubeDefault.js'
import { getListenerCount, getListeners, hasMinPresence, PRESENCE_MIN_MS } from './presence.js'

const REQUEST_COOLDOWN_MS = 3 * 60 * 1000
const SKIP_COOLDOWN_MS = 5 * 60 * 1000
const HEARTBEAT_MS = 10_000

interface RoomRuntime {
  paused: boolean
}

const runtime = new Map<Room, RoomRuntime>(
  ROOMS.map((room) => [room, { paused: false }]),
)

type BroadcastFn = (room: Room) => void
type SkipBroadcastFn = (room: Room, voters: SkipVoter[]) => void
let broadcast: BroadcastFn = () => {}
let broadcastSkip: SkipBroadcastFn = () => {}

export function setBroadcast(fn: BroadcastFn) {
  broadcast = fn
}

export function setSkipBroadcast(fn: SkipBroadcastFn) {
  broadcastSkip = fn
}

function getRuntime(room: Room): RoomRuntime {
  return runtime.get(room)!
}

export function setOnlineCount(_room: Room, _count: number) {
  broadcastState(_room)
}

function trackKey(room: Room): string | null {
  const playback = getPlayback(room)
  if (!playback.spotify_uri || !playback.started_at) return null
  return `${playback.spotify_uri}:${playback.started_at}`
}

function rowToQueueItem(row: RequestRow, room: Room): QueueItem {
  const durationMs =
    room === 'youtube' && row.youtube_duration_ms && row.youtube_duration_ms > 0
      ? row.youtube_duration_ms
      : row.duration_ms

  return {
    id: row.id,
    spotifyUri: row.spotify_uri,
    title: row.title,
    artist: row.artist,
    albumArt: row.album_art,
    durationMs,
    youtubeVideoId: row.youtube_video_id,
    votes: row.votes,
    requesterNickname: row.requester_nickname,
    requesterAvatarId: row.requester_avatar_id,
  }
}

function playbackToTrack(room: Room) {
  const p = getPlayback(room)
  if (!p.spotify_uri || !p.title) return null
  return {
    spotifyUri: p.spotify_uri,
    title: p.title,
    artist: p.artist ?? '',
    albumArt: p.album_art,
    durationMs: effectiveDurationMs(room) ?? p.duration_ms ?? 180_000,
    youtubeVideoId: p.youtube_video_id,
  }
}

function computePositionMs(room: Room): number | null {
  const playback = getPlayback(room)
  if (!playback.started_at) return null
  return Math.max(0, Date.now() - playback.started_at)
}

function effectiveDurationMs(room: Room): number | null {
  const playback = getPlayback(room)
  if (room === 'youtube' && playback.youtube_duration_ms && playback.youtube_duration_ms > 0) {
    return playback.youtube_duration_ms
  }
  return playback.duration_ms
}

function isDefaultYoutubePlayback(room: Room): boolean {
  if (room !== 'youtube') return false
  const playback = getPlayback(room)
  if (!playback.spotify_uri) return false
  return isDefaultYoutubeUri(playback.spotify_uri)
}

export function getState(room: Room): RadioState {
  const onlineCount = getListenerCount(room)
  const key = trackKey(room)
  const skipVoteCount = key ? getSkipVoteCount(room, key) : 0

  return {
    room,
    nowPlaying: playbackToTrack(room),
    startedAt: getPlayback(room).started_at,
    positionMs: computePositionMs(room),
    paused: false,
    queue: getPendingRequests(room).map((row) => rowToQueueItem(row, room)),
    onlineCount,
    listeners: getListeners(room),
    skipVoteCount,
    skipVoteThreshold: skipVoteThresholdFor(onlineCount),
    activeSpotifySessionId: room === 'spotify' ? getActiveSessionId() : null,
  }
}

export function getLeaderboardState(room: Room) {
  return getLeaderboard(room)
}

/** 24/7 radio — clear stale pause state. Spotify-only device keep-alive. */
export async function ensureRoomLive(room: Room): Promise<void> {
  const rt = getRuntime(room)
  const playback = getPlayback(room)

  if (rt.paused || playback.paused === 1) {
    rt.paused = false
    if (playback.paused_at && playback.started_at) {
      shiftStartedAt(room, playback.started_at + (Date.now() - playback.paused_at))
    }
    setPausedState(room, false, null)
  }

  if (room === 'spotify') {
    await ensureDevicePlaying()
    broadcastState(room)
    return
  }

  // YouTube room: server clock only — no Spotify device calls
  broadcastState(room)
}

function broadcastState(room: Room) {
  broadcast(room)
}

async function playTrack(
  room: Room,
  track: {
    spotifyUri: string
    title: string
    artist: string
    albumArt: string | null
    durationMs: number
    youtubeVideoId?: string | null
    youtubeDurationMs?: number | null
  },
  requestId?: number,
  autopilot = false,
) {
  const prevKey = trackKey(room)
  if (prevKey) clearSkipVotes(room, prevKey)

  let youtubeVideoId = track.youtubeVideoId ?? null
  let youtubeDurationMs = track.youtubeDurationMs ?? null

  if (room === 'youtube' && !youtubeVideoId) {
    const match = await findYoutubeVideo(track.title, track.artist, track.durationMs)
    youtubeVideoId = match?.videoId ?? null
    youtubeDurationMs = match?.durationMs ?? null
  }

  savePlayback(room, {
    spotify_uri: track.spotifyUri,
    title: track.title,
    artist: track.artist,
    album_art: track.albumArt,
    duration_ms: track.durationMs,
    youtube_video_id: youtubeVideoId,
    youtube_duration_ms: youtubeDurationMs,
    started_at: Date.now(),
    paused: 0,
    paused_at: null,
  })

  if (room === 'youtube' && !youtubeVideoId) {
    console.warn(`YouTube room: no video for "${track.title}" — skipping to next track`)
    if (requestId) markRequestPlayed(requestId)
    await advanceTrack(room)
    return
  }

  if (requestId) markRequestPlayed(requestId)

  if (room === 'spotify') {
    await startTrackOnDevice(track.spotifyUri, 0)
    if (autopilot) await enableAutopilotShuffleOnce()
  }

  broadcastState(room)
}

async function skipAdvance(room: Room, key: string): Promise<SkipVoter[]> {
  const voters = getSkipVoters(room, key)
  clearSkipVotes(room, key)
  await advanceTrack(room)
  if (voters.length > 0) broadcastSkip(room, voters)
  return voters
}

async function advanceTrack(room: Room) {
  const rt = getRuntime(room)
  const pending = getPendingRequests(room)

  if (pending.length > 0) {
    const next = pending[0]
    rt.paused = false
    await playTrack(
      room,
      {
        spotifyUri: next.spotify_uri,
        title: next.title,
        artist: next.artist,
        albumArt: next.album_art,
        durationMs: next.duration_ms,
        youtubeVideoId: next.youtube_video_id,
        youtubeDurationMs: next.youtube_duration_ms ?? undefined,
      },
      next.id,
    )
    return
  }

  rt.paused = false

  if (room === 'youtube') {
    const fallback = getDefaultYoutubeTrack()
    await playTrack(room, fallback, undefined, true)
    return
  }

  const fallback = await getNextSpotifyAutopilotTrack()
  await playTrack(room, fallback, undefined, true)
}

async function tick(room: Room) {
  const playback = getPlayback(room)
  if (!playback.started_at) return

  if (room === 'youtube' && isDefaultYoutubePlayback(room)) {
    const pending = getPendingRequests(room)
    if (pending.length > 0) {
      await advanceTrack(room)
    }
    // Default filler loops client-side — keep playing until someone requests a song.
    return
  }

  const durationMs = effectiveDurationMs(room)
  if (!durationMs) return

  const elapsed = Date.now() - playback.started_at
  if (elapsed >= durationMs - 1500) {
    await advanceTrack(room)
  }
}

async function initRoom(room: Room) {
  const current = getPlayback(room)

  if (!current.spotify_uri) {
    await advanceTrack(room)
  } else if (room === 'youtube' && current.title) {
    const spotifyMs = current.duration_ms ?? 0
    let youtubeVideoId = current.youtube_video_id
    let youtubeDurationMs = current.youtube_duration_ms

    const missingVideo = !youtubeVideoId
    const missingDuration = !youtubeDurationMs || youtubeDurationMs <= 0

    if (missingVideo || missingDuration) {
      if (missingVideo) {
        const match = await findYoutubeVideo(
          current.title,
          current.artist ?? '',
          spotifyMs > 0 ? spotifyMs : undefined,
        )
        if (match) {
          youtubeVideoId = match.videoId
          youtubeDurationMs = match.durationMs
        }
      } else if (youtubeVideoId) {
        const meta = await fetchVideoMetadata(youtubeVideoId)
        if (meta?.durationMs) youtubeDurationMs = meta.durationMs
      }

      savePlayback(room, {
        spotify_uri: current.spotify_uri,
        title: current.title,
        artist: current.artist,
        album_art: current.album_art,
        duration_ms: current.duration_ms,
        youtube_video_id: youtubeVideoId,
        youtube_duration_ms: youtubeDurationMs,
        started_at: current.started_at ?? Date.now(),
        paused: 0,
        paused_at: null,
      })
    }
  }

  await ensureRoomLive(room)

  setInterval(() => {
    tick(room).catch((err) => console.error(`Queue tick error (${room}):`, err))
  }, 2000)

  if (room === 'youtube') {
    setInterval(() => {
      broadcastState(room)
    }, HEARTBEAT_MS)
  }

  if (room === 'spotify') {
    setInterval(() => {
      ensureRoomLive(room).catch((err) => console.warn('Spotify keep-alive:', err))
    }, 60_000)
  }
}

export async function initQueue() {
  const spotifyReady = isSpotifyConfigured()

  if (spotifyReady) {
    await loadPlaylistTracks()
    await initRoom('spotify')
  } else {
    console.warn('Spotify not configured — Spotify room unavailable')
    try {
      await loadPlaylistTracks()
    } catch {
      // YouTube fallback tracks need playlist when Spotify is configured later
    }
  }

  await initDefaultYoutubeTrack()
  await initRoom('youtube')
}

export async function handleSearch(q: string) {
  if (!q.trim()) return []
  return searchTracks(q.trim())
}

export async function handleRequest(
  room: Room,
  spotifyUri: string,
  sessionId: string,
  nickname: string,
  avatarId: string,
): Promise<{ ok: boolean; error?: string; requestId?: number; message?: string }> {
  const last = getLastRequestTime(room, sessionId)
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

  let youtubeVideoId: string | null = null
  let youtubeDurationMs: number | null = null
  if (room === 'youtube') {
    const match = await findYoutubeVideo(
      t.name,
      t.artists.map((a) => a.name).join(', '),
      t.duration_ms,
    )
    youtubeVideoId = match?.videoId ?? null
    youtubeDurationMs = match?.durationMs ?? null
  }

  const requestId = insertRequest(room, {
    spotify_uri: t.uri,
    title: t.name,
    artist: t.artists.map((a) => a.name).join(', '),
    album_art: t.album.images[0]?.url ?? null,
    duration_ms: t.duration_ms,
    youtube_video_id: youtubeVideoId,
    youtube_duration_ms: youtubeDurationMs,
    requester_nickname: nickname,
    requester_avatar_id: avatarId,
    created_at: Date.now(),
  })
  setLastRequestTime(room, sessionId)
  upsertListenerStats(room, sessionId, nickname, avatarId, 'requests')

  if (room === 'youtube' && isDefaultYoutubePlayback(room)) {
    await advanceTrack(room)
    return { ok: true, requestId, message: 'playing' }
  }

  broadcastState(room)
  return { ok: true, requestId, message: 'queued' }
}

export function handleVote(
  room: Room,
  requestId: number,
  sessionId: string,
  nickname: string,
  avatarId: string,
): { ok: boolean; error?: string } {
  const voted = incrementVote(requestId, sessionId, room)
  if (!voted) return { ok: false, error: 'already_voted' }
  upsertListenerStats(room, sessionId, nickname, avatarId, 'votes_cast')
  broadcastState(room)
  return { ok: true }
}

export async function handleVoteSkip(
  room: Room,
  sessionId: string,
  nickname: string,
  avatarId: string,
): Promise<{ ok: boolean; error?: string; skipped?: boolean; skippedBy?: SkipVoter[] }> {
  const key = trackKey(room)
  if (!key) return { ok: false, error: 'nothing_playing' }

  const lastSkip = getLastSkipVoteTime(room, sessionId)
  if (lastSkip && Date.now() - lastSkip < SKIP_COOLDOWN_MS) {
    const waitSec = Math.ceil((SKIP_COOLDOWN_MS - (Date.now() - lastSkip)) / 1000)
    return { ok: false, error: `Wait ${waitSec}s before skipping again` }
  }

  if (!hasMinPresence(room, sessionId, PRESENCE_MIN_MS)) {
    const waitSec = Math.ceil(PRESENCE_MIN_MS / 1000)
    return { ok: false, error: `Listen for ${waitSec}s before voting to skip` }
  }

  const added = addSkipVote(room, key, sessionId, nickname, avatarId)
  if (!added) return { ok: false, error: 'already_voted_skip' }

  setLastSkipVoteTime(room, sessionId)
  upsertListenerStats(room, sessionId, nickname, avatarId, 'skip_votes')

  const onlineCount = getListenerCount(room)
  const threshold = skipVoteThresholdFor(onlineCount)
  const count = getSkipVoteCount(room, key)

  if (count >= threshold) {
    const voters = await skipAdvance(room, key)
    return { ok: true, skipped: true, skippedBy: voters }
  }

  broadcastState(room)
  return { ok: true, skipped: false }
}

export async function togglePause(room: Room): Promise<boolean> {
  await ensureRoomLive(room)
  return false
}

export async function checkSkipThreshold(room: Room): Promise<boolean> {
  const key = trackKey(room)
  if (!key) return false

  const count = getSkipVoteCount(room, key)
  const threshold = skipVoteThresholdFor(getListenerCount(room))

  if (count >= threshold) {
    await skipAdvance(room, key)
    return true
  }

  broadcastState(room)
  return false
}

export async function skipTrack(room: Room) {
  const key = trackKey(room)
  if (key) clearSkipVotes(room, key)
  await advanceTrack(room)
}

export { getState as getRadioState }
