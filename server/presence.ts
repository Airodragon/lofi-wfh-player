import type { ListenerProfile, Room } from '../shared/radio.js'
import { getActiveSessionId } from './devices.js'

const STALE_MS = 45_000

interface PresenceEntry {
  sessionId: string
  nickname: string
  avatarId: string
  lastSeen: number
}

const byRoom = new Map<Room, Map<string, PresenceEntry>>(
  (['spotify', 'youtube'] as Room[]).map((room) => [room, new Map()]),
)

function roomMap(room: Room): Map<string, PresenceEntry> {
  return byRoom.get(room)!
}

function pruneStale(room: Room) {
  const now = Date.now()
  for (const [sessionId, entry] of roomMap(room)) {
    if (now - entry.lastSeen > STALE_MS) {
      roomMap(room).delete(sessionId)
    }
  }
}

export function registerPresence(
  room: Room,
  sessionId: string,
  nickname: string,
  avatarId: string,
): void {
  pruneStale(room)
  roomMap(room).set(sessionId, {
    sessionId,
    nickname,
    avatarId,
    lastSeen: Date.now(),
  })
}

export function touchPresence(room: Room, sessionId: string): void {
  const entry = roomMap(room).get(sessionId)
  if (entry) entry.lastSeen = Date.now()
}

export function removePresence(room: Room, sessionId: string): void {
  roomMap(room).delete(sessionId)
}

export function getListenerCount(room: Room): number {
  pruneStale(room)
  return roomMap(room).size
}

export function getListeners(room: Room): ListenerProfile[] {
  pruneStale(room)
  const activeSpotify = room === 'spotify' ? getActiveSessionId() : null
  return [...roomMap(room).values()]
    .sort((a, b) => b.lastSeen - a.lastSeen)
    .map((entry) => ({
      sessionId: entry.sessionId,
      nickname: entry.nickname,
      avatarId: entry.avatarId,
      isActiveSpotifyDevice: activeSpotify === entry.sessionId,
    }))
}

export function startPresenceJanitor(onStaleChange: (room: Room) => void) {
  setInterval(() => {
    for (const room of ['spotify', 'youtube'] as Room[]) {
      const before = roomMap(room).size
      pruneStale(room)
      if (roomMap(room).size !== before) onStaleChange(room)
    }
  }, 15_000)
}
