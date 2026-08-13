import yts from 'yt-search'
import { getCachedYoutubeMatch, setCachedYoutubeMatch } from './db.js'

const YOUTUBE_API_KEY = process.env.YOUTUBE_API_KEY ?? ''
const EARLY_ACCEPT_SCORE = 75
const MIN_ACCEPT_SCORE = 20
const SEARCH_CACHE_TTL_MS = 60_000
/**
 * Minimum fraction of Spotify title tokens that must appear in the YouTube
 * video title (or channel) for a candidate to be considered a valid identity
 * match.  A value of 0.5 means at least half the title words must overlap.
 */
const IDENTITY_OVERLAP_THRESHOLD = 0.5

export interface YoutubeMatch {
  videoId: string
  durationMs: number
  score?: number
  title?: string
  channel?: string
}

export interface YoutubeVideoMetadata {
  videoId: string
  title: string
  channel: string
  thumbnailUrl: string | null
  durationMs: number
}

export interface YoutubeSearchResult {
  youtubeVideoId: string
  title: string
  artist: string
  albumArt: string | null
  durationMs: number
  /** Synthetic key for queue / likes / recently-played (youtube:VIDEO_ID) */
  spotifyUri: string
}

interface YoutubeCandidate {
  videoId: string
  durationMs: number
  title: string
  channel?: string
  thumbnailUrl?: string | null
}

interface SearchCacheEntry {
  expiresAt: number
  results: YoutubeSearchResult[]
}

const youtubeSearchCache = new Map<string, SearchCacheEntry>()

export function youtubeTrackUri(videoId: string): string {
  return `youtube:${videoId}`
}

export function isYoutubeTrackUri(uri: string): boolean {
  return uri.startsWith('youtube:')
}

export function videoIdFromYoutubeUri(uri: string): string | null {
  if (!isYoutubeTrackUri(uri)) return null
  const id = uri.slice('youtube:'.length).trim()
  return id || null
}

function normalizeText(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function tokenize(name: string): Set<string> {
  const stop = new Set(['a', 'an', 'the', 'to', 'in', 'on', 'with', 'and', 'of', 'feat', 'ft'])
  return new Set(
    normalizeText(name)
      .split(' ')
      .filter((w) => w.length > 2 && !stop.has(w)),
  )
}

/** Effect / bad-master uploads — never play these. */
const JUNK_TITLE_RE =
  /\b(8\s*-?\s*d|8d\s*audio|spatial\s*audio|binaural|slowed|reverb|nightcore|sped\s*-?\s*up|speed\s*-?\s*up|bass\s*boost(?:ed)?|ear\s*-?\s*rape|earrape|volume\s*(?:up|boost)|loud\s*(?:version|mix)|remix|mashup|bootleg|cover(?:s|\s+version|\s+of)?|karaoke|live\s*(?:performance|session|concert|at|from|version)?|concert|performance)\b/i

function parseIsoDuration(iso: string): number {
  const match = iso.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/)
  if (!match) return 0
  const hours = Number(match[1] ?? 0)
  const minutes = Number(match[2] ?? 0)
  const seconds = Number(match[3] ?? 0)
  return (hours * 3600 + minutes * 60 + seconds) * 1000
}

function searchQueries(title: string, artist: string): string[] {
  const cleanTitle = title.trim()
  const cleanArtist = artist.trim()
  return [
    `${cleanArtist} ${cleanTitle} official audio`,
    `${cleanArtist} ${cleanTitle} topic`,
    `${cleanTitle} ${cleanArtist} official audio`,
    `${cleanArtist} ${cleanTitle} audio`,
    `${cleanTitle} ${cleanArtist}`,
    `${cleanArtist} ${cleanTitle}`,
  ]
}

function isJunkCandidate(candidate: YoutubeCandidate): boolean {
  const title = candidate.title.toLowerCase()
  const channel = (candidate.channel ?? '').toLowerCase()
  if (JUNK_TITLE_RE.test(title)) return true
  // Topic / VEVO / official channels are never junk by channel alone
  if (channel.includes('topic') || channel.includes('vevo') || channel.includes('official')) {
    return false
  }
  return JUNK_TITLE_RE.test(channel)
}

/**
 * Hard identity check: at least IDENTITY_OVERLAP_THRESHOLD of the Spotify
 * title's meaningful tokens must appear in the YouTube title or channel name.
 * Returns false for candidates that are a clearly different song.
 */
function passesIdentityCheck(candidate: YoutubeCandidate, title: string, artist: string): boolean {
  const ytText = `${candidate.title} ${candidate.channel ?? ''}`.toLowerCase()
  const titleTokens = tokenize(title)
  if (titleTokens.size === 0) return true // can't check — allow through

  let matches = 0
  for (const t of titleTokens) {
    if (ytText.includes(t)) matches++
  }
  const titleOverlap = matches / titleTokens.size

  // Also accept if the artist name clearly appears
  const artistTokens = tokenize(artist)
  let artistMatches = 0
  for (const t of artistTokens) {
    if (ytText.includes(t)) artistMatches++
  }
  const artistOverlap = artistTokens.size > 0 ? artistMatches / artistTokens.size : 0

  // Pass if title overlaps sufficiently, OR if both title and artist partially overlap
  return titleOverlap >= IDENTITY_OVERLAP_THRESHOLD || (titleOverlap >= 0.3 && artistOverlap >= 0.5)
}

function scoreCandidate(candidate: YoutubeCandidate, expectedDurationMs?: number): number {
  if (isJunkCandidate(candidate)) return -Infinity

  let score = 0
  const title = candidate.title.toLowerCase()
  const channel = (candidate.channel ?? '').toLowerCase()

  if (title.includes('official audio')) score += 70
  if (title.includes('audio only') || title.includes('audio version')) score += 40
  if (/\bofficial\b/.test(title) && /\baudio\b/.test(title)) score += 25
  if (/\baudio\b/.test(title)) score += 18
  if (title.includes('lyric')) score += 8
  if (channel.includes('topic') || channel.endsWith(' - topic')) score += 60
  if (channel.includes('vevo')) score += 22
  if (channel.includes('official')) score += 15

  if (title.includes('full video') || title.includes('full song')) score -= 50
  if (title.includes('video song') || title.includes('song video')) score -= 30
  if (title.includes('movie scene') || title.includes('promo')) score -= 25

  if (expectedDurationMs && candidate.durationMs > 0) {
    const ratio = candidate.durationMs / expectedDurationMs
    const diff = Math.abs(candidate.durationMs - expectedDurationMs)
    if (ratio > 1.5) score -= 70
    else if (ratio > 1.25) score -= 40
    else if (diff <= 20_000) score += 45
    else if (diff <= 45_000) score += 25
  }

  return score
}

function filterCandidates(candidates: YoutubeCandidate[]): YoutubeCandidate[] {
  const seen = new Set<string>()
  const clean: YoutubeCandidate[] = []
  for (const candidate of candidates) {
    if (!candidate.videoId || seen.has(candidate.videoId)) continue
    if (isJunkCandidate(candidate)) continue
    seen.add(candidate.videoId)
    clean.push(candidate)
  }
  return clean
}

function pickBestCandidate(
  candidates: YoutubeCandidate[],
  title: string,
  artist: string,
  expectedDurationMs?: number,
): { match: YoutubeMatch; score: number } | null {
  const clean = filterCandidates(candidates)
  // Hard-reject candidates that don't share title/artist tokens with the Spotify track
  const identityFiltered = clean.filter((c) => passesIdentityCheck(c, title, artist))
  if (identityFiltered.length === 0) return null

  let best = identityFiltered[0]
  let bestScore = scoreCandidate(best, expectedDurationMs)

  for (let i = 1; i < identityFiltered.length; i++) {
    const candidate = identityFiltered[i]
    const candidateScore = scoreCandidate(candidate, expectedDurationMs)
    if (candidateScore > bestScore) {
      best = candidate
      bestScore = candidateScore
    }
  }

  if (bestScore < MIN_ACCEPT_SCORE || !Number.isFinite(bestScore)) return null

  return {
    match: { videoId: best.videoId, durationMs: best.durationMs },
    score: bestScore,
  }
}

export async function findYoutubeVideo(
  title: string,
  artist: string,
  expectedDurationMs?: number,
): Promise<YoutubeMatch | null> {
  const cached = await getCachedYoutubeMatch(title, artist)
  if (cached) {
    return { videoId: cached.videoId, durationMs: cached.durationMs }
  }

  let bestMatch: YoutubeMatch | null = null
  let bestScore = -Infinity

  for (const query of searchQueries(title, artist)) {
    const candidates: YoutubeCandidate[] = []

    if (YOUTUBE_API_KEY) {
      const apiCandidates = await searchViaApi(query)
      candidates.push(...apiCandidates)
    }

    const ytSearchCandidates = await searchViaYtSearch(query)
    candidates.push(...ytSearchCandidates)

    const picked = pickBestCandidate(candidates, title, artist, expectedDurationMs)
    if (!picked) continue

    if (picked.score > bestScore) {
      bestScore = picked.score
      bestMatch = picked.match
    }

    if (picked.score >= EARLY_ACCEPT_SCORE) {
      await setCachedYoutubeMatch(title, artist, picked.match.videoId, picked.match.durationMs)
      return picked.match
    }
  }

  if (!bestMatch) {
    console.warn(`YouTube: no clean match for "${title}" by ${artist}`)
    return null
  }

  await setCachedYoutubeMatch(title, artist, bestMatch.videoId, bestMatch.durationMs)
  return bestMatch
}

export async function findYoutubeVideoId(title: string, artist: string): Promise<string | null> {
  const match = await findYoutubeVideo(title, artist)
  return match?.videoId ?? null
}

/** User-facing YouTube search — results are what will play (WYSIWYG). */
export async function searchYoutubeVideos(query: string, limit = 8): Promise<YoutubeSearchResult[]> {
  const trimmed = query.trim()
  if (!trimmed) return []

  const cacheKey = trimmed.toLowerCase()
  const cached = youtubeSearchCache.get(cacheKey)
  if (cached && cached.expiresAt > Date.now()) {
    return cached.results
  }

  const candidates: YoutubeCandidate[] = []

  if (YOUTUBE_API_KEY) {
    const apiCandidates = await searchViaApi(trimmed)
    candidates.push(...apiCandidates)
  }

  const ytSearchCandidates = await searchViaYtSearch(trimmed)
  candidates.push(...ytSearchCandidates)

  const seen = new Set<string>()
  const results: YoutubeSearchResult[] = []

  for (const c of candidates) {
    if (!c.videoId || seen.has(c.videoId)) continue
    if (c.durationMs <= 0) continue
    if (isJunkCandidate(c)) continue
    seen.add(c.videoId)
    results.push({
      youtubeVideoId: c.videoId,
      title: c.title || 'YouTube video',
      artist: c.channel || 'YouTube',
      albumArt:
        c.thumbnailUrl ??
        `https://i.ytimg.com/vi/${c.videoId}/hqdefault.jpg`,
      durationMs: c.durationMs,
      spotifyUri: youtubeTrackUri(c.videoId),
    })
    if (results.length >= limit) break
  }

  youtubeSearchCache.set(cacheKey, {
    expiresAt: Date.now() + SEARCH_CACHE_TTL_MS,
    results,
  })

  return results
}

async function searchViaYtSearch(query: string): Promise<YoutubeCandidate[]> {
  try {
    const results = await yts(query)
    return results.videos
      .filter((v) => v.videoId && v.seconds > 0 && v.live !== true)
      .slice(0, 10)
      .map((v) => ({
        videoId: v.videoId!,
        durationMs: v.seconds * 1000,
        title: v.title ?? '',
        channel: v.author?.name ?? '',
        thumbnailUrl: v.thumbnail ?? null,
      }))
  } catch (err) {
    console.warn(`yt-search failed for "${query}":`, err)
    return []
  }
}

export async function fetchVideoMetadata(videoId: string): Promise<YoutubeVideoMetadata | null> {
  if (YOUTUBE_API_KEY) {
    const params = new URLSearchParams({
      part: 'snippet,contentDetails',
      id: videoId,
      key: YOUTUBE_API_KEY,
    })

    try {
      const response = await fetch(`https://www.googleapis.com/youtube/v3/videos?${params}`)
      if (response.ok) {
        const data = (await response.json()) as {
          items?: Array<{
            id?: string
            snippet?: {
              title?: string
              channelTitle?: string
              thumbnails?: { high?: { url?: string }; default?: { url?: string } }
            }
            contentDetails?: { duration?: string }
          }>
        }
        const item = data.items?.[0]
        if (item?.id) {
          return {
            videoId: item.id,
            title: item.snippet?.title ?? 'Lo-Fi Radio',
            channel: item.snippet?.channelTitle ?? 'YouTube',
            thumbnailUrl:
              item.snippet?.thumbnails?.high?.url ??
              item.snippet?.thumbnails?.default?.url ??
              null,
            durationMs: parseIsoDuration(item.contentDetails?.duration ?? ''),
          }
        }
      }
    } catch (err) {
      console.warn(`YouTube API metadata failed for ${videoId}:`, err)
    }
  }

  try {
    const results = await yts(videoId)
    const video = results.videos.find((v) => v.videoId === videoId) ?? results.videos[0]
    if (!video?.videoId) return null
    return {
      videoId: video.videoId,
      title: video.title ?? 'Lo-Fi Radio',
      channel: video.author?.name ?? 'YouTube',
      thumbnailUrl: video.thumbnail ?? null,
      durationMs: video.seconds > 0 ? video.seconds * 1000 : 0,
    }
  } catch (err) {
    console.warn(`yt-search metadata failed for ${videoId}:`, err)
    return null
  }
}

async function searchViaApi(query: string): Promise<YoutubeCandidate[]> {
  const params = new URLSearchParams({
    part: 'snippet',
    q: query,
    type: 'video',
    videoCategoryId: '10',
    maxResults: '10',
    key: YOUTUBE_API_KEY,
  })

  try {
    const response = await fetch(`https://www.googleapis.com/youtube/v3/search?${params}`)
    if (!response.ok) {
      const text = await response.text().catch(() => '')
      console.warn(`YouTube API search failed (${response.status}):`, text.slice(0, 200))
      return []
    }

    const data = (await response.json()) as {
      items?: Array<{
        id?: { videoId?: string }
        snippet?: { title?: string; channelTitle?: string }
      }>
    }

    const items = (data.items ?? []).filter((item) => item.id?.videoId)
    if (items.length === 0) return []

    const videoIds = items.map((item) => item.id!.videoId!).join(',')
    const metaParams = new URLSearchParams({
      part: 'snippet,contentDetails',
      id: videoIds,
      key: YOUTUBE_API_KEY,
    })

    const metaResponse = await fetch(`https://www.googleapis.com/youtube/v3/videos?${metaParams}`)
    if (!metaResponse.ok) return []

    const metaData = (await metaResponse.json()) as {
      items?: Array<{
        id?: string
        snippet?: {
          title?: string
          channelTitle?: string
          thumbnails?: { high?: { url?: string }; medium?: { url?: string }; default?: { url?: string } }
        }
        contentDetails?: { duration?: string }
      }>
    }

    return (metaData.items ?? [])
      .filter((item) => item.id)
      .map((item) => ({
        videoId: item.id!,
        title: item.snippet?.title ?? '',
        channel: item.snippet?.channelTitle ?? '',
        durationMs: parseIsoDuration(item.contentDetails?.duration ?? ''),
        thumbnailUrl:
          item.snippet?.thumbnails?.high?.url ??
          item.snippet?.thumbnails?.medium?.url ??
          item.snippet?.thumbnails?.default?.url ??
          null,
      }))
      .filter((item) => item.durationMs > 0)
  } catch (err) {
    console.warn('YouTube API search error:', err)
    return []
  }
}
