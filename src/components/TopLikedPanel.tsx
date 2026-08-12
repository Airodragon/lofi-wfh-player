import { useEffect, useState } from 'react'
import { useRadio } from '../context/RadioProvider'
import type { TopLikedTrack } from '../../shared/radio'

export function TopLikedPanel() {
  const { fetchTopLiked, state } = useRadio()
  const [open, setOpen] = useState(false)
  const [tracks, setTracks] = useState<TopLikedTrack[]>([])
  const [loading, setLoading] = useState(false)

  const likeCount = state.nowPlaying?.likeCount

  useEffect(() => {
    if (!open) return
    let cancelled = false
    setLoading(true)
    fetchTopLiked()
      .then((data) => {
        if (!cancelled) setTracks(data)
      })
      .catch(() => {
        if (!cancelled) setTracks([])
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, fetchTopLiked, likeCount, state.nowPlaying?.spotifyUri])

  return (
    <div className="absolute bottom-28 left-4 z-30 sm:bottom-32 sm:left-6">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="glass mb-2 flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-medium text-white/80 transition hover:bg-white/10"
      >
        Top liked
      </button>

      {open && (
        <div className="glass-strong w-[min(90vw,320px)] rounded-2xl p-3 shadow-2xl">
          <p className="mb-2 text-xs font-semibold text-white/80">Most liked songs</p>

          {loading ? (
            <p className="py-6 text-center text-xs text-white/45">Loading…</p>
          ) : tracks.length === 0 ? (
            <p className="py-6 text-center text-xs text-white/45">No likes yet — be the first</p>
          ) : (
            <div className="max-h-48 space-y-1 overflow-y-auto">
              {tracks.map((item, i) => (
                <div
                  key={item.spotifyUri}
                  className="flex items-center gap-2 rounded-xl px-2 py-1.5 hover:bg-white/5"
                >
                  <span className="w-4 text-[10px] tabular-nums text-white/30">{i + 1}</span>
                  {item.albumArt ? (
                    <img src={item.albumArt} alt="" className="h-8 w-8 rounded object-cover" />
                  ) : (
                    <div className="flex h-8 w-8 items-center justify-center rounded bg-white/10 text-white/30">
                      <MusicNoteIcon />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs text-white">{item.title}</p>
                    <p className="truncate text-[10px] text-white/50">{item.artist}</p>
                  </div>
                  <span className="flex items-center gap-1 rounded-full bg-rose-500/15 px-2 py-1 text-[10px] font-medium tabular-nums text-rose-200 ring-1 ring-rose-400/20">
                    <HeartMini />
                    {item.likes}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function HeartMini() {
  return (
    <svg viewBox="0 0 24 24" className="h-3 w-3 fill-current" aria-hidden>
      <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
    </svg>
  )
}

function MusicNoteIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4 fill-current" aria-hidden>
      <path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z" />
    </svg>
  )
}
