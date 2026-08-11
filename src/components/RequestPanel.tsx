import { useEffect, useRef, useState } from 'react'
import type { SearchResult } from '../../shared/radio'
import { useRadio } from '../context/RadioProvider'
import { InlineFeedback } from './InlineFeedback'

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

  return { variant: 'error', title: "Couldn't add that song", detail: error }
}

interface RequestPanelProps {
  onOpen?: () => void
}

export function RequestPanel({ onOpen }: RequestPanelProps) {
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

  const close = () => setOpen(false)

  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) close()
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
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
        setFeedback({
          variant: 'success',
          title: 'Added to the queue',
          detail: 'Plays after the current song · vote to skip when majority agrees',
        })
        setQuery('')
        setResults([])
        setTimeout(() => close(), 1400)
      } else {
        setFeedback(formatRequestError(result.error ?? 'Request failed'))
      }
    } finally {
      setRequestingUri(null)
    }
  }

  return (
    <div ref={panelRef} className="relative flex-1 sm:flex-none">
      <button
        type="button"
        onClick={() => {
          setOpen((v) => !v)
          onOpen?.()
        }}
        className="touch-target glass flex w-full items-center justify-center gap-2 rounded-full px-3 py-2.5 text-xs font-medium text-white/80 transition hover:bg-white/10 hover:text-white sm:w-auto sm:py-1.5"
      >
        <RequestIcon />
        Request
      </button>

      {open && (
        <>
          <div
            className="fixed inset-0 z-40 bg-black/50 sm:hidden"
            aria-hidden
            onClick={close}
          />
          <div className="glass-strong fixed inset-x-0 bottom-0 z-50 max-h-[min(85vh,560px)] overflow-hidden rounded-t-2xl p-4 shadow-2xl sm:absolute sm:inset-x-auto sm:bottom-auto sm:right-0 sm:top-full sm:mt-3 sm:max-h-none sm:w-[min(90vw,380px)] sm:rounded-2xl">
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-white/20 sm:hidden" />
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
              enterKeyHint="search"
              className="w-full rounded-xl border border-white/10 bg-white/5 px-3 py-3 text-base text-white placeholder:text-white/40 focus:border-white/25 focus:outline-none sm:py-2 sm:text-sm"
              autoFocus
            />

            {feedback && (
              <InlineFeedback variant={feedback.variant} title={feedback.title} detail={feedback.detail} />
            )}

            <div className="mt-3 max-h-[min(40vh,220px)] overflow-y-auto sm:max-h-52">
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
                    className="flex min-h-[52px] w-full items-center gap-3 rounded-xl px-2 py-2.5 text-left transition hover:bg-white/10 active:bg-white/15 disabled:cursor-wait disabled:opacity-60"
                  >
                    {track.albumArt ? (
                      <img src={track.albumArt} alt="" className="h-11 w-11 rounded-md object-cover" />
                    ) : (
                      <div className="h-11 w-11 rounded-md bg-white/10" />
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
        </>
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
