import { useEffect, useRef, useState } from 'react'
import type { SearchResult } from '../../shared/radio'
import { useRadio } from '../context/RadioProvider'
import { InlineFeedback } from './InlineFeedback'
import { recordPersonalHistory } from './PersonalHistoryPanel'

type RequestFeedback =
  | { variant: 'success'; title: string; detail: string }
  | { variant: 'error'; title: string; detail?: string }

function formatRequestError(error: string): RequestFeedback {
  if (error.startsWith('Wait ')) {
    return {
      variant: 'error',
      title: 'Hold on a sec',
      detail: error.replace('Wait ', 'Try again in '),
    }
  }
  if (error === 'already_in_queue') {
    return {
      variant: 'error',
      title: 'Already in the queue',
      detail: 'Vote to bump it instead of requesting again',
    }
  }
  if (error === 'currently_playing') {
    return {
      variant: 'error',
      title: 'Playing right now',
      detail: 'That track is already on the live radio',
    }
  }
  if (error === 'recently_played') {
    return {
      variant: 'error',
      title: 'Played recently',
      detail: 'Give the room a break — try again later or pick something else',
    }
  }
  if (error === 'no_youtube_match') {
    return {
      variant: 'error',
      title: 'No YouTube match',
      detail: 'We couldn’t find a clean audio match for the YouTube room',
    }
  }
  if (error.toLowerCase().includes('rate limit')) {
    return {
      variant: 'error',
      title: 'Slow down',
      detail: error,
    }
  }

  return { variant: 'error', title: "Couldn't add that song", detail: error }
}

export function RequestPanel() {
  const { search, requestTrack } = useRadio()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<SearchResult[]>([])
  const [loading, setLoading] = useState(false)
  const [requestingUri, setRequestingUri] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<RequestFeedback | null>(null)
  const [searchError, setSearchError] = useState<string | null>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const debounceRef = useRef<number | null>(null)

  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) setOpen(false)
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

  useEffect(() => {
    if (!query.trim()) {
      setResults([])
      setSearchError(null)
      return
    }
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = window.setTimeout(async () => {
      setLoading(true)
      setSearchError(null)
      try {
        const data = await search(query)
        setResults(data)
        if (data.length === 0) setSearchError('No tracks found — try another search')
      } catch {
        setResults([])
        setSearchError('Search failed — check your connection')
      } finally {
        setLoading(false)
      }
    }, 350)
  }, [query, search])

  const handleRequest = async (uri: string) => {
    setFeedback(null)
    setRequestingUri(uri)
    try {
      const result = await requestTrack(uri)
      if (result.ok) {
        const track = results.find((t) => t.spotifyUri === uri)
        if (track) {
          recordPersonalHistory({
            spotifyUri: track.spotifyUri,
            title: track.title,
            artist: track.artist,
            albumArt: track.albumArt,
            kind: 'requested',
          })
        }
        setFeedback({
          variant: 'success',
          title: result.message === 'playing' ? 'Playing next' : 'Added to the queue',
          detail:
            result.message === 'playing'
              ? 'Cutting in over the station filler · vote to skip when majority agrees'
              : 'Plays after the current song · vote to bump it up · 3 min between requests',
        })
        setQuery('')
        setResults([])
        setTimeout(() => setOpen(false), 1400)
      } else {
        setFeedback(formatRequestError(result.error ?? 'Request failed'))
      }
    } finally {
      setRequestingUri(null)
    }
  }

  return (
    <div ref={panelRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="glass flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-medium text-white/80 transition hover:bg-white/10 hover:text-white"
      >
        <RequestIcon />
        Request
      </button>

      {open && (
        <div className="glass-strong absolute right-0 top-full z-50 mt-3 w-[min(90vw,380px)] rounded-2xl p-4 shadow-2xl">
          <p className="mb-1 text-sm font-semibold text-white">Request a song</p>
          <p className="mb-3 text-[11px] text-white/50">Most votes play next</p>

          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setFeedback(null)
            }}
            placeholder="Search tracks..."
            className="w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white placeholder:text-white/40 focus:border-white/25 focus:outline-none"
            autoFocus
          />

          {feedback && (
            <InlineFeedback variant={feedback.variant} title={feedback.title} detail={feedback.detail} />
          )}

          <div className="mt-3 max-h-52 overflow-y-auto">
            {loading && <p className="text-xs text-white/40">Searching…</p>}
            {!loading && searchError && (
              <p className="py-3 text-center text-xs text-white/45">{searchError}</p>
            )}
            {!loading &&
              results.map((track) => (
                <button
                  key={track.spotifyUri}
                  type="button"
                  onClick={() => handleRequest(track.spotifyUri)}
                  disabled={requestingUri !== null}
                  className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left transition hover:bg-white/10 disabled:cursor-wait disabled:opacity-60"
                >
                  {track.albumArt ? (
                    <img src={track.albumArt} alt="" className="h-10 w-10 rounded-md object-cover" />
                  ) : (
                    <div className="h-10 w-10 rounded-md bg-white/10" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm text-white">{track.title}</p>
                    <p className="truncate text-xs text-white/50">{track.artist}</p>
                  </div>
                  {requestingUri === track.spotifyUri && (
                    <span className="text-xs text-white/40">Adding…</span>
                  )}
                </button>
              ))}
          </div>
        </div>
      )}
    </div>
  )
}

function RequestIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4 fill-none stroke-current stroke-2" aria-hidden>
      <path d="M12 5v14M5 12h14" />
    </svg>
  )
}
