/** Spotify playback room is opt-in via VITE_SPOTIFY_ROOM_ENABLED=true. Default: off. */
export function isSpotifyRoomEnabled(): boolean {
  return import.meta.env.VITE_SPOTIFY_ROOM_ENABLED === 'true'
}
