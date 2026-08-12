import { useEffect, useMemo, useRef, useState } from 'react'
import { AvatarImage } from './Avatar'
import type { ListenerProfile } from '../../shared/radio'

interface OnlinePanelProps {
  listeners: ListenerProfile[]
  currentSessionId: string
}

export function OnlinePanel({ listeners, currentSessionId }: OnlinePanelProps) {
  const [open, setOpen] = useState(false)
  const panelRef = useRef<HTMLDivElement>(null)

  const sorted = useMemo(
    () =>
      [...listeners].sort((a, b) =>
        a.nickname.localeCompare(b.nickname, undefined, { sensitivity: 'base' }),
      ),
    [listeners],
  )

  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const visible = sorted.slice(0, 3)
  const overflow = sorted.length - visible.length

  return (
    <div ref={panelRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="glass flex items-center gap-2 rounded-full py-1 pl-1.5 pr-2.5 text-xs font-medium text-white/80 transition hover:bg-white/10"
        aria-expanded={open}
      >
        <span className="flex -space-x-2">
          {visible.length === 0 ? (
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-white/10 text-[10px] text-white/40">
              0
            </span>
          ) : (
            visible.map((listener) => (
              <AvatarImage
                key={listener.sessionId}
                avatarId={listener.avatarId}
                className="h-7 w-7 rounded-full object-cover ring-2 ring-black/40"
                alt=""
              />
            ))
          )}
        </span>
        <span className="tabular-nums text-white/70">
          {sorted.length} online{overflow > 0 ? ` · +${overflow}` : ''}
        </span>
      </button>

      {open && (
        <div className="glass-strong absolute left-0 top-full z-50 mt-2 w-[min(90vw,280px)] rounded-2xl p-3 shadow-2xl">
          <p className="mb-3 text-xs font-semibold text-white/80">
            Listening now · {sorted.length}
          </p>
          {sorted.length === 0 ? (
            <p className="py-4 text-center text-xs text-white/45">You&apos;re the first one here</p>
          ) : (
            <ul className="max-h-64 space-y-1 overflow-y-auto">
              {sorted.map((listener) => (
                <li
                  key={listener.sessionId}
                  className={`flex items-center gap-2.5 rounded-xl px-2 py-2 ${
                    listener.sessionId === currentSessionId ? 'bg-white/10' : 'hover:bg-white/5'
                  }`}
                >
                  <AvatarImage
                    avatarId={listener.avatarId}
                    className="h-8 w-8 rounded-full object-cover ring-1 ring-white/20"
                    alt=""
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm text-white">
                      {listener.nickname}
                      {listener.sessionId === currentSessionId && (
                        <span className="ml-1.5 text-[10px] text-white/40">(you)</span>
                      )}
                    </p>
                  </div>
                  {listener.isActiveSpotifyDevice ? (
                    <span
                      className="shrink-0 rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-medium text-emerald-200 ring-1 ring-emerald-400/25"
                      title="This listener's browser is playing audio for the whole room"
                    >
                      Speaker
                    </span>
                  ) : (
                    <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-400/60" title="Listening" />
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
