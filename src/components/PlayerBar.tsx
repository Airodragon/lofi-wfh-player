import { useRadio } from '../context/RadioProvider'
import { ProgressBar } from './ProgressBar'

export function PlayerBar() {
  const { state, localPosition, togglePlay, skip, error } = useRadio()

  const track = state.nowPlaying
  const title = track?.title ?? 'Loading radio...'
  const artist = track?.artist ?? 'Lo-Fi WFH'
  const albumArt = track?.albumArt
  const duration = track?.durationMs ?? 0

  return (
    <footer className="absolute bottom-0 left-0 right-0 z-20 flex justify-center px-4 pb-6">
      <div className="glass-strong flex w-full max-w-3xl items-center gap-4 rounded-full px-4 py-3 shadow-2xl sm:px-5 sm:py-4">
        <div className="h-12 w-12 shrink-0 overflow-hidden rounded-full bg-white/10 sm:h-14 sm:w-14">
          {albumArt ? (
            <img src={albumArt} alt="" className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-white/30">
              <MusicIcon />
            </div>
          )}
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-white sm:text-base">{title}</p>
            <p className="truncate text-xs text-white/50">{artist}</p>
          </div>
          <ProgressBar
            position={localPosition}
            duration={duration}
            onSeek={() => {}}
          />
        </div>

        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          <button
            type="button"
            aria-label={state.paused ? 'Play' : 'Pause'}
            onClick={togglePlay}
            className="flex h-11 w-11 items-center justify-center rounded-full bg-white text-black transition hover:scale-105 sm:h-12 sm:w-12"
          >
            {state.paused ? <PlayIcon /> : <PauseIcon />}
          </button>

          <ControlButton label="Next track" onClick={skip}>
            <NextIcon />
          </ControlButton>
        </div>
      </div>

      {error && (
        <p className="absolute -top-8 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-red-900/80 px-3 py-1 text-xs text-red-200">
          {error}
        </p>
      )}
    </footer>
  )
}

function ControlButton({
  label,
  onClick,
  children,
}: {
  label: string
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="flex h-9 w-9 items-center justify-center rounded-full text-white/80 transition hover:bg-white/10 hover:text-white"
    >
      {children}
    </button>
  )
}

function PlayIcon() {
  return (
    <svg viewBox="0 0 24 24" className="ml-0.5 h-5 w-5 fill-current" aria-hidden>
      <path d="M8 5v14l11-7z" />
    </svg>
  )
}

function PauseIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5 fill-current" aria-hidden>
      <path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z" />
    </svg>
  )
}

function NextIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5 fill-current" aria-hidden>
      <path d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z" />
    </svg>
  )
}

function MusicIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-6 w-6 fill-current" aria-hidden>
      <path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z" />
    </svg>
  )
}
