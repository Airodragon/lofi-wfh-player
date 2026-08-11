import { fetchVideoMetadata } from './youtube.js'
import { YOUTUBE_DEFAULT_VIDEO_ID } from '../shared/radio.js'

export const DEFAULT_VIDEO_ID = process.env.YOUTUBE_DEFAULT_VIDEO_ID ?? YOUTUBE_DEFAULT_VIDEO_ID

export interface DefaultYoutubeTrack {
  spotifyUri: string
  title: string
  artist: string
  albumArt: string | null
  durationMs: number
  youtubeVideoId: string
  youtubeDurationMs: number
}

const FALLBACK: DefaultYoutubeTrack = {
  spotifyUri: `youtube:${DEFAULT_VIDEO_ID}`,
  title: 'Lo-Fi Radio',
  artist: 'Chill Beats',
  albumArt: null,
  durationMs: 180_000,
  youtubeVideoId: DEFAULT_VIDEO_ID,
  youtubeDurationMs: 180_000,
}

let cachedTrack: DefaultYoutubeTrack = { ...FALLBACK, spotifyUri: `youtube:${DEFAULT_VIDEO_ID}` }

export async function initDefaultYoutubeTrack(): Promise<void> {
  const meta = await fetchVideoMetadata(DEFAULT_VIDEO_ID)
  if (!meta) {
    console.warn(`YouTube default: using fallback metadata for ${DEFAULT_VIDEO_ID}`)
    cachedTrack = { ...FALLBACK, spotifyUri: `youtube:${DEFAULT_VIDEO_ID}` }
    return
  }

  const durationMs = meta.durationMs > 0 ? meta.durationMs : 180_000
  cachedTrack = {
    spotifyUri: `youtube:${meta.videoId}`,
    title: meta.title,
    artist: meta.channel,
    albumArt: meta.thumbnailUrl,
    durationMs,
    youtubeVideoId: meta.videoId,
    youtubeDurationMs: durationMs,
  }
  console.log(`YouTube default track: "${cachedTrack.title}" (${DEFAULT_VIDEO_ID})`)
}

export function getDefaultYoutubeTrack(): DefaultYoutubeTrack {
  return cachedTrack
}

export function isDefaultYoutubeUri(spotifyUri: string): boolean {
  return spotifyUri === `youtube:${DEFAULT_VIDEO_ID}`
}
