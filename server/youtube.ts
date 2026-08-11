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
    `${cleanTitle} ${cleanArtist}`,
    `${cleanArtist} ${cleanTitle}`,
    `${cleanTitle} ${cleanArtist} audio`,
  ]
}

export async function findYoutubeVideo(title: string, artist: string): Promise<YoutubeMatch | null> {
  for (const query of searchQueries(title, artist)) {
    if (YOUTUBE_API_KEY) {
      const apiMatch = await searchViaApi(query)
      if (apiMatch) return apiMatch
    }

    const match = await searchViaYtSearch(query)
    if (match) return match
  }

  console.warn(`YouTube: no match for "${title}" by ${artist}`)
  return null
}

export async function findYoutubeVideoId(title: string, artist: string): Promise<string | null> {
  const match = await findYoutubeVideo(title, artist)
  return match?.videoId ?? null
}

async function searchViaYtSearch(query: string): Promise<YoutubeMatch | null> {
  try {
    const results = await yts(query)
    const video = results.videos.find((v) => v.videoId && v.seconds > 0 && v.live !== true)
    if (!video?.videoId) return null
    return { videoId: video.videoId, durationMs: video.seconds * 1000 }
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

async function searchViaApi(query: string): Promise<YoutubeMatch | null> {
  const params = new URLSearchParams({
    part: 'snippet',
    q: query,
    type: 'video',
    maxResults: '5',
    key: YOUTUBE_API_KEY,
  })

  try {
    const response = await fetch(`https://www.googleapis.com/youtube/v3/search?${params}`)
    if (!response.ok) {
      const text = await response.text().catch(() => '')
      console.warn(`YouTube API search failed (${response.status}):`, text.slice(0, 200))
      return null
    }

    const data = (await response.json()) as {
      items?: Array<{ id?: { videoId?: string } }>
    }
    const videoId = data.items?.[0]?.id?.videoId
    if (!videoId) return null
    return { videoId, durationMs: 0 }
  } catch (err) {
    console.warn('YouTube API search error:', err)
    return null
  }
}
