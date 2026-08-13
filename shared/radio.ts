export type Room = 'spotify' | 'youtube'

export const YOUTUBE_DEFAULT_VIDEO_ID = 'XHjxj78AYc0'

export const ROOMS: Room[] = ['spotify', 'youtube']

export function isRoom(value: string): value is Room {
  return value === 'spotify' || value === 'youtube'
}

export type StationSource = 'request' | 'community_likes' | 'default' | 'autopilot'

export type WorkStatus = 'focusing' | 'break' | 'afk'

export const WORK_STATUSES: WorkStatus[] = ['focusing', 'break', 'afk']

export function isWorkStatus(value: string): value is WorkStatus {
  return value === 'focusing' || value === 'break' || value === 'afk'
}

export interface TrackInfo {
  spotifyUri: string
  title: string
  artist: string
  albumArt: string | null
  durationMs: number
  youtubeVideoId: string | null
  requesterNickname?: string | null
  requesterAvatarId?: string | null
  likeCount?: number
  likeable?: boolean
  /** How this track entered now-playing when it wasn't a listener request */
  stationSource?: StationSource
}

export interface PresenceMoment {
  id: string
  kind: 'request' | 'bump' | 'skip'
  nickname: string
  avatarId?: string | null
  detail: string
  createdAt: number
}

export interface TopLikedTrack {
  spotifyUri: string
  title: string
  artist: string
  albumArt: string | null
  likes: number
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
  workStatus?: WorkStatus | null
}

export interface LeaderboardEntry {
  sessionId: string
  nickname: string
  avatarId: string
  count: number
}

export interface Leaderboard {
  likesReceived: LeaderboardEntry[]
  requests: LeaderboardEntry[]
  votesCast: LeaderboardEntry[]
  skipVotes: LeaderboardEntry[]
}

export interface SkipVoter {
  sessionId: string
  nickname: string
  avatarId: string
}

export interface ChatMessage {
  id: number
  room: Room
  sessionId: string
  nickname: string
  avatarId: string
  text: string
  createdAt: number
  trackTitle?: string | null
  trackArtist?: string | null
}

export const CHAT_MAX_LENGTH = 280
export const CHAT_HISTORY_LIMIT = 1000
export const CHAT_COOLDOWN_MS = 5_000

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
  /** Present for YouTube-room search results (WYSIWYG playback). */
  youtubeVideoId?: string
}

export function skipVoteThresholdFor(onlineCount: number): number {
  return Math.max(1, Math.ceil(onlineCount * 0.5))
}
