import { useEffect, useRef, useState } from 'react'
import { AvatarImage } from './Avatar'
import type { Leaderboard, LeaderboardEntry } from '../../shared/radio'

interface LeaderboardPanelProps {
  room: string
  sessionId: string
  fetchLeaderboard: () => Promise<Leaderboard>
}

export function LeaderboardPanel({ sessionId, fetchLeaderboard }: LeaderboardPanelProps) {
  const [open, setOpen] = useState(false)
  const [data, setData] = useState<Leaderboard | null>(null)
  const [loading, setLoading] = useState(false)
  const panelRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    setLoading(true)
    fetchLeaderboard()
      .then(setData)
      .finally(() => setLoading(false))
  }, [open, fetchLeaderboard])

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

  return (
    <div ref={panelRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        title="Room stats"
        className="glass flex h-8 w-8 items-center justify-center rounded-full text-white/70 transition hover:bg-white/10 hover:text-white"
      >
        <TrophyIcon />
      </button>

      {open && (
        <div className="glass-strong absolute right-0 top-full z-50 mt-2 w-[min(calc(100vw-2rem),36rem)] rounded-2xl p-4 shadow-2xl sm:w-[min(calc(100vw-3rem),42rem)]">
          <p className="mb-3 text-sm font-semibold text-white">Room stats</p>
          {loading ? (
            <p className="py-8 text-center text-xs text-white/45">Loading…</p>
          ) : data ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <StatColumn title="Likes received" entries={data.likesReceived ?? []} sessionId={sessionId} />
              <StatColumn title="Songs requested" entries={data.requests} sessionId={sessionId} />
              <StatColumn title="Votes cast" entries={data.votesCast} sessionId={sessionId} />
              <StatColumn title="Skip votes" entries={data.skipVotes} sessionId={sessionId} />
            </div>
          ) : (
            <p className="py-8 text-center text-xs text-white/45">No stats yet — request a song!</p>
          )}
        </div>
      )}
    </div>
  )
}

function StatColumn({
  title,
  entries,
  sessionId,
}: {
  title: string
  entries: LeaderboardEntry[]
  sessionId: string
}) {
  return (
    <div className="min-w-0 rounded-xl bg-white/5 p-3">
      <p className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-white/45">{title}</p>
      {entries.length === 0 ? (
        <p className="py-4 text-center text-xs text-white/35">—</p>
      ) : (
        <ul className="max-h-52 space-y-0.5 overflow-y-auto pr-0.5">
          {entries.map((entry, i) => (
            <li
              key={entry.sessionId}
              className={`flex items-center gap-2 rounded-lg px-2 py-1.5 ${
                entry.sessionId === sessionId ? 'bg-white/10 ring-1 ring-white/10' : 'hover:bg-white/5'
              }`}
            >
              <span className="w-4 shrink-0 text-[10px] font-medium tabular-nums text-white/35">
                {i + 1}
              </span>
              <AvatarImage
                avatarId={entry.avatarId}
                className="h-7 w-7 shrink-0 rounded-full object-cover ring-1 ring-white/15"
                alt=""
              />
              <span
                className="min-w-0 flex-1 truncate text-xs text-white/90"
                title={entry.nickname}
              >
                {entry.nickname}
              </span>
              <span className="shrink-0 rounded-md bg-white/10 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-white/70">
                {entry.count}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function TrophyIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4 fill-none stroke-current stroke-2" aria-hidden>
      <path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 01-10 0V4zM17 4h2a2 2 0 012 2v1a4 4 0 01-4 4M7 4H5a2 2 0 00-2 2v1a4 4 0 004 4" />
    </svg>
  )
}
