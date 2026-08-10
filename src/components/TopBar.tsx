import { useClock } from '../hooks/useClock'
import { ScenePicker } from './ScenePicker'
import { RequestPanel } from './RequestPanel'
import { useRadio } from '../context/RadioProvider'

interface TopBarProps {
  sceneId: string
  lowPowerMode: boolean
  onSceneChange: (id: string) => void
  onLowPowerChange: (enabled: boolean) => void
  isFullscreen: boolean
  isFullscreenSupported: boolean
  onToggleFullscreen: () => void
}

export function TopBar({
  sceneId,
  lowPowerMode,
  onSceneChange,
  onLowPowerChange,
  isFullscreen,
  isFullscreenSupported,
  onToggleFullscreen,
}: TopBarProps) {
  const time = useClock()
  const { state, connected } = useRadio()

  return (
    <header className="absolute top-0 left-0 right-0 z-40 flex items-center justify-between px-6 py-5 text-white/90">
      <div className="flex items-center gap-3">
        <span className="text-sm font-medium tracking-wide tabular-nums">{time}</span>
        {connected && (
          <span className="flex items-center gap-1.5 text-xs text-white/50">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            {state.onlineCount} online
          </span>
        )}
      </div>

      <ScenePicker
        sceneId={sceneId}
        lowPowerMode={lowPowerMode}
        onSceneChange={onSceneChange}
        onLowPowerChange={onLowPowerChange}
      />

      <div className="flex items-center gap-3">
        <RequestPanel />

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
