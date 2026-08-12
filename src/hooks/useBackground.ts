import { useCallback, useEffect, useState } from 'react'
import { defaultSceneId, getScene } from '../lib/scenes'

const SCENE_KEY = 'lofi_wfh_scene'
const SCENE_DEFAULT_VERSION_KEY = 'lofi_wfh_scene_default_v'
/** Bump this string whenever you want all visitors to reset to the default Working From Home still. */
const SCENE_DEFAULT_VERSION = '3'
const LOW_POWER_KEY = 'lofi_wfh_low_power'

function prefersReducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
}

function prefersReducedData(): boolean {
  return (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true
}

function isMobile(): boolean {
  return /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent)
}

function resolveInitialLowPower(): boolean {
  const stored = localStorage.getItem(LOW_POWER_KEY)
  if (stored === 'true') return true
  if (stored === 'false') return false
  // Default to low-power on mobile, save-data, or reduced-motion
  return prefersReducedMotion() || prefersReducedData() || isMobile()
}

function resolveInitialSceneId(): string {
  const version = localStorage.getItem(SCENE_DEFAULT_VERSION_KEY)
  if (version !== SCENE_DEFAULT_VERSION) {
    // New version — reset everyone to Working From Home
    localStorage.setItem(SCENE_DEFAULT_VERSION_KEY, SCENE_DEFAULT_VERSION)
    localStorage.setItem(SCENE_KEY, defaultSceneId)
    return defaultSceneId
  }

  const stored = localStorage.getItem(SCENE_KEY)
  if (stored && getScene(stored)) return stored
  return defaultSceneId
}

export function useBackground() {
  const [sceneId, setSceneIdState] = useState(resolveInitialSceneId)
  const [lowPowerMode, setLowPowerModeState] = useState(resolveInitialLowPower)

  useEffect(() => {
    // Persist auto-detected low-power so the user can override it next visit
    if (localStorage.getItem(LOW_POWER_KEY) != null) return
    const auto = prefersReducedMotion() || prefersReducedData() || isMobile()
    if (auto) {
      localStorage.setItem(LOW_POWER_KEY, 'true')
    } else {
      // Also check battery API for low-charge devices
      const nav = navigator as Navigator & {
        getBattery?: () => Promise<{ level: number; charging: boolean }>
      }
      if (nav.getBattery) {
        void nav.getBattery().then((battery) => {
          if (localStorage.getItem(LOW_POWER_KEY) != null) return
          if (!battery.charging && battery.level <= 0.2) {
            setLowPowerModeState(true)
            localStorage.setItem(LOW_POWER_KEY, 'true')
          }
        })
      }
    }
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

  return {
    sceneId,
    setSceneId,
    lowPowerMode,
    setLowPowerMode,
    toggleLowPowerMode,
  }
}

// Re-export keyboard shortcuts hook unchanged
export { useKeyboardShortcuts } from './useTheme'
