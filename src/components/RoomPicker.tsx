import type { Room } from '../../shared/radio'
import { storeRoom } from '../lib/room'

interface RoomPickerProps {
  onSelect: (room: Room) => void
}

export function RoomPicker({ onSelect }: RoomPickerProps) {
  const choose = (room: Room) => {
    storeRoom(room)
    onSelect(room)
  }

  return (
    <div className="relative flex h-full w-full items-center justify-center overflow-hidden bg-[#070708] px-4 py-6 safe-bottom safe-top">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top,rgba(120,90,255,0.14),transparent_55%),radial-gradient(circle_at_bottom,rgba(255,120,80,0.07),transparent_50%)]" />

      <div className="relative z-10 w-full max-w-3xl">
        <div className="mb-8 text-center sm:mb-10">
          <p className="mb-3 text-[11px] font-semibold uppercase tracking-[0.25em] text-white/35">
            Always on · Shared radio
          </p>
          <h1 className="text-2xl font-semibold tracking-tight text-white sm:text-4xl">Lo-Fi WFH</h1>
          <p className="mt-3 text-sm text-white/45">
            Join a live room — same queue, same beat, 24 hours a day
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => choose('spotify')}
            className="glass-strong group touch-target rounded-3xl p-5 text-left transition active:scale-[0.99] hover:scale-[1.01] hover:bg-white/10 sm:p-6"
          >
            <div className="mb-4 flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-300">
                <SpotifyIcon />
              </span>
              <div>
                <p className="text-lg font-semibold text-white">Spotify Room</p>
                <p className="text-xs text-white/45">Premium audio</p>
              </div>
            </div>
            <ul className="space-y-2 text-sm text-white/60">
              <li>Studio-quality shared playback</li>
              <li>Request songs · vote on the queue</li>
              <li>Always live — no pause controls</li>
            </ul>
            <p className="mt-4 rounded-xl border border-amber-400/20 bg-amber-500/10 px-3 py-2 text-xs leading-relaxed text-amber-100/90">
              VPN may block joining this room. Use the YouTube room if you can&apos;t connect.
            </p>
          </button>

          <button
            type="button"
            onClick={() => choose('youtube')}
            className="glass-strong group touch-target rounded-3xl p-5 text-left transition active:scale-[0.99] hover:scale-[1.01] hover:bg-white/10 sm:p-6"
          >
            <div className="mb-4 flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-red-500/15 text-red-300">
                <YouTubeIcon />
              </span>
              <div>
                <p className="text-lg font-semibold text-white">YouTube Room</p>
                <p className="text-xs text-white/45">Works with VPN</p>
              </div>
            </div>
            <ul className="space-y-2 text-sm text-white/60">
              <li>Free playback — no Premium needed</li>
              <li>Same shared queue and requests</li>
              <li>Always live — no pause controls</li>
            </ul>
            <p className="mt-4 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs leading-relaxed text-white/55">
              Uses YouTube for audio. Occasional ads possible.
            </p>
          </button>
        </div>
      </div>
    </div>
  )
}

function SpotifyIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5 fill-current" aria-hidden>
      <path d="M12 0C5.4 0 0 5.4 0 12s5.4 12 12 12 12-5.4 12-12S18.66 0 12 0zm5.521 17.34c-.24.359-.66.48-1.021.24-2.82-1.74-6.36-2.101-10.561-1.141-.418.122-.779-.179-.899-.539-.12-.421.18-.78.54-.9 4.56-1.021 8.52-.6 11.64 1.32.42.18.479.659.301 1.02zm1.44-3.3c-.301.42-.841.6-1.262.3-3.239-1.98-8.159-2.58-11.939-1.38-.479.12-1.02-.12-1.14-.6-.12-.48.12-1.021.6-1.141C9.6 9.9 15 10.561 18.72 12.84c.361.181.54.78.241 1.2zm.12-3.36C15.24 8.4 8.82 8.16 5.16 9.301c-.6.179-1.2-.181-1.38-.721-.18-.601.18-1.2.72-1.381 4.26-1.26 11.28-1.02 15.721 1.621.539.3.719 1.02.419 1.56-.299.421-1.02.599-1.559.3z" />
    </svg>
  )
}

function YouTubeIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5 fill-current" aria-hidden>
      <path d="M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.5 12 3.5 12 3.5s-7.5 0-9.4.6A3 3 0 0 0 .5 6.2 31 31 0 0 0 0 12a31 31 0 0 0 .5 5.8 3 3 0 0 0 2.1 2.1c1.9.6 9.4.6 9.4.6s7.5 0 9.4-.6a3 3 0 0 0 2.1-2.1A31 31 0 0 0 24 12a31 31 0 0 0-.5-5.8zM9.7 15.5V8.5L15.8 12l-6.1 3.5z" />
    </svg>
  )
}
