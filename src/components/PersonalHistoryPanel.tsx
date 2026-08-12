import { useEffect, useState } from 'react'
import { useRadio } from '../context/RadioProvider'

const HISTORY_KEY = 'lofi_wfh_personal_history'
const MAX_ITEMS = 40

export interface HistoryItem {
  spotifyUri: string
  title: string
  artist: string
  albumArt: string | null
  kind: 'liked' | 'requested'
  at: number
}

function loadHistory(): HistoryItem[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as HistoryItem[]
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function saveHistory(items: HistoryItem[]) {
  localStorage.setItem(HISTORY_KEY, JSON.stringify(items.slice(0, MAX_ITEMS)))
}

export function recordPersonalHistory(item: Omit<HistoryItem, 'at'>) {
  const next = [
    { ...item, at: Date.now() },
    ...loadHistory().filter((h) => !(h.spotifyUri === item.spotifyUri && h.kind === item.kind)),
  ].slice(0, MAX_ITEMS)
  saveHistory(next)
}

export function PersonalHistoryPanel() {
  const { state, hasLiked } = useRadio()
  const [open, setOpen] = useState(false)
  const [items, setItems] = useState<HistoryItem[]>(() => loadHistory())

  useEffect(() => {
    if (!open) return
    setItems(loadHistory())
  }, [open, hasLiked, state.queue.length])

  const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000
  const recent = items.filter((i) => i.at >= weekAgo)

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="glass flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-xs font-medium text-white/80 transition hover:bg-white/10"
        title="Your recent likes & requests"
      >
        History
      </button>

      {open && (
        <div className="glass-strong absolute right-0 top-full z-50 mt-2 w-[min(92vw,300px)] rounded-2xl p-3 shadow-2xl">
          <p className="mb-2 text-xs font-semibold text-white/80">Your week</p>
          {recent.length === 0 ? (
            <p className="py-6 text-center text-xs text-white/45">
              Like or request songs — they&apos;ll show up here
            </p>
          ) : (
            <ul className="max-h-56 space-y-1 overflow-y-auto">
              {recent.map((item) => (
                <li key={`${item.kind}-${item.spotifyUri}-${item.at}`} className="flex items-center gap-2 rounded-xl px-2 py-1.5">
                  {item.albumArt ? (
                    <img src={item.albumArt} alt="" className="h-8 w-8 rounded object-cover" />
                  ) : (
                    <div className="h-8 w-8 rounded bg-white/10" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs text-white">{item.title}</p>
                    <p className="truncate text-[10px] text-white/45">
                      {item.kind === 'liked' ? 'Liked' : 'Requested'} · {item.artist}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
