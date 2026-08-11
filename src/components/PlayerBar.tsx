import { useRadio } from '../context/RadioProvider'
import { ProgressBar } from './ProgressBar'

export function PlayerBar() {
  const {
    state,
    localPosition,
    playbackStatus,
    voteSkip,
    error,
    isVotingSkip,
    hasVotedSkip,
    skipCooldownSec,
  } = useRadio()

  const track = state.nowPlaying
  const isInitialLoad = !track
  const isTrackLoading = playbackStatus === 'loading'
  const isBuffering = playbackStatus === 'buffering'
  const showProgressLoading = isTrackLoading || isBuffering
  const isLive = !isInitialLoad && playbackStatus === 'playing' && !showProgressLoading

  const skipCount = state.skipVoteCount
  const skipThreshold = state.skipVoteThreshold
  const onSkipCooldown = skipCooldownSec > 0
  const skipLabel = onSkipCooldown
    ? `${Math.ceil(skipCooldownSec / 60)}m`
    : hasVotedSkip
      ? 'Voted'
      : `${skipCount}/${skipThreshold}`

  const title = isInitialLoad ? 'Tuning in…' : track.title
  const artist = isInitialLoad ? 'Lo-Fi WFH Radio · 24/7' : track.artist
  const albumArt = track?.albumArt
  const duration = track?.durationMs ?? 0

  return (
    <footer className="safe-bottom absolute bottom-0 left-0 right-0 z-20 flex justify-center px-3 pb-3 sm:px-4 sm:pb-6">
      <div className="glass-strong flex w-full max-w-3xl items-center gap-3 rounded-2xl px-3 py-2.5 shadow-2xl sm:gap-4 sm:rounded-full sm:px-5 sm:py-4">
        <div className="relative h-11 w-11 shrink-0 overflow-hidden rounded-xl bg-white/10 sm:h-14 sm:w-14 sm:rounded-2xl">
          {isInitialLoad ? (
            <div className="h-full w-full animate-pulse bg-white/10" />
          ) : albumArt ? (
            <img src={albumArt} alt="" className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-white/30">
              <MusicIcon />
            </div>
          )}
          {isLive && (
            <span className="absolute bottom-0.5 right-0.5 h-2 w-2 rounded-full bg-red-500 ring-2 ring-black/40" />
          )}
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-1.5 sm:gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <p
                className={`truncate text-sm font-semibold tracking-tight text-white sm:text-base ${isInitialLoad ? 'animate-pulse' : ''}`}
              >
                {title}
              </p>
              {isLive && (
                <span className="shrink-0 rounded-md bg-red-500/20 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-widest text-red-200 ring-1 ring-red-400/30">
                  Live
                </span>
              )}
            </div>
            <p className={`truncate text-xs text-white/45 ${isInitialLoad ? 'animate-pulse' : ''}`}>
              {artist}
            </p>
          </div>
          <ProgressBar
            position={localPosition}
            duration={duration}
            onSeek={() => {}}
            loading={showProgressLoading && isTrackLoading}
            buffering={showProgressLoading && isBuffering}
          />
        </div>

        <div className="flex shrink-0 flex-col items-center gap-1">
          <ControlButton
            label={
              onSkipCooldown
                ? `Skip cooldown — wait ${skipLabel}`
                : hasVotedSkip
                  ? 'You voted to skip'
                  : 'Vote to skip'
            }
            onClick={() => void voteSkip()}
            disabled={isVotingSkip || isInitialLoad || hasVotedSkip || onSkipCooldown}
          >
            {isVotingSkip ? <Spinner className="h-4 w-4" /> : <SkipVoteIcon voted={hasVotedSkip} />}
          </ControlButton>
          {!isInitialLoad && (
            <span className="text-[9px] font-medium tabular-nums text-white/45">{skipLabel}</span>
          )}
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
  disabled,
  children,
}: {
  label: string
  onClick: () => void
  disabled?: boolean
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className="touch-target flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-white/90 ring-1 ring-white/10 transition hover:bg-white/15 hover:text-white active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 sm:h-12 sm:w-12"
    >
      {children}
    </button>
  )
}

function Spinner({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <svg
      className={`${className} animate-spin text-current`}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden
    >
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" />
      <path
        className="opacity-75"
        fill="currentColor"
        d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z"
      />
    </svg>
  )
}

function SkipVoteIcon({ voted }: { voted: boolean }) {
  if (voted) {
    return (
      <svg viewBox="0 0 24 24" className="h-5 w-5 fill-current text-emerald-300" aria-hidden>
        <path d="M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4L9 16.2z" />
      </svg>
    )
  }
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
