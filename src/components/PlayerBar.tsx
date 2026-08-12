import { useRadio } from '../context/RadioProvider'
import { ProgressBar } from './ProgressBar'
import { AvatarImage } from './Avatar'
import { recordPersonalHistory } from './PersonalHistoryPanel'

export function PlayerBar({ focusDimmed = false }: { focusDimmed?: boolean }) {
  const {
    state,
    localPosition,
    playbackStatus,
    voteSkip,
    likeTrack,
    unlikeTrack,
    error,
    isVotingSkip,
    hasVotedSkip,
    hasLiked,
    isLiking,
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
  const likeable = Boolean(track?.likeable)
  const likeCount = track?.likeCount ?? 0
  const requesterNickname = track?.requesterNickname
  const requesterAvatarId = track?.requesterAvatarId

  const handleLikeToggle = () => {
    if (hasLiked) {
      void unlikeTrack()
      return
    }
    void likeTrack().then((result) => {
      if (result.ok && track) {
        recordPersonalHistory({
          spotifyUri: track.spotifyUri,
          title: track.title,
          artist: track.artist,
          albumArt: track.albumArt,
          kind: 'liked',
        })
      }
    })
  }

  return (
    <footer
      className={`absolute bottom-0 left-0 right-0 z-20 flex justify-center px-4 pb-6 transition-opacity duration-300 ${
        focusDimmed ? 'opacity-90' : 'opacity-100'
      }`}
    >
      <div className="glass-strong flex w-full max-w-3xl items-center gap-4 rounded-2xl px-4 py-3 shadow-2xl sm:rounded-full sm:px-5 sm:py-4">
        <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-white/10 sm:h-14 sm:w-14 sm:rounded-2xl">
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
            {requesterNickname ? (
              <p className="mt-0.5 flex items-center gap-1 truncate text-[10px] text-white/35">
                {requesterAvatarId && (
                  <AvatarImage
                    avatarId={requesterAvatarId}
                    className="inline h-3.5 w-3.5 rounded-full object-cover"
                    alt=""
                  />
                )}
                Requested by {requesterNickname}
              </p>
            ) : (
              !isInitialLoad &&
              track?.stationSource &&
              track.stationSource !== 'request' && (
                <p className="mt-0.5 truncate text-[10px] text-white/35">
                  {track.stationSource === 'community_likes'
                    ? 'Station pick · from community likes'
                    : 'Station pick'}
                </p>
              )
            )}
          </div>
          <ProgressBar
            position={localPosition}
            duration={duration}
            loading={showProgressLoading && isTrackLoading}
            buffering={showProgressLoading && isBuffering}
          />
        </div>

        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          <div className="flex flex-col items-center gap-1">
            <ControlButton
              label={
                isInitialLoad
                  ? 'Nothing playing'
                  : !likeable
                    ? 'Station default can’t be liked'
                    : hasLiked
                      ? 'Unlike this song'
                      : 'Like this song'
              }
              onClick={handleLikeToggle}
              disabled={isLiking || isInitialLoad || !likeable}
              active={hasLiked}
            >
              {isLiking ? <Spinner className="h-4 w-4" /> : <HeartIcon filled={hasLiked} />}
            </ControlButton>
            {!isInitialLoad && (
              <span className="text-[9px] font-medium tabular-nums text-white/45">{likeCount}</span>
            )}
          </div>

          <div className="flex flex-col items-center gap-1">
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
  active,
  children,
}: {
  label: string
  onClick: () => void
  disabled?: boolean
  active?: boolean
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className={`flex h-11 w-11 items-center justify-center rounded-full ring-1 transition sm:h-12 sm:w-12 disabled:cursor-not-allowed disabled:opacity-40 ${
        active
          ? 'bg-rose-500/25 text-rose-200 ring-rose-400/30 hover:bg-rose-500/30'
          : 'bg-white/10 text-white/90 ring-white/10 hover:bg-white/15 hover:text-white'
      }`}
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

function HeartIcon({ filled }: { filled: boolean }) {
  if (filled) {
    return (
      <svg viewBox="0 0 24 24" className="h-5 w-5 fill-current" aria-hidden>
        <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
      </svg>
    )
  }
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5 fill-none stroke-current stroke-2" aria-hidden>
      <path d="M20.84 4.61a5.5 5.5 0 00-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 00-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 000-7.78z" />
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
