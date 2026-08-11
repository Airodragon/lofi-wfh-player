interface ProgressBarProps {
  position: number
  duration: number
  onSeek: (positionMs: number) => void
  loading?: boolean
  buffering?: boolean
}

function formatDuration(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000)
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${minutes}:${seconds.toString().padStart(2, '0')}`
}

export function ProgressBar({ position, duration, onSeek, loading, buffering }: ProgressBarProps) {
  const progress = duration > 0 ? (position / duration) * 100 : 0
  const indeterminate = loading || buffering

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = Number(e.target.value)
    onSeek((value / 100) * duration)
  }

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      <div className="relative">
        {indeterminate && (
          <div className="absolute inset-0 h-1 overflow-hidden rounded-full bg-white/10">
            <div className="progress-shimmer h-full w-1/3 rounded-full bg-white/40" />
          </div>
        )}
        <input
          type="range"
          min={0}
          max={100}
          step={0.1}
          value={indeterminate ? 0 : progress}
          onChange={handleChange}
          disabled={indeterminate}
          aria-label="Seek"
          className={`h-1 w-full cursor-pointer appearance-none rounded-full bg-white/20 accent-white disabled:cursor-default disabled:opacity-40 [&::-webkit-slider-thumb]:h-3 [&::-webkit-slider-thumb]:w-3 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-white ${indeterminate ? 'opacity-0' : ''}`}
        />
      </div>
      <div className="flex justify-between text-[10px] tabular-nums text-white/50">
        <span>{formatDuration(position)}</span>
        <span>{formatDuration(duration)}</span>
      </div>
    </div>
  )
}
