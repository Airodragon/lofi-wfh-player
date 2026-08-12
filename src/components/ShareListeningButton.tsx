import { useState } from 'react'
import { useRadio } from '../context/RadioProvider'

export function ShareListeningButton() {
  const { state } = useRadio()
  const [copied, setCopied] = useState(false)

  const share = async () => {
    const track = state.nowPlaying
    const title = track ? `${track.title} — ${track.artist}` : 'Lo-Fi WFH Radio'
    const text = track
      ? `We're on ${track.title} by ${track.artist} — join the live room`
      : 'Join the live Lo-Fi WFH radio'
    const url = window.location.href.split('?')[0]

    try {
      if (navigator.share) {
        await navigator.share({ title, text, url })
        return
      }
    } catch {
      // fall through to clipboard
    }

    try {
      await navigator.clipboard.writeText(`${text}\n${url}`)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      // ignore
    }
  }

  return (
    <button
      type="button"
      onClick={() => void share()}
      className="glass flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-xs font-medium text-white/80 transition hover:bg-white/10"
      title="Share what’s playing"
    >
      {copied ? 'Copied' : 'Share'}
    </button>
  )
}
