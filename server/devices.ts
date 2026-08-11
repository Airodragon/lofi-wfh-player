interface RegisteredListener {
  sessionId: string
  deviceId: string
  lastSeen: number
}

const listeners = new Map<string, RegisteredListener>()
let activeSessionId: string | null = null

const STALE_MS = 90_000

function pickMostRecent(excludeSessionId?: string): RegisteredListener | null {
  let best: RegisteredListener | null = null
  for (const listener of listeners.values()) {
    if (excludeSessionId && listener.sessionId === excludeSessionId) continue
    if (!best || listener.lastSeen > best.lastSeen) best = listener
  }
  return best
}

function pruneStale() {
  const now = Date.now()
  for (const [sessionId, listener] of listeners) {
    if (now - listener.lastSeen > STALE_MS) {
      listeners.delete(sessionId)
      if (activeSessionId === sessionId) activeSessionId = null
    }
  }
}

export function getActiveDeviceId(): string | null {
  if (!activeSessionId) return null
  return listeners.get(activeSessionId)?.deviceId ?? null
}

export function getActiveSessionId(): string | null {
  return activeSessionId
}

export function getListenerCount(): number {
  return listeners.size
}

export function touchListener(sessionId: string) {
  const listener = listeners.get(sessionId)
  if (listener) listener.lastSeen = Date.now()
}

/** Register a Spotify Web Playback device. Returns true if this listener is now active. */
export function registerListener(sessionId: string, deviceId: string): boolean {
  pruneStale()

  const existing = listeners.get(sessionId)
  listeners.set(sessionId, {
    sessionId,
    deviceId,
    lastSeen: Date.now(),
  })

  const activeMissing = !activeSessionId || !listeners.has(activeSessionId)
  const becameActive = activeMissing || activeSessionId === sessionId

  if (becameActive) {
    activeSessionId = sessionId
    return true
  }

  // Keep current active listener; this one joins as backup.
  if (existing?.deviceId !== deviceId && activeSessionId === sessionId) {
    activeSessionId = sessionId
    return true
  }

  return false
}

/** Remove listener. Returns promoted device id when the active listener left. */
export function unregisterListener(sessionId: string): string | null {
  const wasActive = activeSessionId === sessionId
  listeners.delete(sessionId)

  if (!wasActive) return null

  activeSessionId = null
  const next = pickMostRecent()
  if (!next) return null

  activeSessionId = next.sessionId
  return next.deviceId
}

/** Pick another listener when active device playback fails. Returns new device id or null. */
export function rotateActiveDevice(failedDeviceId: string): string | null {
  const failedSession = [...listeners.entries()].find(([, l]) => l.deviceId === failedDeviceId)?.[0]
  if (failedSession) listeners.delete(failedSession)

  if (activeSessionId === failedSession) activeSessionId = null

  const next = pickMostRecent()
  if (!next) return null

  activeSessionId = next.sessionId
  return next.deviceId
}

export function startDeviceJanitor(onPromote: (deviceId: string) => Promise<void>) {
  setInterval(() => {
    const before = activeSessionId
    pruneStale()

    if (before && !listeners.has(before)) {
      const next = pickMostRecent()
      activeSessionId = next?.sessionId ?? null
      if (next) {
        onPromote(next.deviceId).catch((err) => console.warn('Device handoff:', err))
      }
    }
  }, 15_000)
}
