interface ProgressBarProps {
  position: number
  duration: number
  loading?: boolean
  buffering?: boolean
}

function formatDuration(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000)
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${minutes}:${seconds.toString().padStart(2, '0')}`
}

/** Display-only progress — shared live radio cannot seek. */
export function ProgressBar({ position, duration, loading, buffering }: ProgressBarProps) {
  const progress = duration > 0 ? Math.min(100, (position / duration) * 100) : 0
  const indeterminate = loading || buffering

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      <div
        className="relative h-1 w-full overflow-hidden rounded-full bg-white/20"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={indeterminate ? undefined : Math.round(progress)}
        aria-label="Live radio progress — cannot seek"
        title="Live radio — everyone hears the same place in the track"
      >
        {indeterminate ? (
          <div className="progress-shimmer h-full w-1/3 rounded-full bg-white/40" />
        ) : (
          <div
            className="h-full rounded-full bg-white/70 transition-[width] duration-300 ease-linear"
            style={{ width: `${progress}%` }}
          />
        )}
      </div>
      <div className="flex justify-between text-[10px] tabular-nums text-white/50">
        <span>{formatDuration(position)}</span>
        <span>{formatDuration(duration)}</span>
      </div>
    </div>
  )
}
