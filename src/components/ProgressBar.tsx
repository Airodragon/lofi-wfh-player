interface ProgressBarProps {
  position: number
  duration: number
  onSeek: (positionMs: number) => void
}

function formatDuration(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000)
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${minutes}:${seconds.toString().padStart(2, '0')}`
}

export function ProgressBar({ position, duration, onSeek }: ProgressBarProps) {
  const progress = duration > 0 ? (position / duration) * 100 : 0

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = Number(e.target.value)
    onSeek((value / 100) * duration)
  }

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      <input
        type="range"
        min={0}
        max={100}
        step={0.1}
        value={progress}
        onChange={handleChange}
        aria-label="Seek"
        className="h-1 w-full cursor-pointer appearance-none rounded-full bg-white/20 accent-white [&::-webkit-slider-thumb]:h-3 [&::-webkit-slider-thumb]:w-3 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-white"
      />
      <div className="flex justify-between text-[10px] tabular-nums text-white/50">
        <span>{formatDuration(position)}</span>
        <span>{formatDuration(duration)}</span>
      </div>
    </div>
  )
}
