import type { ComponentType } from 'react'
import type { ThemeId } from '../hooks/useTheme'
import { CozyStudy } from './CozyStudy'
import { RainyCity } from './RainyCity'

export const themes: { id: ThemeId; label: string; component: ComponentType }[] = [
  { id: 'cozy-study', label: 'Cozy Study', component: CozyStudy },
  { id: 'rainy-city', label: 'Rainy City', component: RainyCity },
]

export function ThemeBackground({ themeId }: { themeId: ThemeId }) {
  const theme = themes.find((t) => t.id === themeId) ?? themes[0]
  const Component = theme.component
  return <Component />
}
