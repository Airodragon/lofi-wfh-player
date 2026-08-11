import type { PlaybackStatus } from '../../shared/radio'

interface SyncIndicatorProps {
  connected: boolean
  playbackStatus: PlaybackStatus
}

export function SyncIndicator({ connected, playbackStatus }: SyncIndicatorProps) {
  if (!connected) {
    return (
      <span className="flex items-center gap-1.5 text-xs text-amber-200/80">
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-400" />
        Reconnecting…
      </span>
    )
  }

  const config = statusConfig(playbackStatus)
  return (
    <span className={`flex items-center gap-1.5 text-xs ${config.className}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${config.dotClass}`} />
      {config.label}
    </span>
  )
}

function statusConfig(status: PlaybackStatus): {
  label: string
  className: string
  dotClass: string
} {
  switch (status) {
    case 'loading':
      return {
        label: 'Loading…',
        className: 'text-amber-200/80',
        dotClass: 'animate-pulse bg-amber-400',
      }
    case 'buffering':
      return {
        label: 'Buffering…',
        className: 'text-amber-200/80',
        dotClass: 'animate-pulse bg-amber-400',
      }
    case 'error':
      return {
        label: 'Sync error',
        className: 'text-red-200/80',
        dotClass: 'bg-red-400',
      }
    case 'playing':
      return {
        label: 'Live',
        className: 'text-emerald-200/70',
        dotClass: 'bg-emerald-400',
      }
    default:
      return {
        label: 'Syncing…',
        className: 'text-white/45',
        dotClass: 'animate-pulse bg-white/40',
      }
  }
}
