import { useState } from 'react'
import type { Room } from '../shared/radio'
import { RadioProvider, useRadio } from './context/RadioProvider'
import { TopBar } from './components/TopBar'
import { PlayerBar } from './components/PlayerBar'
import { BackgroundMedia } from './components/BackgroundMedia'
import { SpotifyPlayer } from './components/SpotifyPlayer'
import { YouTubePlayer } from './components/YouTubePlayer'
import { QueuePanel } from './components/QueuePanel'
import { TopLikedPanel } from './components/TopLikedPanel'
import { RoomPicker } from './components/RoomPicker'
import { CoachMarks } from './components/NicknameModal'
import { SkipToast } from './components/SkipToast'
import { PresenceMomentToast } from './components/PresenceMomentToast'
import { ThemeGradeOverlay } from './components/ThemePicker'
import { useBackground, useKeyboardShortcuts } from './hooks/useBackground'
import { useFullscreen } from './hooks/useFullscreen'
import { useFocusMode } from './hooks/useFocusMode'
import { useTheme } from './hooks/useTheme'
import { clearStoredRoom, getStoredRoom, storeRoom } from './lib/room'
import { isSpotifyRoomEnabled } from './lib/spotifyRoom'
import { SessionGate } from './components/SessionGate'
import { stopAllPlayback } from './lib/audioLifecycle'

const COACH_KEY = 'lofi_wfh_coach_seen'
const spotifyRoomEnabled = isSpotifyRoomEnabled()

function initialRoom(): Room | null {
  if (!spotifyRoomEnabled) {
    storeRoom('youtube')
    return 'youtube'
  }
  return getStoredRoom()
}

function AppContent({ room, onLeaveRoom }: { room: Room; onLeaveRoom?: () => void }) {
  const { sceneId, setSceneId, lowPowerMode, setLowPowerMode, applyTimeOfDayScene } = useBackground()
  const { theme } = useTheme()
  const {
    voteSkip,
    playerConnected,
    room: activeRoom,
    skipNotice,
    clearSkipNotice,
    presenceMoment,
    clearPresenceMoment,
  } = useRadio()
  const { isFullscreen, isSupported, toggleFullscreen } = useFullscreen()
  const { focusMode, toggleFocusMode, chromeVisible } = useFocusMode()
  const [showCoach, setShowCoach] = useState(() => !localStorage.getItem(COACH_KEY))

  useKeyboardShortcuts({
    onNext: () => void voteSkip(),
    onToggleFullscreen: isSupported ? toggleFullscreen : undefined,
    onToggleFocusMode: toggleFocusMode,
  })

  const dismissCoach = () => {
    localStorage.setItem(COACH_KEY, '1')
    setShowCoach(false)
  }

  const coachReady =
    showCoach &&
    ((activeRoom === 'spotify' && playerConnected) || activeRoom === 'youtube')

  return (
    <div className="relative h-full w-full overflow-hidden">
      <ThemeGradeOverlay themeId={theme} />
      <BackgroundMedia sceneId={sceneId} lowPowerMode={lowPowerMode} />
      {room === 'spotify' ? (
        <SpotifyPlayer onSwitchRoom={onLeaveRoom ?? (() => undefined)} />
      ) : (
        <YouTubePlayer />
      )}

      <TopBar
        room={room}
        onLeaveRoom={onLeaveRoom}
        sceneId={sceneId}
        lowPowerMode={lowPowerMode}
        onSceneChange={setSceneId}
        onLowPowerChange={setLowPowerMode}
        onApplyTimeOfDay={applyTimeOfDayScene}
        isFullscreen={isFullscreen}
        isFullscreenSupported={isSupported}
        onToggleFullscreen={toggleFullscreen}
        focusMode={focusMode}
        onToggleFocusMode={toggleFocusMode}
        chromeVisible={chromeVisible}
      />

      <div
        className={`transition-opacity duration-300 ${
          focusMode && !chromeVisible ? 'pointer-events-none opacity-0' : 'opacity-100'
        }`}
      >
        <TopLikedPanel />
        <QueuePanel />
      </div>

      <PlayerBar focusDimmed={focusMode && !chromeVisible} />

      <SkipToast voters={skipNotice} onDone={clearSkipNotice} />
      <PresenceMomentToast moment={presenceMoment} onDone={clearPresenceMoment} />

      {coachReady && <CoachMarks onDismiss={dismissCoach} />}
    </div>
  )
}

export default function App() {
  const [room, setRoom] = useState<Room | null>(() => initialRoom())
  const [isSwitching, setIsSwitching] = useState(false)

  const leaveRoom = async () => {
    if (!room || !spotifyRoomEnabled) return
    setIsSwitching(true)
    await stopAllPlayback(room)
    clearStoredRoom()
    await new Promise((r) => setTimeout(r, 200))
    setRoom(null)
    setIsSwitching(false)
  }

  return (
    <SessionGate>
      {isSwitching ? (
        <div className="flex h-full w-full items-center justify-center bg-[#0a0a0a]">
          <span className="glass rounded-full px-6 py-3 text-sm font-medium text-white/80">
            Switching room…
          </span>
        </div>
      ) : !room ? (
        <RoomPicker onSelect={setRoom} />
      ) : (
        <RadioProvider key={room} room={room}>
          <AppContent
            room={room}
            onLeaveRoom={spotifyRoomEnabled ? leaveRoom : undefined}
          />
        </RadioProvider>
      )}
    </SessionGate>
  )
}
