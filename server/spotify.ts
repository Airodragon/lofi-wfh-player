import 'dotenv/config'
import type { Room } from '../shared/radio.js'

const CLIENT_ID = process.env.SPOTIFY_CLIENT_ID ?? process.env.VITE_SPOTIFY_CLIENT_ID ?? ''
const CLIENT_SECRET = process.env.SPOTIFY_CLIENT_SECRET ?? ''
const REFRESH_TOKEN = process.env.SPOTIFY_REFRESH_TOKEN ?? ''
const PLAYLIST_ID = process.env.SPOTIFY_PLAYLIST_ID ?? process.env.VITE_SPOTIFY_PLAYLIST_ID ?? '37i9dQZF1DWWQRwui0ExPn'

let accessToken: string | null = null
let tokenExpiresAt = 0

let playlistCache: Array<{
  spotifyUri: string
  title: string
  artist: string
  albumArt: string | null
  durationMs: number
}> = []
let playlistIndexByRoom = new Map<Room, number>()

const SEARCH_CACHE_TTL_MS = 60_000
const spotifySearchCache = new Map<
  string,
  {
    expiresAt: number
    results: Array<{
      spotifyUri: string
      title: string
      artist: string
      albumArt: string | null
      durationMs: number
    }>
  }
>()

export function isSpotifyConfigured(): boolean {
  return Boolean(CLIENT_ID && REFRESH_TOKEN)
}

/** Spotify playback room is opt-in; search/metadata still use Spotify API when configured. */
export function isSpotifyRoomEnabled(): boolean {
  return process.env.SPOTIFY_ROOM_ENABLED === 'true'
}

async function refreshAccessToken(): Promise<string> {
  if (!CLIENT_ID || !REFRESH_TOKEN) {
    throw new Error('Spotify not configured. Run npm run auth:spotify and set SPOTIFY_REFRESH_TOKEN in .env')
  }

  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: REFRESH_TOKEN,
  })

  const headers: Record<string, string> = {
    'Content-Type': 'application/x-www-form-urlencoded',
  }

  if (CLIENT_SECRET) {
    headers.Authorization = `Basic ${Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString('base64')}`
  } else {
    body.set('client_id', CLIENT_ID)
  }

  const response = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers,
    body,
  })

  if (!response.ok) {
    const text = await response.text()
    throw new Error(`Spotify token refresh failed: ${text}`)
  }

  const data = (await response.json()) as { access_token: string; expires_in: number }
  accessToken = data.access_token
  tokenExpiresAt = Date.now() + data.expires_in * 1000 - 60_000
  return accessToken
}

export async function getAccessToken(): Promise<string> {
  if (accessToken && Date.now() < tokenExpiresAt) return accessToken
  return refreshAccessToken()
}

async function spotifyFetch(path: string): Promise<Response> {
  const token = await getAccessToken()
  return fetch(`https://api.spotify.com/v1${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  })
}

export async function searchTracks(query: string) {
  const trimmed = query.trim()
  if (!trimmed) return []

  const cacheKey = trimmed.toLowerCase()
  const cached = spotifySearchCache.get(cacheKey)
  if (cached && cached.expiresAt > Date.now()) {
    return cached.results
  }

  const params = new URLSearchParams({ q: trimmed, type: 'track', limit: '8' })
  const response = await spotifyFetch(`/search?${params}`)
  if (!response.ok) throw new Error('Spotify search failed')

  const data = (await response.json()) as {
    tracks: {
      items: Array<{
        uri: string
        name: string
        duration_ms: number
        artists: { name: string }[]
        album: { images: { url: string }[] }
      }>
    }
  }

  const results = data.tracks.items.map((t) => ({
    spotifyUri: t.uri,
    title: t.name,
    artist: t.artists.map((a) => a.name).join(', '),
    albumArt: t.album.images[0]?.url ?? null,
    durationMs: t.duration_ms,
  }))

  spotifySearchCache.set(cacheKey, {
    expiresAt: Date.now() + SEARCH_CACHE_TTL_MS,
    results,
  })

  return results
}

export async function loadPlaylistTracks(): Promise<void> {
  if (playlistCache.length > 0) return

  const loaded = await tryLoadPlaylistItems(PLAYLIST_ID)
  if (loaded) return

  console.warn(
    `Could not load playlist ${PLAYLIST_ID} — it may belong to another Spotify user.`,
  )
  console.warn('Trying your own playlists instead...')

  const meResponse = await spotifyFetch('/me/playlists?limit=20')
  if (!meResponse.ok) {
    console.warn('Could not load your playlists, using empty fallback')
    return
  }

  const meData = (await meResponse.json()) as {
    items: Array<{ id: string; name: string }>
  }

  for (const playlist of meData.items) {
    if (await tryLoadPlaylistItems(playlist.id)) {
      console.log(`Using fallback playlist: ${playlist.name}`)
      return
    }
  }

  console.warn('No readable playlists found, using empty fallback')
}

async function tryLoadPlaylistItems(playlistId: string): Promise<boolean> {
  const response = await spotifyFetch(`/playlists/${playlistId}/items?limit=50`)
  if (!response.ok) return false

  const data = (await response.json()) as {
    items: Array<{
      track?: {
        uri: string
        name: string
        duration_ms: number
        artists: { name: string }[]
        album: { images: { url: string }[] }
      } | null
      item?: {
        type?: string
        uri?: string
        name?: string
        duration_ms?: number
        artists?: { name: string }[]
        album?: { images: { url: string }[] }
      } | null
    }>
  }

  const tracks = data.items
    .map((entry) => entry.item ?? entry.track)
    .filter((t) => t && t.uri && t.name && (t as { type?: string }).type !== 'episode') as Array<{
      uri: string
      name: string
      duration_ms: number
      artists: { name: string }[]
      album: { images: { url: string }[] }
    }>

  if (tracks.length === 0) return false

  playlistCache = tracks.map((t) => ({
    spotifyUri: t.uri,
    title: t.name,
    artist: t.artists.map((a) => a.name).join(', '),
    albumArt: t.album.images[0]?.url ?? null,
    durationMs: t.duration_ms,
  }))

  playlistIndexByRoom = new Map<Room, number>([
    ['spotify', Math.floor(Math.random() * playlistCache.length)],
    ['youtube', Math.floor(Math.random() * playlistCache.length)],
  ])
  return true
}

export function getRandomPlaylistTrack() {
  if (playlistCache.length === 0) {
    return {
      spotifyUri: 'spotify:track:0',
      title: 'Lo-Fi Beats',
      artist: 'Chill Hop',
      albumArt: null,
      durationMs: 180_000,
    }
  }
  const index = Math.floor(Math.random() * playlistCache.length)
  return playlistCache[index]
}

async function getRecommendationTrack() {
  const params = new URLSearchParams({
    seed_playlists: PLAYLIST_ID,
    limit: '20',
  })
  const response = await spotifyFetch(`/recommendations?${params}`)
  if (!response.ok) return null

  const data = (await response.json()) as {
    tracks: Array<{
      uri: string
      name: string
      duration_ms: number
      artists: { name: string }[]
      album: { images: { url: string }[] }
    }>
  }

  const tracks = data.tracks?.filter((t) => t.uri && t.name) ?? []
  if (tracks.length === 0) return null

  const pick = tracks[Math.floor(Math.random() * tracks.length)]
  return {
    spotifyUri: pick.uri,
    title: pick.name,
    artist: pick.artists.map((a) => a.name).join(', '),
    albumArt: pick.album.images[0]?.url ?? null,
    durationMs: pick.duration_ms,
  }
}

export async function getNextSpotifyAutopilotTrack() {
  if (Math.random() < 0.5) {
    try {
      const rec = await getRecommendationTrack()
      if (rec) return rec
    } catch (err) {
      console.warn('Spotify recommendations failed:', err)
    }
  }
  return getRandomPlaylistTrack()
}

export function getNextPlaylistTrack(room: Room) {
  if (playlistCache.length === 0) {
    return {
      spotifyUri: 'spotify:track:0',
      title: 'Lo-Fi Beats',
      artist: 'Chill Hop',
      albumArt: null,
      durationMs: 180_000,
    }
  }
  let index = playlistIndexByRoom.get(room) ?? 0
  const track = playlistCache[index % playlistCache.length]
  playlistIndexByRoom.set(room, index + 1)
  return track
}

export { PLAYLIST_ID }
