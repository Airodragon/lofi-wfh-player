import type { ListenerProfile, Room, WorkStatus } from '../shared/radio.js'
import { getActiveSessionId } from './devices.js'

export const PRESENCE_MIN_MS = 30_000
const STALE_MS = 90_000

interface PresenceEntry {
  sessionId: string
  nickname: string
  avatarId: string
  lastSeen: number
  firstSeen: number
  workStatus: WorkStatus | null
}

const byRoom = new Map<Room, Map<string, PresenceEntry>>(
  (['spotify', 'youtube'] as Room[]).map((room) => [room, new Map()]),
)

const wsConnectionCount = new Map<string, number>()

function roomMap(room: Room): Map<string, PresenceEntry> {
  return byRoom.get(room)!
}

function wsKey(room: Room, sessionId: string): string {
  return `${room}:${sessionId}`
}

export function trackWsSession(room: Room, sessionId: string): void {
  const key = wsKey(room, sessionId)
  wsConnectionCount.set(key, (wsConnectionCount.get(key) ?? 0) + 1)
}

export function untrackWsSession(room: Room, sessionId: string): void {
  const key = wsKey(room, sessionId)
  const next = (wsConnectionCount.get(key) ?? 1) - 1
  if (next <= 0) wsConnectionCount.delete(key)
  else wsConnectionCount.set(key, next)
}

export function hasWsConnection(room: Room, sessionId: string): boolean {
  return (wsConnectionCount.get(wsKey(room, sessionId)) ?? 0) > 0
}

function pruneStale(room: Room) {
  const now = Date.now()
  for (const [sessionId, entry] of roomMap(room)) {
    if (now - entry.lastSeen > STALE_MS || !hasWsConnection(room, sessionId)) {
      roomMap(room).delete(sessionId)
    }
  }
}

export function registerPresence(
  room: Room,
  sessionId: string,
  nickname: string,
  avatarId: string,
  workStatus?: WorkStatus | null,
): void {
  pruneStale(room)
  const now = Date.now()
  const existing = roomMap(room).get(sessionId)
  roomMap(room).set(sessionId, {
    sessionId,
    nickname,
    avatarId,
    lastSeen: now,
    firstSeen: existing?.firstSeen ?? now,
    workStatus: workStatus !== undefined ? workStatus : existing?.workStatus ?? null,
  })
}

export function setWorkStatus(room: Room, sessionId: string, workStatus: WorkStatus | null): void {
  const entry = roomMap(room).get(sessionId)
  if (!entry) return
  entry.workStatus = workStatus
  entry.lastSeen = Date.now()
}

export function touchPresence(room: Room, sessionId: string): void {
  const entry = roomMap(room).get(sessionId)
  if (entry) entry.lastSeen = Date.now()
}

export function removePresence(room: Room, sessionId: string): void {
  roomMap(room).delete(sessionId)
}

export function isSessionLive(room: Room, sessionId: string): boolean {
  if (!hasWsConnection(room, sessionId)) return false
  const entry = roomMap(room).get(sessionId)
  if (!entry) return false
  return Date.now() - entry.lastSeen <= STALE_MS
}

export function hasMinPresence(room: Room, sessionId: string, minMs: number = PRESENCE_MIN_MS): boolean {
  const entry = roomMap(room).get(sessionId)
  if (!entry) return false
  return Date.now() - entry.firstSeen >= minMs
}

export function getEstablishedListenerCount(room: Room): number {
  pruneStale(room)
  const now = Date.now()
  let count = 0
  for (const entry of roomMap(room).values()) {
    if (
      hasWsConnection(room, entry.sessionId) &&
      now - entry.lastSeen <= STALE_MS &&
      now - entry.firstSeen >= PRESENCE_MIN_MS
    ) {
      count++
    }
  }
  return count
}

export function getListenerCount(room: Room): number {
  return getEstablishedListenerCount(room)
}

export function getListeners(room: Room): ListenerProfile[] {
  pruneStale(room)
  const activeSpotify = room === 'spotify' ? getActiveSessionId() : null
  return [...roomMap(room).values()]
    .filter((entry) => hasWsConnection(room, entry.sessionId))
    .sort((a, b) => b.lastSeen - a.lastSeen)
    .map((entry) => ({
      sessionId: entry.sessionId,
      nickname: entry.nickname,
      avatarId: entry.avatarId,
      isActiveSpotifyDevice: activeSpotify === entry.sessionId,
      workStatus: entry.workStatus,
    }))
}

export function startPresenceJanitor(onStaleChange: (room: Room) => void) {
  setInterval(() => {
    for (const room of ['spotify', 'youtube'] as Room[]) {
      const before = roomMap(room).size
      pruneStale(room)
      if (roomMap(room).size !== before) onStaleChange(room)
    }
  }, 10_000)
}

export function getPresenceState(room: Room): {
  onlineCount: number
  listeners: ListenerProfile[]
} {
  return {
    onlineCount: getEstablishedListenerCount(room),
    listeners: getListeners(room),
  }
}
