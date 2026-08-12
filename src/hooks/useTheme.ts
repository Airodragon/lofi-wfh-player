import { useEffect, useState } from 'react'

export type ThemeId = 'cozy-study' | 'rainy-city'

const STORAGE_KEY = 'lofi_wfh_theme'

export function useTheme() {
  const [theme, setThemeState] = useState<ThemeId>(() => {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (stored === 'cozy-study' || stored === 'rainy-city') return stored
    return 'cozy-study'
  })

  const setTheme = (id: ThemeId) => {
    setThemeState(id)
    localStorage.setItem(STORAGE_KEY, id)
  }

  return { theme, setTheme }
}

export function useKeyboardShortcuts(handlers: {
  onNext: () => void
  onToggleFullscreen?: () => void
  onToggleFocusMode?: () => void
}) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') return

      switch (e.code) {
        case 'Space':
        case 'ArrowRight':
          e.preventDefault()
          handlers.onNext()
          break
        case 'KeyF':
          if (e.metaKey || e.ctrlKey || e.altKey) return
          e.preventDefault()
          handlers.onToggleFullscreen?.()
          break
        case 'KeyH':
          if (e.metaKey || e.ctrlKey || e.altKey) return
          e.preventDefault()
          handlers.onToggleFocusMode?.()
          break
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [handlers])
}
