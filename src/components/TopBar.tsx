import { useState } from 'react'
import { useClock } from '../hooks/useClock'
import { useTheme } from '../hooks/useTheme'
import { ScenePicker } from './ScenePicker'
import { RequestPanel } from './RequestPanel'
import { SyncIndicator } from './SyncIndicator'
import { OnlinePanel } from './OnlinePanel'
import { ChatPanel } from './ChatPanel'
import { LeaderboardPanel } from './LeaderboardPanel'
import { AvatarImage } from './Avatar'
import { NicknameModal } from './NicknameModal'
import { ThemePicker } from './ThemePicker'
import { FocusTimer } from './FocusTimer'
import { ShareListeningButton } from './ShareListeningButton'
import { WorkStatusControl } from './WorkStatusControl'
import { PersonalHistoryPanel } from './PersonalHistoryPanel'
import { MobileMoreSheet } from './MobileMoreSheet'
import { useRadio } from '../context/RadioProvider'
import type { Room } from '../../shared/radio'
import { roomLabel } from '../lib/room'

interface TopBarProps {
  room: Room
  onLeaveRoom?: () => void
  sceneId: string
  lowPowerMode: boolean
  onSceneChange: (id: string) => void
  onLowPowerChange: (enabled: boolean) => void
  onApplyTimeOfDay?: () => void
  isFullscreen: boolean
  isFullscreenSupported: boolean
  onToggleFullscreen: () => void
  focusMode: boolean
  onToggleFocusMode: () => void
  chromeVisible: boolean
}

export function TopBar({
  room,
  onLeaveRoom,
  sceneId,
  lowPowerMode,
  onSceneChange,
  onLowPowerChange,
  onApplyTimeOfDay,
  isFullscreen,
  isFullscreenSupported,
  onToggleFullscreen,
  focusMode,
  onToggleFocusMode,
  chromeVisible,
}: TopBarProps) {
  const time = useClock()
  const { theme, setTheme } = useTheme()
  const { state, connected, playbackStatus, playerConnected, sessionId, nickname, avatarId, fetchLeaderboard, refreshIdentity } =
    useRadio()
  const [showNickname, setShowNickname] = useState(false)

  if (focusMode && !chromeVisible) {
    return (
      <header className="absolute top-0 right-0 z-[70] flex items-center gap-2 p-4">
        <FocusTimer compact />
        <button
          type="button"
          onClick={onToggleFocusMode}
          className="glass rounded-full px-3 py-1.5 text-[11px] font-medium text-white/70"
          title="Exit focus mode (H)"
        >
          Exit focus
        </button>
      </header>
    )
  }

  return (
    <header
      className={`absolute top-0 left-0 right-0 z-[70] flex flex-wrap items-center justify-between gap-2 px-4 py-4 text-white/90 transition-opacity duration-300 sm:flex-nowrap sm:gap-0 sm:px-6 sm:py-5 ${
        focusMode && !chromeVisible ? 'pointer-events-none opacity-0' : 'opacity-100'
      }`}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-2 sm:flex-nowrap sm:gap-3">
        <span className="hidden text-sm font-medium tracking-wide tabular-nums sm:inline">{time}</span>
        <span className="hidden rounded-full bg-red-500/15 px-2 py-0.5 text-[9px] font-bold uppercase tracking-widest text-red-200 ring-1 ring-red-400/20 md:inline">
          24/7
        </span>
        {onLeaveRoom && (
          <span
            className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide sm:px-2.5 sm:py-1 ${
              room === 'spotify' ? 'bg-emerald-500/15 text-emerald-200' : 'bg-red-500/15 text-red-200'
            }`}
          >
            {roomLabel(room)}
          </span>
        )}
        {connected && (room === 'youtube' || playerConnected) && (
          <SyncIndicator
            connected={connected}
            playbackStatus={playbackStatus === 'idle' ? 'playing' : playbackStatus}
          />
        )}
        {connected && (
          <OnlinePanel listeners={state.listeners} currentSessionId={sessionId} />
        )}
        {connected && <ChatPanel />}
        <FocusTimer />
      </div>

      <div className="hidden flex-col items-center gap-2 sm:flex">
        <ScenePicker
          sceneId={sceneId}
          lowPowerMode={lowPowerMode}
          onSceneChange={onSceneChange}
          onLowPowerChange={onLowPowerChange}
        />
        <ThemePicker theme={theme} onThemeChange={setTheme} />
      </div>

      <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap sm:gap-3">
        <button
          type="button"
          onClick={() => setShowNickname(true)}
          title={`${nickname} — edit nickname`}
          className="glass hidden items-center gap-2 rounded-full py-1 pl-1 pr-2.5 text-xs text-white/80 transition hover:bg-white/10 sm:flex"
        >
          <AvatarImage avatarId={avatarId} className="h-7 w-7 rounded-full object-cover ring-1 ring-white/20" />
          <span className="max-w-[7rem] truncate sm:max-w-[9rem]">{nickname}</span>
        </button>

        <WorkStatusControl />
        <PersonalHistoryPanel />
        <ShareListeningButton />

        <button
          type="button"
          onClick={onToggleFocusMode}
          className="glass hidden rounded-full px-2.5 py-1.5 text-xs font-medium text-white/80 transition hover:bg-white/10 sm:inline"
          title="Focus mode (H) — hide chrome while you work"
        >
          {focusMode ? 'Focused' : 'Focus UI'}
        </button>

        {onApplyTimeOfDay && (
          <button
            type="button"
            onClick={onApplyTimeOfDay}
            className="glass hidden rounded-full px-2.5 py-1.5 text-[11px] font-medium text-white/60 transition hover:bg-white/10 md:inline"
            title="Match scene to time of day"
          >
            Daytime
          </button>
        )}

        <div className="hidden sm:contents">
          <LeaderboardPanel room={room} sessionId={sessionId} fetchLeaderboard={fetchLeaderboard} />
        </div>

        {onLeaveRoom && (
          <button
            type="button"
            onClick={() => void onLeaveRoom()}
            className="glass hidden rounded-full px-2.5 py-1.5 text-[11px] font-medium text-white/70 transition hover:bg-white/10 hover:text-white sm:inline sm:px-3 sm:text-xs"
          >
            Switch room
          </button>
        )}

        <RequestPanel />

        <MobileMoreSheet>
          <ScenePicker
            sceneId={sceneId}
            lowPowerMode={lowPowerMode}
            onSceneChange={onSceneChange}
            onLowPowerChange={onLowPowerChange}
          />
          <ThemePicker theme={theme} onThemeChange={setTheme} />
          <LeaderboardPanel room={room} sessionId={sessionId} fetchLeaderboard={fetchLeaderboard} />
          <WorkStatusControl alwaysShow />
          <button
            type="button"
            onClick={onToggleFocusMode}
            className="glass w-full rounded-full px-3 py-2 text-left text-xs text-white/80"
          >
            {focusMode ? 'Exit focus UI' : 'Enter focus UI'}
          </button>
          {onApplyTimeOfDay && (
            <button
              type="button"
              onClick={onApplyTimeOfDay}
              className="glass w-full rounded-full px-3 py-2 text-left text-xs text-white/80"
            >
              Match daytime scene
            </button>
          )}
          {onLeaveRoom && (
            <button
              type="button"
              onClick={() => void onLeaveRoom()}
              className="glass w-full rounded-full px-3 py-2 text-left text-xs text-white/80"
            >
              Switch room
            </button>
          )}
        </MobileMoreSheet>

        {isFullscreenSupported && (
          <button
            type="button"
            onClick={onToggleFullscreen}
            aria-label={isFullscreen ? 'Exit full screen' : 'Enter full screen'}
            title={isFullscreen ? 'Exit full screen (F)' : 'Full screen (F)'}
            className="flex h-8 w-8 items-center justify-center rounded-full text-white/70 transition hover:bg-white/10 hover:text-white/90"
          >
            {isFullscreen ? <ExitFullscreenIcon /> : <EnterFullscreenIcon />}
          </button>
        )}
      </div>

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
