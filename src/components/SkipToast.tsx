import { useEffect, useState } from 'react'
import type { SkipVoter } from '../../shared/radio'
import { AvatarImage } from './Avatar'

function formatSkipMessage(voters: SkipVoter[]): string {
  const names = voters.map((v) => v.nickname)
  if (names.length === 1) return `${names[0]} skipped the track`
  if (names.length === 2) return `${names[0]} and ${names[1]} skipped the track`
  if (names.length === 3) return `${names[0]}, ${names[1]} and ${names[2]} skipped the track`
  return `${names[0]}, ${names[1]} and ${names.length - 2} others skipped the track`
}

export function SkipToast({ voters, onDone }: { voters: SkipVoter[] | null; onDone: () => void }) {
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    if (!voters?.length) return
    setVisible(true)
    const hide = window.setTimeout(() => {
      setVisible(false)
      onDone()
    }, 5000)
    return () => clearTimeout(hide)
  }, [voters, onDone])

  if (!voters?.length || !visible) return null

  const shown = voters.slice(0, 3)
  const overflow = voters.length - shown.length

  return (
    <div className="pointer-events-none absolute left-1/2 top-20 z-[75] w-[min(90vw,22rem)] -translate-x-1/2">
      <div className="glass-strong flex items-center gap-3 rounded-2xl px-4 py-3 shadow-2xl">
        <span className="flex -space-x-2 shrink-0">
          {shown.map((voter) => (
            <AvatarImage
              key={voter.sessionId}
              avatarId={voter.avatarId}
              className="h-8 w-8 rounded-full object-cover ring-2 ring-black/50"
              alt=""
            />
          ))}
          {overflow > 0 && (
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white/15 text-[10px] font-medium text-white/80 ring-2 ring-black/50">
              +{overflow}
            </span>
          )}
        </span>
        <p className="min-w-0 text-sm leading-snug text-white/90">{formatSkipMessage(voters)}</p>
      </div>
    </div>
  )
}
