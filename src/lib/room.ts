import type { Room } from '../../shared/radio'

export const ROOM_STORAGE_KEY = 'lofi_room'

export function getStoredRoom(): Room | null {
  const value = sessionStorage.getItem(ROOM_STORAGE_KEY)
  if (value === 'spotify' || value === 'youtube') return value
  return null
}

export function storeRoom(room: Room) {
  sessionStorage.setItem(ROOM_STORAGE_KEY, room)
}

export function clearStoredRoom() {
  sessionStorage.removeItem(ROOM_STORAGE_KEY)
}

export function roomLabel(room: Room): string {
  return room === 'spotify' ? 'Spotify' : 'YouTube'
}
