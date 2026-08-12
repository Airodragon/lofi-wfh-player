import { useEffect, useState, useSyncExternalStore } from 'react'
import { useRadio } from '../context/RadioProvider'

const FOCUS_MS = 25 * 60 * 1000
const BREAK_MS = 5 * 60 * 1000

type Mode = 'idle' | 'focus' | 'break'

interface TimerState {
  mode: Mode
  endsAt: number
}

let timerState: TimerState = { mode: 'idle', endsAt: 0 }
const listeners = new Set<() => void>()

function getTimerSnapshot() {
  return timerState
}

function subscribeTimer(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function setTimerState(next: TimerState) {
  timerState = next
  for (const listener of listeners) listener()
}

function formatClock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000))
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${m}:${s.toString().padStart(2, '0')}`
}

function softChime() {
  try {
    const ctx = new AudioContext()
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.value = 528
    gain.gain.value = 0.04
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start()
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.8)
    osc.stop(ctx.currentTime + 0.85)
    window.setTimeout(() => void ctx.close(), 1000)
  } catch {
    // ignore
  }
}

export function FocusTimer({ compact }: { compact?: boolean }) {
  const { setWorkStatus } = useRadio()
  const { mode, endsAt } = useSyncExternalStore(subscribeTimer, getTimerSnapshot, getTimerSnapshot)
  const [remaining, setRemaining] = useState(0)

  useEffect(() => {
    if (mode === 'idle') {
      setRemaining(0)
      return
    }
    const tick = () => {
      const left = Math.max(0, endsAt - Date.now())
      setRemaining(left)
      if (left <= 0) {
        softChime()
        if (mode === 'focus') {
          setTimerState({ mode: 'break', endsAt: Date.now() + BREAK_MS })
          setWorkStatus('break')
        } else {
          setTimerState({ mode: 'idle', endsAt: 0 })
          setWorkStatus(null)
        }
      }
    }
    tick()
    const id = window.setInterval(tick, 250)
    return () => clearInterval(id)
  }, [mode, endsAt, setWorkStatus])

  const startFocus = () => {
    setTimerState({ mode: 'focus', endsAt: Date.now() + FOCUS_MS })
    setWorkStatus('focusing')
  }

  const stop = () => {
    setTimerState({ mode: 'idle', endsAt: 0 })
    setWorkStatus(null)
  }

  if (compact && mode === 'idle') {
    return (
      <button
        type="button"
        onClick={startFocus}
        className="glass rounded-full px-2.5 py-1.5 text-[11px] font-medium text-white/75 hover:bg-white/10"
        title="Start 25m focus"
      >
        Focus
      </button>
    )
  }

  if (mode === 'idle') {
    return (
      <button
        type="button"
        onClick={startFocus}
        className="glass flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-xs font-medium text-white/80 transition hover:bg-white/10"
        title="25 / 5 focus timer"
      >
        Focus 25
      </button>
    )
  }

  return (
    <button
      type="button"
      onClick={stop}
      className="glass flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-xs font-medium tabular-nums text-amber-100/90 ring-1 ring-amber-300/20 transition hover:bg-white/10"
      title="Stop timer"
    >
      {mode === 'focus' ? 'Focus' : 'Break'} {formatClock(remaining)}
    </button>
  )
}
