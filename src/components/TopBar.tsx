import { useState } from 'react'
import { useClock } from '../hooks/useClock'
import { ScenePicker } from './ScenePicker'
import { RequestPanel } from './RequestPanel'
import { SyncIndicator } from './SyncIndicator'
import { OnlinePanel } from './OnlinePanel'
import { LeaderboardPanel } from './LeaderboardPanel'
import { AvatarImage } from './Avatar'
import { NicknameModal } from './NicknameModal'
import { useRadio } from '../context/RadioProvider'
import type { Room } from '../../shared/radio'
import { roomLabel } from '../lib/room'

interface TopBarProps {
  room: Room
  onLeaveRoom: () => void
  sceneId: string
  lowPowerMode: boolean
  onSceneChange: (id: string) => void
  onLowPowerChange: (enabled: boolean) => void
  isFullscreen: boolean
  isFullscreenSupported: boolean
  onToggleFullscreen: () => void
}

export function TopBar({
  room,
  onLeaveRoom,
  sceneId,
  lowPowerMode,
  onSceneChange,
  onLowPowerChange,
  isFullscreen,
  isFullscreenSupported,
  onToggleFullscreen,
}: TopBarProps) {
  const time = useClock()
  const { state, connected, playbackStatus, playerConnected, sessionId, nickname, avatarId, fetchLeaderboard, refreshIdentity } =
    useRadio()
  const [showNickname, setShowNickname] = useState(false)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)

  return (
    <header className="safe-top absolute top-0 left-0 right-0 z-[70] px-3 py-3 text-white/90 sm:px-6 sm:py-5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden sm:gap-3">
          <span className="hidden text-sm font-medium tracking-wide tabular-nums sm:inline">{time}</span>
          <span
            className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide sm:px-2.5 sm:py-1 ${
              room === 'spotify' ? 'bg-emerald-500/15 text-emerald-200' : 'bg-red-500/15 text-red-200'
            }`}
          >
            <span className="sm:hidden">{room === 'spotify' ? 'Spotify' : 'YouTube'}</span>
            <span className="hidden sm:inline">{roomLabel(room)}</span>
          </span>
          {connected && (room === 'youtube' || playerConnected) && (
            <SyncIndicator
              connected={connected}
              playbackStatus={playbackStatus === 'idle' ? 'playing' : playbackStatus}
            />
          )}
          {connected && (
            <OnlinePanel listeners={state.listeners} currentSessionId={sessionId} />
          )}
        </div>

        <ScenePicker
          sceneId={sceneId}
          lowPowerMode={lowPowerMode}
          onSceneChange={onSceneChange}
          onLowPowerChange={onLowPowerChange}
        />

        <div className="hidden shrink-0 items-center gap-2 sm:flex sm:gap-3">
          <button
            type="button"
            onClick={() => setShowNickname(true)}
            title={`${nickname} — edit nickname`}
            className="glass flex items-center gap-2 rounded-full py-1 pl-1 pr-2.5 text-xs text-white/80 transition hover:bg-white/10"
          >
            <AvatarImage avatarId={avatarId} className="h-7 w-7 rounded-full object-cover ring-1 ring-white/20" />
            <span className="max-w-[9rem] truncate">{nickname}</span>
          </button>

          <LeaderboardPanel room={room} sessionId={sessionId} fetchLeaderboard={fetchLeaderboard} />

          <button
            type="button"
            onClick={() => void onLeaveRoom()}
            className="glass rounded-full px-3 py-1.5 text-xs font-medium text-white/70 transition hover:bg-white/10 hover:text-white"
          >
            Switch room
          </button>

          <RequestPanel />

          {isFullscreenSupported && (
            <button
              type="button"
              onClick={onToggleFullscreen}
              aria-label={isFullscreen ? 'Exit full screen' : 'Enter full screen'}
              title={isFullscreen ? 'Exit full screen (F)' : 'Full screen (F)'}
              className="touch-target flex items-center justify-center rounded-full text-white/70 transition hover:bg-white/10 hover:text-white/90"
            >
              {isFullscreen ? <ExitFullscreenIcon /> : <EnterFullscreenIcon />}
            </button>
          )}
        </div>

        <button
          type="button"
          aria-label="Open menu"
          aria-expanded={mobileMenuOpen}
          onClick={() => setMobileMenuOpen((v) => !v)}
          className="touch-target glass flex shrink-0 items-center justify-center rounded-full sm:hidden"
        >
          <MenuIcon />
        </button>
      </div>

      {mobileMenuOpen && (
        <>
          <button
            type="button"
            aria-label="Close menu"
            className="fixed inset-0 z-[60] bg-black/40 sm:hidden"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="glass-strong safe-bottom fixed inset-x-3 bottom-3 z-[65] rounded-2xl p-4 shadow-2xl sm:hidden">
            <div className="mb-4 flex items-center gap-3">
              <AvatarImage avatarId={avatarId} className="h-10 w-10 rounded-full object-cover ring-1 ring-white/20" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-white">{nickname}</p>
                <p className="text-xs text-white/45">{roomLabel(room)} room</p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <MobileMenuButton onClick={() => { setShowNickname(true); setMobileMenuOpen(false) }}>
                Edit nickname
              </MobileMenuButton>
              <MobileMenuButton onClick={() => { void onLeaveRoom(); setMobileMenuOpen(false) }}>
                Switch room
              </MobileMenuButton>
            </div>

            <div className="mt-3 flex items-center justify-between gap-2 border-t border-white/10 pt-3">
              <RequestPanel onOpen={() => setMobileMenuOpen(false)} />
              <LeaderboardPanel room={room} sessionId={sessionId} fetchLeaderboard={fetchLeaderboard} />
              {isFullscreenSupported && (
                <button
                  type="button"
                  onClick={() => { onToggleFullscreen(); setMobileMenuOpen(false) }}
                  className="touch-target glass flex flex-1 items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-xs font-medium text-white/80"
                >
                  {isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
                </button>
              )}
            </div>
          </div>
        </>
      )}

      {showNickname && (
        <NicknameModal
          onClose={() => {
            setShowNickname(false)
            refreshIdentity()
          }}
        />
      )}
    </header>
  )
}

function MobileMenuButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="touch-target glass rounded-xl px-3 py-3 text-xs font-medium text-white/80 transition hover:bg-white/10"
    >
      {children}
    </button>
  )
}

function MenuIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5 fill-none stroke-current stroke-2" aria-hidden>
      <path d="M4 7h16M4 12h16M4 17h16" />
    </svg>
  )
}

function EnterFullscreenIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4 fill-none stroke-current stroke-2" aria-hidden>
      <path d="M8 3H5a2 2 0 0 0-2 2v3M16 3h3a2 2 0 0 1 2 2v3M8 21H5a2 2 0 0 1-2-2v-3M16 21h3a2 2 0 0 0 2-2v-3" />
    </svg>
  )
}

function ExitFullscreenIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4 fill-none stroke-current stroke-2" aria-hidden>
      <path d="M8 3v3a2 2 0 0 1-2 2H3M16 3v3a2 2 0 0 0 2 2h3M8 21v-3a2 2 0 0 0-2-2H3M16 21v-3a2 2 0 0 1 2-2h3" />
    </svg>
  )
}
