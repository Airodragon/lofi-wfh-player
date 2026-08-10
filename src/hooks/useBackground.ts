import { useCallback, useState } from 'react'
import { defaultSceneId } from '../lib/scenes'

const SCENE_KEY = 'lofi_wfh_scene'
const LOW_POWER_KEY = 'lofi_wfh_low_power'

export function useBackground() {
  const [sceneId, setSceneIdState] = useState(() => {
    const stored = localStorage.getItem(SCENE_KEY)
    return stored ?? defaultSceneId
  })

  const [lowPowerMode, setLowPowerModeState] = useState(() => {
    return localStorage.getItem(LOW_POWER_KEY) === 'true'
  })

  const setSceneId = useCallback((id: string) => {
    setSceneIdState(id)
    localStorage.setItem(SCENE_KEY, id)
  }, [])

  const setLowPowerMode = useCallback((enabled: boolean) => {
    setLowPowerModeState(enabled)
    localStorage.setItem(LOW_POWER_KEY, String(enabled))
  }, [])

  const toggleLowPowerMode = useCallback(() => {
    setLowPowerModeState((prev) => {
      const next = !prev
      localStorage.setItem(LOW_POWER_KEY, String(next))
      return next
    })
  }, [])

  return { sceneId, setSceneId, lowPowerMode, setLowPowerMode, toggleLowPowerMode }
}

// Re-export keyboard shortcuts hook unchanged
export { useKeyboardShortcuts } from './useTheme'
