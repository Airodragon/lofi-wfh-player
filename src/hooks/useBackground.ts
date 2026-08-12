import { useCallback, useEffect, useState } from 'react'
import { defaultSceneId, getScene, suggestSceneForHour } from '../lib/scenes'

const SCENE_KEY = 'lofi_wfh_scene'
const SCENE_DEFAULT_VERSION_KEY = 'lofi_wfh_scene_default_v'
/** Bump when changing the default room background so returning visitors see the new still. */
const SCENE_DEFAULT_VERSION = '2'
const LOW_POWER_KEY = 'lofi_wfh_low_power'
const TIME_OF_DAY_KEY = 'lofi_wfh_tod_applied'
const TIME_OF_DAY_VERSION = '1'

function prefersReducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
}

function resolveInitialLowPower(): boolean {
  const stored = localStorage.getItem(LOW_POWER_KEY)
  if (stored === 'true') return true
  if (stored === 'false') return false
  if (prefersReducedMotion()) return true
  return false
}

function resolveInitialSceneId(): string {
  const version = localStorage.getItem(SCENE_DEFAULT_VERSION_KEY)
  if (version !== SCENE_DEFAULT_VERSION) {
    localStorage.setItem(SCENE_DEFAULT_VERSION_KEY, SCENE_DEFAULT_VERSION)
    localStorage.setItem(SCENE_KEY, defaultSceneId)
    return defaultSceneId
  }

  const todApplied = localStorage.getItem(TIME_OF_DAY_KEY)
  if (todApplied !== TIME_OF_DAY_VERSION) {
    const suggested = suggestSceneForHour()
    if (getScene(suggested)) {
      localStorage.setItem(TIME_OF_DAY_KEY, TIME_OF_DAY_VERSION)
      localStorage.setItem(SCENE_KEY, suggested)
      return suggested
    }
  }

  const stored = localStorage.getItem(SCENE_KEY)
  if (stored && getScene(stored)) return stored
  return defaultSceneId
}

export function useBackground() {
  const [sceneId, setSceneIdState] = useState(resolveInitialSceneId)
  const [lowPowerMode, setLowPowerModeState] = useState(resolveInitialLowPower)

  useEffect(() => {
    if (localStorage.getItem(LOW_POWER_KEY) != null) return
    if (prefersReducedMotion()) {
      setLowPowerModeState(true)
      localStorage.setItem(LOW_POWER_KEY, 'true')
      return
    }
    const nav = navigator as Navigator & {
      getBattery?: () => Promise<{ level: number; charging: boolean }>
    }
    if (!nav.getBattery) return
    void nav.getBattery().then((battery) => {
      if (localStorage.getItem(LOW_POWER_KEY) != null) return
      if (!battery.charging && battery.level <= 0.2) {
        setLowPowerModeState(true)
        localStorage.setItem(LOW_POWER_KEY, 'true')
      }
    })
  }, [])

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

  const applyTimeOfDayScene = useCallback(() => {
    const suggested = suggestSceneForHour()
    if (getScene(suggested)) setSceneId(suggested)
  }, [setSceneId])

  return {
    sceneId,
    setSceneId,
    lowPowerMode,
    setLowPowerMode,
    toggleLowPowerMode,
    applyTimeOfDayScene,
  }
}

// Re-export keyboard shortcuts hook unchanged
export { useKeyboardShortcuts } from './useTheme'
