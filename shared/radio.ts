export interface TrackInfo {
  spotifyUri: string
  title: string
  artist: string
  albumArt: string | null
  durationMs: number
}

export interface QueueItem extends TrackInfo {
  id: number
  votes: number
}

export interface RadioState {
  nowPlaying: TrackInfo | null
  startedAt: number | null
  paused: boolean
  queue: QueueItem[]
  onlineCount: number
}

export interface SearchResult {
  spotifyUri: string
  title: string
  artist: string
  albumArt: string | null
  durationMs: number
}
