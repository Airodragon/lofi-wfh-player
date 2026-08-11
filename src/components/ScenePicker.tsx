import { useEffect, useRef, useState } from 'react'
import { scenes, type Scene } from '../lib/scenes'

interface ScenePickerProps {
  sceneId: string
  lowPowerMode: boolean
  onSceneChange: (id: string) => void
  onLowPowerChange: (enabled: boolean) => void
}

export function ScenePicker({
  sceneId,
  lowPowerMode,
  onSceneChange,
  onLowPowerChange,
}: ScenePickerProps) {
  const [open, setOpen] = useState(false)
  const panelRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return

    const onPointerDown = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }

    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const current = scenes.find((s) => s.id === sceneId)

  return (
    <div ref={panelRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="dialog"
        className="glass touch-target flex items-center gap-2 rounded-full px-3 py-2 text-xs font-medium text-white/80 transition hover:bg-white/10 hover:text-white sm:py-1.5"
      >
        <SceneIcon />
        <span className="hidden sm:inline">{current?.label ?? 'Scene'}</span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Choose background scene"
          className="glass-strong absolute left-1/2 top-full z-50 mt-3 w-[min(90vw,420px)] -translate-x-1/2 rounded-2xl p-4 shadow-2xl"
        >
          <div className="mb-4 flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-white">Background</p>
              <p className="text-[11px] text-white/50">Lo-fi videos & artistic stills</p>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={lowPowerMode}
              onClick={() => onLowPowerChange(!lowPowerMode)}
              className={`flex items-center gap-2 rounded-full px-3 py-1.5 text-[11px] font-medium transition ${
                lowPowerMode
                  ? 'bg-amber-500/20 text-amber-200 ring-1 ring-amber-400/30'
                  : 'bg-white/5 text-white/60 hover:bg-white/10'
              }`}
            >
              <BatteryIcon />
              Low power
            </button>
          </div>

          <div className="grid max-h-[50vh] grid-cols-2 gap-2 overflow-y-auto pr-1">
            {scenes.map((scene) => (
              <SceneCard
                key={scene.id}
                scene={scene}
                selected={scene.id === sceneId}
                lowPowerMode={lowPowerMode}
                onSelect={() => {
                  onSceneChange(scene.id)
                  setOpen(false)
                }}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function SceneCard({
  scene,
  selected,
  lowPowerMode,
  onSelect,
}: {
  scene: Scene
  selected: boolean
  lowPowerMode: boolean
  onSelect: () => void
}) {
  const previewUrl =
    scene.kind === 'image'
      ? scene.imageUrl
      : lowPowerMode && scene.imageUrl
        ? scene.imageUrl
        : scene.videoUrl
  const isVideo = scene.kind === 'video' && !(lowPowerMode && scene.imageUrl)

  return (
    <button
      type="button"
      onClick={onSelect}
      className={`group relative overflow-hidden rounded-xl text-left transition ${
        selected ? 'ring-2 ring-white/70 ring-offset-2 ring-offset-transparent' : 'hover:ring-1 hover:ring-white/30'
      }`}
    >
      <div className="aspect-video w-full overflow-hidden bg-black/40">
        {isVideo && scene.videoUrl ? (
          <video
            src={scene.videoUrl}
            muted
            loop
            playsInline
            autoPlay
            className="h-full w-full object-cover"
          />
        ) : previewUrl ? (
          <img src={previewUrl} alt="" className="h-full w-full object-cover" draggable={false} />
        ) : null}
      </div>
      <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent" />
      <p className="absolute bottom-2 left-2 right-2 truncate text-[11px] font-medium text-white">
        {scene.label}
      </p>
      {scene.kind === 'image' && (
        <span className="absolute right-2 top-2 rounded-full bg-violet-500/30 px-1.5 py-0.5 text-[9px] text-violet-100">
          Art
        </span>
      )}
      {lowPowerMode && scene.imageUrl && scene.kind === 'video' && (
        <span className="absolute right-2 top-2 rounded-full bg-amber-500/30 px-1.5 py-0.5 text-[9px] text-amber-100">
          Photo
        </span>
      )}
    </button>
  )
}

function SceneIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4 fill-none stroke-current stroke-2" aria-hidden>
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <path d="M3 9h18M9 21V9" />
    </svg>
  )
}

function BatteryIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 fill-none stroke-current stroke-2" aria-hidden>
      <rect x="2" y="7" width="16" height="10" rx="2" />
      <path d="M22 11v2" />
      <path d="M6 11h4" />
    </svg>
  )
}
