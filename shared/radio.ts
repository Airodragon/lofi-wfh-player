export type Room = 'spotify' | 'youtube'

export const YOUTUBE_DEFAULT_VIDEO_ID = 'XHjxj78AYc0'

export const ROOMS: Room[] = ['spotify', 'youtube']

export function isRoom(value: string): value is Room {
  return value === 'spotify' || value === 'youtube'
}

export interface TrackInfo {
  spotifyUri: string
  title: string
  artist: string
  albumArt: string | null
  durationMs: number
  youtubeVideoId: string | null
}

export interface QueueItem extends TrackInfo {
  id: number
  votes: number
  requesterNickname: string | null
  requesterAvatarId: string | null
}

export interface ListenerProfile {
  sessionId: string
  nickname: string
  avatarId: string
  isActiveSpotifyDevice?: boolean
}

export interface LeaderboardEntry {
  sessionId: string
  nickname: string
  avatarId: string
  count: number
}

export interface Leaderboard {
  requests: LeaderboardEntry[]
  votesCast: LeaderboardEntry[]
  skipVotes: LeaderboardEntry[]
}

export interface SkipVoter {
  sessionId: string
  nickname: string
  avatarId: string
}

export type PlaybackStatus = 'idle' | 'loading' | 'buffering' | 'playing' | 'error'

export interface PresenceState {
  onlineCount: number
  listeners: ListenerProfile[]
}

export interface RadioState {
  nowPlaying: TrackInfo | null
  startedAt: number | null
  positionMs: number | null
  paused: boolean
  queue: QueueItem[]
  onlineCount: number
  listeners: ListenerProfile[]
  skipVoteCount: number
  skipVoteThreshold: number
  activeSpotifySessionId: string | null
  room?: Room
}

export interface SearchResult {
  spotifyUri: string
  title: string
  artist: string
  albumArt: string | null
  durationMs: number
}

export function skipVoteThresholdFor(onlineCount: number): number {
  return Math.max(1, Math.ceil(onlineCount * 0.5))
}
