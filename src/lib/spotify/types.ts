export interface SpotifyImage {
  url: string
  height: number | null
  width: number | null
}

export interface SpotifyTrack {
  id: string
  name: string
  uri: string
  duration_ms: number
  artists: { name: string }[]
  album: {
    name: string
    images: SpotifyImage[]
  }
}

export interface SpotifyPlaybackState {
  paused: boolean
  position: number
  duration: number
  track: SpotifyTrack | null
  shuffle: boolean
}

export interface SpotifyPlayer {
  connect: () => Promise<boolean>
  disconnect: () => void
  activateElement: () => Promise<void>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  addListener: (event: string, callback: (data: any) => void) => void
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  removeListener: (event: string, callback?: (data: any) => void) => void
  getCurrentState: () => Promise<SpotifyPlayerState | null>
  setVolume: (volume: number) => Promise<void>
  pause: () => Promise<void>
  resume: () => Promise<void>
  togglePlay: () => Promise<void>
  seek: (positionMs: number) => Promise<void>
  previousTrack: () => Promise<void>
  nextTrack: () => Promise<void>
}

export interface SpotifyPlayerState {
  paused: boolean
  position: number
  duration: number
  shuffle: boolean
  track_window: {
    current_track: SpotifyTrack
  }
}

declare global {
  interface Window {
    Spotify?: {
      Player: new (options: {
        name: string
        getOAuthToken: (cb: (token: string) => void) => void
        volume: number
      }) => SpotifyPlayer
    }
    onSpotifyWebPlaybackSDKReady?: () => void
  }
}

export {}
