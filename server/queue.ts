import type {
  QueueItem,
  RadioState,
  Room,
  SkipVoter,
  StationSource,
  TopLikedTrack,
} from '../shared/radio.js'
import { skipVoteThresholdFor } from '../shared/radio.js'
import { ROOMS } from '../shared/radio.js'
import {
  addSkipVote,
  addTrackLike,
  clearSkipVotes,
  getAllLikedTracks,
  getLastRequestTime,
  getLastSkipVoteTime,
  getLeaderboard,
  getLikedRotationCursor,
  getPendingRequests,
  getPlayback,
  getSkipVoteCount,
  getSkipVoters,
  getTopLikedTracks,
  getTrackLikeCount,
  hasPendingRequestUri,
  hasTrackLike,
  incrementTrackStats,
  incrementVote,
  getRecentlyPlayedRemainingMs,
  initDb,
  insertRequest,
  markRecentlyPlayed,
  markRequestPlayed,
  pruneRecentlyPlayed,
  removeTrackLike,
  savePlayback,
  setLastRequestTime,
  setLastSkipVoteTime,
  setLikedRotationCursor,
  setPausedState,
  shiftStartedAt,
  upsertListenerStats,
  wasRecentlyPlayed,
  type RequestRow,
} from './db.js'
import { getNextSpotifyAutopilotTrack, isSpotifyConfigured, isSpotifyRoomEnabled, loadPlaylistTracks, searchTracks } from './spotify.js'
import { startTrackOnDevice, ensureDevicePlaying, enableAutopilotShuffleOnce } from './playback.js'
import { getActiveSessionId } from './devices.js'
import { fetchVideoMetadata, findYoutubeVideo, isYoutubeTrackUri, searchYoutubeVideos, videoIdFromYoutubeUri, youtubeTrackUri } from './youtube.js'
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

type BroadcastFn = (room: Room) => void | Promise<void>
type SkipBroadcastFn = (room: Room, voters: SkipVoter[]) => void
type MomentBroadcastFn = (
  room: Room,
  moment: { kind: 'request' | 'bump' | 'skip'; nickname: string; avatarId?: string | null; detail: string },
) => void
let broadcast: BroadcastFn = () => {}
let broadcastSkip: SkipBroadcastFn = () => {}
let broadcastMoment: MomentBroadcastFn = () => {}

export function setBroadcast(fn: BroadcastFn) {
  broadcast = fn
}

export function setSkipBroadcast(fn: SkipBroadcastFn) {
  broadcastSkip = fn
}

export function setMomentBroadcast(fn: MomentBroadcastFn) {
  broadcastMoment = fn
}

function getRuntime(room: Room): RoomRuntime {
  return runtime.get(room)!
}

export function setOnlineCount(_room: Room, _count: number) {
  broadcastState(_room)
}

async function trackKey(room: Room): Promise<string | null> {
  const playback = await getPlayback(room)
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

async function playbackToTrack(room: Room) {
  const p = await getPlayback(room)
  if (!p.spotify_uri || !p.title) return null
  const key = await trackKey(room)
  const stationSource = (p.station_source as StationSource | null) ?? (
    p.requester_session_id ? 'request' : isDefaultYoutubeUri(p.spotify_uri) ? 'default' : 'autopilot'
  )
  const likeable = !isDefaultYoutubeUri(p.spotify_uri)
  return {
    spotifyUri: p.spotify_uri,
    title: p.title,
    artist: p.artist ?? '',
    albumArt: p.album_art,
    durationMs: (await effectiveDurationMs(room)) ?? p.duration_ms ?? 180_000,
    youtubeVideoId: p.youtube_video_id,
    requesterNickname: p.requester_nickname,
    requesterAvatarId: p.requester_avatar_id,
    likeCount: key ? await getTrackLikeCount(room, key) : 0,
    likeable,
    stationSource,
  }
}

async function computePositionMs(room: Room): Promise<number | null> {
  const playback = await getPlayback(room)
  if (!playback.started_at) return null
  return Math.max(0, Date.now() - playback.started_at)
}

async function effectiveDurationMs(room: Room): Promise<number | null> {
  const playback = await getPlayback(room)
  if (room === 'youtube' && playback.youtube_duration_ms && playback.youtube_duration_ms > 0) {
    return playback.youtube_duration_ms
  }
  return playback.duration_ms
}

async function isDefaultYoutubePlayback(room: Room): Promise<boolean> {
  if (room !== 'youtube') return false
  const playback = await getPlayback(room)
  if (!playback.spotify_uri) return false
  return isDefaultYoutubeUri(playback.spotify_uri)
}

export async function getState(room: Room): Promise<RadioState> {
  const onlineCount = getListenerCount(room)
  const key = await trackKey(room)
  const skipVoteCount = key ? await getSkipVoteCount(room, key) : 0

  return {
    room,
    nowPlaying: await playbackToTrack(room),
    startedAt: (await getPlayback(room)).started_at,
    positionMs: await computePositionMs(room),
    paused: false,
    queue: (await getPendingRequests(room)).map((row) => rowToQueueItem(row, room)),
    onlineCount,
    listeners: getListeners(room),
    skipVoteCount,
    skipVoteThreshold: skipVoteThresholdFor(onlineCount),
    activeSpotifySessionId: room === 'spotify' ? getActiveSessionId() : null,
  }
}

export async function getLeaderboardState(room: Room) {
  return await getLeaderboard(room)
}

export async function getTopLikedState(room: Room): Promise<TopLikedTrack[]> {
  return (await getTopLikedTracks(room)).map((row) => ({
    spotifyUri: row.spotify_uri,
    title: row.title,
    artist: row.artist,
    albumArt: row.album_art,
    likes: row.likes,
  }))
}

/** 24/7 radio — clear stale pause state. Spotify-only device keep-alive. */
export async function ensureRoomLive(room: Room): Promise<void> {
  const rt = getRuntime(room)
  const playback = await getPlayback(room)

  if (rt.paused || playback.paused === 1) {
    rt.paused = false
    if (playback.paused_at && playback.started_at) {
      await shiftStartedAt(room, playback.started_at + (Date.now() - playback.paused_at))
    }
    await setPausedState(room, false, null)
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
  void Promise.resolve(broadcast(room))
}

async function isFillerPlayback(room: Room): Promise<boolean> {
  const playback = await getPlayback(room)
  if (!playback.spotify_uri) return true
  if (playback.requester_session_id) return false
  return true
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
  meta: {
    requestId?: number
    requesterSessionId?: string | null
    requesterNickname?: string | null
    requesterAvatarId?: string | null
    autopilot?: boolean
    stationSource?: StationSource
  } = {},
): Promise<boolean> {
  const prevKey = await trackKey(room)
  if (prevKey) await clearSkipVotes(room, prevKey)

  let youtubeVideoId = track.youtubeVideoId ?? null
  let youtubeDurationMs = track.youtubeDurationMs ?? null

  if (room === 'youtube' && !youtubeVideoId) {
    const match = await findYoutubeVideo(track.title, track.artist, track.durationMs)
    youtubeVideoId = match?.videoId ?? null
    youtubeDurationMs = match?.durationMs ?? null
  }

  const stationSource: StationSource =
    meta.stationSource ??
    (meta.requestId || meta.requesterSessionId
      ? 'request'
      : meta.autopilot
        ? isDefaultYoutubeUri(track.spotifyUri)
          ? 'default'
          : 'autopilot'
        : 'request')

  const attribution = stationSource === 'request'
    ? {
        request_id: meta.requestId ?? null,
        requester_session_id: meta.requesterSessionId ?? null,
        requester_nickname: meta.requesterNickname ?? null,
        requester_avatar_id: meta.requesterAvatarId ?? null,
      }
    : {
        request_id: null,
        requester_session_id: null,
        requester_nickname: null,
        requester_avatar_id: null,
      }

  await savePlayback(room, {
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
    station_source: stationSource,
    ...attribution,
  })

  if (room === 'youtube' && !youtubeVideoId) {
    console.warn(`YouTube room: no video for "${track.title}" — skipping to next track`)
    if (meta.requestId) await markRequestPlayed(meta.requestId)
    return false
  }

  if (meta.requestId) await markRequestPlayed(meta.requestId)
  // Only user requests start the request cooldown — filler/likes must not refresh it
  if (stationSource === 'request') {
    await markRecentlyPlayed(room, track.spotifyUri)
    await pruneRecentlyPlayed(room)
  }

  if (room === 'spotify') {
    await startTrackOnDevice(track.spotifyUri, 0)
    if (meta.autopilot && stationSource !== 'community_likes') await enableAutopilotShuffleOnce()
  }

  broadcastState(room)
  return true
}

async function skipAdvance(room: Room, key: string): Promise<SkipVoter[]> {
  const voters = await getSkipVoters(room, key)
  await clearSkipVotes(room, key)
  await advanceTrack(room)
  if (voters.length > 0) broadcastSkip(room, voters)
  return voters
}

async function playNextLikedTrack(room: Room): Promise<boolean> {
  const liked = await getAllLikedTracks(room)
  if (liked.length === 0) return false

  let cursor = await getLikedRotationCursor(room)
  if (cursor < 0 || cursor >= liked.length) cursor = 0

  for (let attempt = 0; attempt < liked.length; attempt++) {
    const index = (cursor + attempt) % liked.length
    const row = liked[index]
    const nextCursor = (index + 1) % liked.length

    // Skip tracks still in the user-request cooldown window
    if (await wasRecentlyPlayed(room, row.spotify_uri)) {
      await setLikedRotationCursor(room, nextCursor)
      continue
    }

    const ok = await playTrack(
      room,
      {
        spotifyUri: row.spotify_uri,
        title: row.title,
        artist: row.artist,
        albumArt: row.album_art,
        durationMs: row.youtube_duration_ms || row.duration_ms || 180_000,
        youtubeVideoId: row.youtube_video_id,
        youtubeDurationMs: row.youtube_duration_ms,
      },
      { autopilot: true, stationSource: 'community_likes' },
    )

    await setLikedRotationCursor(room, nextCursor)
    if (ok) return true
  }

  return false
}

async function advanceTrack(room: Room) {
  const rt = getRuntime(room)
  const pending = await getPendingRequests(room)

  if (pending.length > 0) {
    const next = pending[0]
    rt.paused = false
    const ok = await playTrack(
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
      {
        requestId: next.id,
        requesterSessionId: next.requester_session_id,
        requesterNickname: next.requester_nickname,
        requesterAvatarId: next.requester_avatar_id,
        stationSource: 'request',
      },
    )
    if (!ok) await advanceTrack(room)
    return
  }

  rt.paused = false

  if (await playNextLikedTrack(room)) return

  if (room === 'youtube') {
    const fallback = getDefaultYoutubeTrack()
    await playTrack(room, fallback, { autopilot: true, stationSource: 'default' })
    return
  }

  const fallback = await getNextSpotifyAutopilotTrack()
  await playTrack(room, fallback, { autopilot: true, stationSource: 'autopilot' })
}

async function tick(room: Room) {
  const playback = await getPlayback(room)
  if (!playback.started_at) return

  if (room === 'youtube' && (await isDefaultYoutubePlayback(room))) {
    const pending = await getPendingRequests(room)
    if (pending.length > 0) {
      await advanceTrack(room)
    }
    // Default filler loops client-side — keep playing until someone requests a song.
    return
  }

  // Community likes / autopilot: cut in immediately when a request lands
  if ((await isFillerPlayback(room)) && (await getPendingRequests(room)).length > 0) {
    await advanceTrack(room)
    return
  }

  const durationMs = await effectiveDurationMs(room)
  if (!durationMs) return

  const elapsed = Date.now() - playback.started_at
  if (elapsed >= durationMs - 1500) {
    await advanceTrack(room)
  }
}

async function initRoom(room: Room) {
  const current = await getPlayback(room)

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

      await savePlayback(room, {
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
        request_id: current.request_id,
        requester_session_id: current.requester_session_id,
        requester_nickname: current.requester_nickname,
        requester_avatar_id: current.requester_avatar_id,
        station_source: current.station_source,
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
  await initDb()

  const spotifyRoomReady = isSpotifyRoomEnabled() && isSpotifyConfigured()

  if (spotifyRoomReady) {
    await loadPlaylistTracks()
    await initRoom('spotify')
  } else {
    if (!isSpotifyRoomEnabled()) {
      console.warn('Spotify room disabled (set SPOTIFY_ROOM_ENABLED=true to enable)')
    } else {
      console.warn('Spotify not configured — Spotify room unavailable')
    }
    try {
      await loadPlaylistTracks()
    } catch {
      // YouTube fallback tracks need playlist when Spotify is configured later
    }
  }

  await initDefaultYoutubeTrack()
  await initRoom('youtube')
}

export async function handleSearch(q: string, room: Room = 'youtube') {
  if (!q.trim()) return []
  if (room === 'youtube') {
    return searchYoutubeVideos(q.trim())
  }
  return searchTracks(q.trim())
}

export async function handleRequest(
  room: Room,
  spotifyUri: string,
  sessionId: string,
  nickname: string,
  avatarId: string,
  opts?: {
    youtubeVideoId?: string | null
    title?: string | null
    artist?: string | null
    albumArt?: string | null
    durationMs?: number | null
  },
): Promise<{ ok: boolean; error?: string; requestId?: number; message?: string }> {
  const last = await getLastRequestTime(room, sessionId)
  if (last && Date.now() - last < REQUEST_COOLDOWN_MS) {
    const waitSec = Math.ceil((REQUEST_COOLDOWN_MS - (Date.now() - last)) / 1000)
    return { ok: false, error: `Wait ${waitSec}s before requesting again` }
  }

  // YouTube-native request: caller picked a specific video (WYSIWYG)
  const explicitVideoId =
    opts?.youtubeVideoId?.trim() ||
    videoIdFromYoutubeUri(spotifyUri) ||
    null

  if (room === 'youtube' && explicitVideoId) {
    const ytTrackKey = youtubeTrackUri(explicitVideoId)

    const playback = await getPlayback(room)
    if (
      playback.spotify_uri === ytTrackKey ||
      playback.youtube_video_id === explicitVideoId
    ) {
      return { ok: false, error: 'currently_playing' }
    }
    if (await hasPendingRequestUri(room, ytTrackKey)) {
      return { ok: false, error: 'already_in_queue' }
    }
    const recentlyRemainingMs = await getRecentlyPlayedRemainingMs(room, ytTrackKey)
    if (recentlyRemainingMs > 0) {
      const mins = Math.max(1, Math.ceil(recentlyRemainingMs / 60_000))
      return { ok: false, error: `recently_played:${mins}` }
    }

    let title = opts?.title?.trim() || ''
    let artist = opts?.artist?.trim() || ''
    let albumArt = opts?.albumArt ?? null
    let durationMs = opts?.durationMs && opts.durationMs > 0 ? opts.durationMs : 0

    if (!title || !artist || durationMs <= 0) {
      const meta = await fetchVideoMetadata(explicitVideoId)
      if (!meta) {
        return { ok: false, error: 'Track not found' }
      }
      title = title || meta.title
      artist = artist || meta.channel
      albumArt = albumArt ?? meta.thumbnailUrl
      durationMs = durationMs > 0 ? durationMs : meta.durationMs > 0 ? meta.durationMs : 180_000
    }

    if (!title) title = 'YouTube video'
    if (!artist) artist = 'YouTube'
    if (durationMs <= 0) durationMs = 180_000

    const requestId = await insertRequest(room, {
      spotify_uri: ytTrackKey,
      title,
      artist,
      album_art: albumArt,
      duration_ms: durationMs,
      youtube_video_id: explicitVideoId,
      youtube_duration_ms: durationMs,
      requester_nickname: nickname,
      requester_avatar_id: avatarId,
      requester_session_id: sessionId,
      created_at: Date.now(),
    })
    await setLastRequestTime(room, sessionId)
    await upsertListenerStats(room, sessionId, nickname, avatarId, 'requests')

    broadcastMoment(room, {
      kind: 'request',
      nickname,
      avatarId,
      detail: title,
    })

    if (await isFillerPlayback(room)) {
      await advanceTrack(room)
      return { ok: true, requestId, message: 'playing' }
    }

    broadcastState(room)
    return { ok: true, requestId, message: 'queued' }
  }

  if (room === 'youtube' && !explicitVideoId) {
    return { ok: false, error: 'youtubeVideoId required' }
  }

  if (isYoutubeTrackUri(spotifyUri)) {
    return { ok: false, error: 'youtubeVideoId required' }
  }

  const playback = await getPlayback(room)
  if (playback.spotify_uri === spotifyUri) {
    return { ok: false, error: 'currently_playing' }
  }
  if (await hasPendingRequestUri(room, spotifyUri)) {
    return { ok: false, error: 'already_in_queue' }
  }
  const recentlyRemainingMs = await getRecentlyPlayedRemainingMs(room, spotifyUri)
  if (recentlyRemainingMs > 0) {
    const mins = Math.max(1, Math.ceil(recentlyRemainingMs / 60_000))
    return { ok: false, error: `recently_played:${mins}` }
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
    if (!youtubeVideoId) {
      return { ok: false, error: 'no_youtube_match' }
    }
  }

  const requestId = await insertRequest(room, {
    spotify_uri: t.uri,
    title: t.name,
    artist: t.artists.map((a) => a.name).join(', '),
    album_art: t.album.images[0]?.url ?? null,
    duration_ms: t.duration_ms,
    youtube_video_id: youtubeVideoId,
    youtube_duration_ms: youtubeDurationMs,
    requester_nickname: nickname,
    requester_avatar_id: avatarId,
    requester_session_id: sessionId,
    created_at: Date.now(),
  })
  await setLastRequestTime(room, sessionId)
  await upsertListenerStats(room, sessionId, nickname, avatarId, 'requests')

  broadcastMoment(room, {
    kind: 'request',
    nickname,
    avatarId,
    detail: t.name,
  })

  if (await isFillerPlayback(room)) {
    await advanceTrack(room)
    return { ok: true, requestId, message: 'playing' }
  }

  broadcastState(room)
  return { ok: true, requestId, message: 'queued' }
}

export async function handleVote(
  room: Room,
  requestId: number,
  sessionId: string,
  nickname: string,
  avatarId: string,
): Promise<{ ok: boolean; error?: string }> {
  const voted = await incrementVote(requestId, sessionId, room)
  if (!voted) return { ok: false, error: 'already_voted' }
  await upsertListenerStats(room, sessionId, nickname, avatarId, 'votes_cast')

  const pending = await getPendingRequests(room)
  const top = pending[0]
  if (top && top.id === requestId && top.votes >= 2) {
    broadcastMoment(room, {
      kind: 'bump',
      nickname,
      avatarId,
      detail: top.title,
    })
  }

  broadcastState(room)
  return { ok: true }
}

export async function handleVoteSkip(
  room: Room,
  sessionId: string,
  nickname: string,
  avatarId: string,
): Promise<{ ok: boolean; error?: string; skipped?: boolean; skippedBy?: SkipVoter[] }> {
  const key = await trackKey(room)
  if (!key) return { ok: false, error: 'nothing_playing' }

  const lastSkip = await getLastSkipVoteTime(room, sessionId)
  if (lastSkip && Date.now() - lastSkip < SKIP_COOLDOWN_MS) {
    const waitSec = Math.ceil((SKIP_COOLDOWN_MS - (Date.now() - lastSkip)) / 1000)
    return { ok: false, error: `Wait ${waitSec}s before skipping again` }
  }

  if (!hasMinPresence(room, sessionId, PRESENCE_MIN_MS)) {
    const waitSec = Math.ceil(PRESENCE_MIN_MS / 1000)
    return { ok: false, error: `Listen for ${waitSec}s before voting to skip` }
  }

  const added = await addSkipVote(room, key, sessionId, nickname, avatarId)
  if (!added) return { ok: false, error: 'already_voted_skip' }

  await setLastSkipVoteTime(room, sessionId)
  await upsertListenerStats(room, sessionId, nickname, avatarId, 'skip_votes')

  const onlineCount = getListenerCount(room)
  const threshold = skipVoteThresholdFor(onlineCount)
  const count = await getSkipVoteCount(room, key)

  if (count >= threshold) {
    const voters = await skipAdvance(room, key)
    broadcastMoment(room, {
      kind: 'skip',
      nickname,
      avatarId,
      detail: 'Track skipped by the room',
    })
    return { ok: true, skipped: true, skippedBy: voters }
  }

  broadcastState(room)
  return { ok: true, skipped: false }
}

export async function handleLike(
  room: Room,
  sessionId: string,
): Promise<{ ok: boolean; error?: string; likeCount?: number }> {
  const playback = await getPlayback(room)
  const key = await trackKey(room)
  if (!key || !playback.spotify_uri || !playback.title) {
    return { ok: false, error: 'nothing_playing' }
  }
  if (isDefaultYoutubeUri(playback.spotify_uri)) {
    return { ok: false, error: 'not_likeable' }
  }

  const added = await addTrackLike(
    room,
    key,
    sessionId,
    playback.spotify_uri,
    playback.requester_session_id,
  )
  if (!added) return { ok: false, error: 'already_liked' }

  await incrementTrackStats(
    room,
    playback.spotify_uri,
    playback.title,
    playback.artist ?? '',
    playback.album_art,
    1,
    {
      durationMs: playback.duration_ms,
      youtubeVideoId: playback.youtube_video_id,
      youtubeDurationMs: playback.youtube_duration_ms,
    },
  )

  if (playback.requester_session_id) {
    await upsertListenerStats(
      room,
      playback.requester_session_id,
      playback.requester_nickname?.trim() || 'Listener',
      playback.requester_avatar_id || 'avatar-01',
      'likes_received',
      1,
    )
  }

  const likeCount = await getTrackLikeCount(room, key)
  broadcastState(room)
  return { ok: true, likeCount }
}

export async function handleUnlike(
  room: Room,
  sessionId: string,
): Promise<{ ok: boolean; error?: string; likeCount?: number }> {
  const playback = await getPlayback(room)
  const key = await trackKey(room)
  if (!key || !playback.spotify_uri || !playback.title) {
    return { ok: false, error: 'nothing_playing' }
  }

  const { removed, spotifyUri, requesterSessionId } = await removeTrackLike(room, key, sessionId)
  if (!removed || !spotifyUri) return { ok: false, error: 'not_liked' }

  await incrementTrackStats(
    room,
    spotifyUri,
    playback.title,
    playback.artist ?? '',
    playback.album_art,
    -1,
  )

  if (requesterSessionId) {
    await upsertListenerStats(
      room,
      requesterSessionId,
      playback.requester_nickname?.trim() || 'Listener',
      playback.requester_avatar_id || 'avatar-01',
      'likes_received',
      -1,
    )
  }

  const likeCount = await getTrackLikeCount(room, key)
  broadcastState(room)
  return { ok: true, likeCount }
}

export async function sessionHasLikedCurrent(room: Room, sessionId: string): Promise<boolean> {
  const key = await trackKey(room)
  if (!key) return false
  return await hasTrackLike(room, key, sessionId)
}

export async function togglePause(room: Room): Promise<boolean> {
  await ensureRoomLive(room)
  return false
}

export async function checkSkipThreshold(room: Room): Promise<boolean> {
  const key = await trackKey(room)
  if (!key) return false

  const count = await getSkipVoteCount(room, key)
  const threshold = skipVoteThresholdFor(getListenerCount(room))

  if (count >= threshold) {
    await skipAdvance(room, key)
    return true
  }

  broadcastState(room)
  return false
}

export async function skipTrack(room: Room) {
  const key = await trackKey(room)
  if (key) await clearSkipVotes(room, key)
  await advanceTrack(room)
}

export { getState as getRadioState }
