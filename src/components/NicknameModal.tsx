import { useState } from 'react'
import { setCustomNickname, getDisplayNickname } from '../lib/identity'

interface NicknameModalProps {
  onClose: () => void
}

export function NicknameModal({ onClose }: NicknameModalProps) {
  const [value, setValue] = useState(getDisplayNickname())
  const [error, setError] = useState<string | null>(null)

  const save = () => {
    const result = setCustomNickname(value)
    if (!result.ok) {
      setError(result.error ?? 'Invalid nickname')
      return
    }
    onClose()
  }

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 px-4 backdrop-blur-sm">
      <div className="glass-strong w-full max-w-sm rounded-2xl p-5 shadow-2xl">
        <p className="text-sm font-semibold text-white">Choose a nickname</p>
        <p className="mt-1 text-xs text-white/45">Shown to others in the room. Avatar stays random.</p>
        <input
          type="text"
          value={value}
          onChange={(e) => {
            setValue(e.target.value)
            setError(null)
          }}
          maxLength={20}
          placeholder="Your nickname"
          className="mt-4 w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-sm text-white placeholder:text-white/30 focus:border-white/25 focus:outline-none"
          onKeyDown={(e) => e.key === 'Enter' && save()}
        />
        {error && <p className="mt-2 text-xs text-red-300">{error}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-full px-4 py-2 text-xs text-white/60 hover:text-white"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={save}
            className="rounded-full bg-white/15 px-4 py-2 text-xs font-medium text-white hover:bg-white/20"
          >
            Save
          </button>
        </div>
      </div>
    </div>
  )
}

interface CoachMarksProps {
  onDismiss: () => void
}

export function CoachMarks({ onDismiss }: CoachMarksProps) {
  return (
    <div className="fixed inset-0 z-[65] flex items-end justify-center bg-black/25 px-4 pb-36 sm:pb-40">
      <div className="glass-strong mb-4 w-full max-w-md rounded-2xl p-5 shadow-2xl">
        <p className="text-sm font-semibold text-white">You&apos;re on the live shared radio</p>
        <p className="mt-1 text-xs text-white/50">
          Everyone hears the same track in sync — you can&apos;t scrub the progress bar.
        </p>
        <ul className="mt-3 space-y-2 text-xs text-white/65">
          <li>
            <span className="text-white/85">Request</span> songs — the queue is vote-weighted, so
            bumps play sooner
          </li>
          <li>
            <span className="text-white/85">Vote to skip</span> — Space or →; majority of listeners
            online advances the track
          </li>
          <li>
            You&apos;re listening with whoever&apos;s online right now — chat, like tracks, and set a
            nickname anytime
          </li>
        </ul>
        <button
          type="button"
          onClick={onDismiss}
          className="mt-4 w-full rounded-full bg-white/15 py-2.5 text-xs font-medium text-white hover:bg-white/20"
        >
          Got it
        </button>
      </div>
    </div>
  )
}
