import { useEffect, useState } from 'react'

const FOCUS_KEY = 'lofi_wfh_focus_mode'
const IDLE_MS = 4500

export function useFocusMode() {
  const [focusMode, setFocusModeState] = useState(() => localStorage.getItem(FOCUS_KEY) === 'true')
  const [chromeVisible, setChromeVisible] = useState(true)

  const setFocusMode = (enabled: boolean) => {
    setFocusModeState(enabled)
    localStorage.setItem(FOCUS_KEY, String(enabled))
    if (!enabled) setChromeVisible(true)
  }

  const toggleFocusMode = () => setFocusMode(!focusMode)

  useEffect(() => {
    if (!focusMode) {
      setChromeVisible(true)
      return
    }

    let timer: number | null = null
    const show = () => {
      setChromeVisible(true)
      if (timer) clearTimeout(timer)
      timer = window.setTimeout(() => setChromeVisible(false), IDLE_MS)
    }

    show()
    const events: (keyof WindowEventMap)[] = ['mousemove', 'mousedown', 'keydown', 'touchstart']
    for (const event of events) window.addEventListener(event, show)
    return () => {
      if (timer) clearTimeout(timer)
      for (const event of events) window.removeEventListener(event, show)
    }
  }, [focusMode])

  return { focusMode, setFocusMode, toggleFocusMode, chromeVisible: !focusMode || chromeVisible }
}
