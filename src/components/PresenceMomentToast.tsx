import { useEffect } from 'react'
import { AvatarImage } from './Avatar'
import type { PresenceMoment } from '../../shared/radio'

interface PresenceMomentToastProps {
  moment: PresenceMoment | null
  onDone: () => void
}

export function PresenceMomentToast({ moment, onDone }: PresenceMomentToastProps) {
  useEffect(() => {
    if (!moment) return
    const id = window.setTimeout(onDone, 3200)
    return () => clearTimeout(id)
  }, [moment, onDone])

  if (!moment) return null

  const label =
    moment.kind === 'request'
      ? `${moment.nickname} requested`
      : moment.kind === 'bump'
        ? `${moment.nickname} bumped`
        : 'Room skipped'

  return (
    <div className="pointer-events-none absolute left-1/2 top-20 z-[60] w-[min(92vw,360px)] -translate-x-1/2 animate-[fadeIn_200ms_ease-out]">
      <div className="glass-strong flex items-center gap-2.5 rounded-2xl px-3 py-2.5 shadow-2xl">
        {moment.avatarId && (
          <AvatarImage
            avatarId={moment.avatarId}
            className="h-8 w-8 shrink-0 rounded-full object-cover ring-1 ring-white/20"
            alt=""
          />
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-medium text-white/90">{label}</p>
          <p className="truncate text-[11px] text-white/50">{moment.detail}</p>
        </div>
      </div>
    </div>
  )
}
