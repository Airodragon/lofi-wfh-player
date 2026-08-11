import yts from 'yt-search'

const YOUTUBE_API_KEY = process.env.YOUTUBE_API_KEY ?? ''

export interface YoutubeMatch {
  videoId: string
  durationMs: number
}

export interface YoutubeVideoMetadata {
  videoId: string
  title: string
  channel: string
  thumbnailUrl: string | null
  durationMs: number
}

interface YoutubeCandidate {
  videoId: string
  durationMs: number
  title: string
}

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
    `${cleanTitle} ${cleanArtist} official audio`,
    `${cleanArtist} ${cleanTitle} audio`,
    `${cleanTitle} ${cleanArtist}`,
    `${cleanArtist} ${cleanTitle}`,
  ]
}

function scoreCandidate(candidate: YoutubeCandidate, expectedDurationMs?: number): number {
  let score = 0
  const title = candidate.title.toLowerCase()

  if (title.includes('official audio')) score += 50
  if (title.includes('audio only') || title.includes('audio version')) score += 35
  if (/\baudio\b/.test(title)) score += 15
  if (title.includes('lyric')) score += 8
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

function pickBestCandidate(
  candidates: YoutubeCandidate[],
  expectedDurationMs?: number,
): YoutubeMatch | null {
  if (candidates.length === 0) return null

  let best = candidates[0]
  let bestScore = scoreCandidate(best, expectedDurationMs)

  for (let i = 1; i < candidates.length; i++) {
    const candidate = candidates[i]
    const candidateScore = scoreCandidate(candidate, expectedDurationMs)
    if (candidateScore > bestScore) {
      best = candidate
      bestScore = candidateScore
    }
  }

  return { videoId: best.videoId, durationMs: best.durationMs }
}

export async function findYoutubeVideo(
  title: string,
  artist: string,
  expectedDurationMs?: number,
): Promise<YoutubeMatch | null> {
  let bestMatch: YoutubeMatch | null = null
  let bestScore = -Infinity

  for (const query of searchQueries(title, artist)) {
    const candidates: YoutubeCandidate[] = []

    if (YOUTUBE_API_KEY) {
      const apiCandidates = await searchViaApi(query)
      candidates.push(...apiCandidates)
    }

    const ytSearchMatch = await searchViaYtSearch(query, expectedDurationMs)
    if (ytSearchMatch) {
      candidates.push({
        videoId: ytSearchMatch.videoId,
        durationMs: ytSearchMatch.durationMs,
        title: ytSearchMatch.title ?? '',
      })
    }

    const match = pickBestCandidate(candidates, expectedDurationMs)
    if (!match) continue

    const score = scoreCandidate(
      {
        videoId: match.videoId,
        durationMs: match.durationMs,
        title: candidates.find((c) => c.videoId === match.videoId)?.title ?? '',
      },
      expectedDurationMs,
    )

    if (score > bestScore) {
      bestScore = score
      bestMatch = match
    }

    // First query targets official audio — stop early on a strong match
    if (score >= 40) return match
  }

  if (!bestMatch) {
    console.warn(`YouTube: no match for "${title}" by ${artist}`)
  }
  return bestMatch
}

export async function findYoutubeVideoId(title: string, artist: string): Promise<string | null> {
  const match = await findYoutubeVideo(title, artist)
  return match?.videoId ?? null
}

async function searchViaYtSearch(
  query: string,
  expectedDurationMs?: number,
): Promise<(YoutubeMatch & { title?: string }) | null> {
  try {
    const results = await yts(query)
    const candidates: YoutubeCandidate[] = results.videos
      .filter((v) => v.videoId && v.seconds > 0 && v.live !== true)
      .slice(0, 8)
      .map((v) => ({
        videoId: v.videoId!,
        durationMs: v.seconds * 1000,
        title: v.title ?? '',
      }))

    const match = pickBestCandidate(candidates, expectedDurationMs)
    if (!match) return null

    const picked = candidates.find((c) => c.videoId === match.videoId)
    return { ...match, title: picked?.title }
  } catch (err) {
    console.warn(`yt-search failed for "${query}":`, err)
    return null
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
    maxResults: '8',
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
        snippet?: { title?: string }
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
        snippet?: { title?: string }
        contentDetails?: { duration?: string }
      }>
    }

    return (metaData.items ?? [])
      .filter((item) => item.id)
      .map((item) => ({
        videoId: item.id!,
        title: item.snippet?.title ?? '',
        durationMs: parseIsoDuration(item.contentDetails?.duration ?? ''),
      }))
      .filter((item) => item.durationMs > 0)
  } catch (err) {
    console.warn('YouTube API search error:', err)
    return []
  }
}
