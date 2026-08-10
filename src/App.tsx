import { RadioProvider, useRadio } from './context/RadioProvider'
import { TopBar } from './components/TopBar'
import { PlayerBar } from './components/PlayerBar'
import { BackgroundMedia } from './components/BackgroundMedia'
import { SpotifyPlayer } from './components/SpotifyPlayer'
import { QueuePanel } from './components/QueuePanel'
import { useBackground, useKeyboardShortcuts } from './hooks/useBackground'
import { useFullscreen } from './hooks/useFullscreen'

function AppContent() {
  const { sceneId, setSceneId, lowPowerMode, setLowPowerMode } = useBackground()
  const { togglePlay, skip } = useRadio()
  const { isFullscreen, isSupported, toggleFullscreen } = useFullscreen()

  useKeyboardShortcuts({
    onTogglePlay: togglePlay,
    onNext: skip,
    onPrevious: skip,
    onToggleFullscreen: isSupported ? toggleFullscreen : undefined,
  })

  return (
    <div className="relative h-full w-full overflow-hidden">
      <BackgroundMedia sceneId={sceneId} lowPowerMode={lowPowerMode} />
      <SpotifyPlayer />

      <TopBar
        sceneId={sceneId}
        lowPowerMode={lowPowerMode}
        onSceneChange={setSceneId}
        onLowPowerChange={setLowPowerMode}
        isFullscreen={isFullscreen}
        isFullscreenSupported={isSupported}
        onToggleFullscreen={toggleFullscreen}
      />

      <QueuePanel />
      <PlayerBar />
    </div>
  )
}

export default function App() {
  return (
    <RadioProvider>
      <AppContent />
    </RadioProvider>
  )
}
